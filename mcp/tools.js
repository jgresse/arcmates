/* ---------------------------------------------------------
   Outils MCP d'Arcmates : lire, créer et modifier des évènements depuis
   Claude. Logique séparée du protocole (server.js) pour être testable avec
   un faux `fetch` (cf. tests/mcp.test.js).

   Pas de suppression, volontairement : elle reste dans l'UI web.
--------------------------------------------------------- */

const { EVENT_TYPES } = require("../data.js");
const { SUPABASE_URL, SUPABASE_ANON_KEY } = require("../storage.js");

const normalize = (s) => String(s).normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

function isISODate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s); // rejette 2024-02-31
}

// Nom ou surnom -> personne. Le nom exact l'emporte sur les surnoms.
function findPerson(query, people) {
  const q = normalize(query);
  let matches = people.filter((p) => normalize(p.nom) === q);
  if (matches.length === 0) matches = people.filter((p) => (p.surnoms || []).some((s) => normalize(s) === q));
  if (matches.length === 1) return matches[0];
  const known = people.map((p) => p.nom).join(", ");
  throw new Error(matches.length === 0
    ? `personne inconnue « ${query} » (connues : ${known})`
    : `« ${query} » est ambigu : ${matches.map((p) => p.nom).join(", ")}`);
}

const personIds = (names, people) => [...new Set((names || []).map((n) => findPerson(n, people).id))];

function checkRow(row) {
  if (!row.titre || !row.titre.trim()) throw new Error("titre obligatoire");
  if (!EVENT_TYPES.includes(row.type)) throw new Error(`type invalide « ${row.type} » (${EVENT_TYPES.join(", ")})`);
  if (!isISODate(row.date_debut)) throw new Error(`date invalide « ${row.date_debut} » (format AAAA-MM-JJ)`);
  if (row.date_fin && !isISODate(row.date_fin)) throw new Error(`dateFin invalide « ${row.date_fin} » (format AAAA-MM-JJ)`);
  if (row.date_fin && row.date_fin < row.date_debut) throw new Error("dateFin antérieure à date");
}

function present(row, people) {
  return {
    id: row.id,
    titre: row.titre,
    type: row.type,
    date: row.date_debut,
    dateFin: row.date_fin || undefined,
    personnes: (row.personnes_taguees || []).map((id) => (people.find((p) => p.id === id) || {}).nom || id),
    description: row.description || undefined
  };
}

// Applique `build` à chaque entrée et rassemble TOUTES les erreurs : un lot
// est écrit en entier ou pas du tout.
function buildAll(items, build) {
  if (!Array.isArray(items) || items.length === 0) throw new Error("liste vide");
  const rows = [];
  const errors = [];
  items.forEach((item, i) => {
    try { rows.push(build(item)); }
    catch (err) { errors.push(`n°${i + 1} (${item.titre || item.id || "?"}) : ${err.message}`); }
  });
  if (errors.length) throw new Error("Rien n'a été écrit.\n" + errors.join("\n"));
  return rows;
}

function createTools(fetchImpl = fetch) {
  async function rest(path, { method = "GET", body, prefer } = {}) {
    const headers = { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" };
    if (prefer) headers.Prefer = prefer;
    const res = await fetchImpl(`${SUPABASE_URL}/rest/v1/${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    if (!res.ok) {
      // Une page d'erreur Cloudflare (HTML) n'apprend rien : on la résume.
      if (text.trimStart().startsWith("<")) throw new Error(`Base injoignable (HTTP ${res.status}). Projet Supabase en pause ?`);
      throw new Error(`Supabase HTTP ${res.status} : ${text}`);
    }
    return JSON.parse(text);
  }

  const loadPeople = () => rest("people?select=id,nom,surnoms&order=nom");
  const loadEvents = () => rest("events?select=*&order=date_debut");

  return {
    async list_people() {
      return (await loadPeople()).map((p) => ({ nom: p.nom, surnoms: p.surnoms || [] }));
    },

    async list_events({ personne, type, depuis, jusqua, texte } = {}) {
      const [people, rows] = await Promise.all([loadPeople(), loadEvents()]);
      const id = personne ? findPerson(personne, people).id : null;
      return rows
        .filter((r) => !id || (r.personnes_taguees || []).includes(id))
        .filter((r) => !type || r.type === type)
        .filter((r) => !depuis || r.date_debut >= depuis)
        .filter((r) => !jusqua || r.date_debut <= jusqua)
        .filter((r) => !texte || normalize(`${r.titre} ${r.description || ""}`).includes(normalize(texte)))
        .map((r) => present(r, people));
    },

    async create_events({ evenements, createur, apercu = false, autoriserDoublons = false } = {}) {
      const [people, existing] = await Promise.all([loadPeople(), loadEvents()]);
      const creePar = createur ? findPerson(createur, people).id : null;
      const seen = new Set(existing.map((r) => `${normalize(r.titre)}|${r.date_debut}`));
      const rows = buildAll(evenements, (e) => {
        const row = {
          titre: (e.titre || "").trim(),
          type: e.type,
          date_debut: e.date,
          date_fin: e.dateFin || null,
          personnes_taguees: personIds(e.personnes, people),
          description: e.description || null,
          cree_par: creePar
        };
        checkRow(row);
        const key = `${normalize(row.titre)}|${row.date_debut}`;
        if (seen.has(key) && !autoriserDoublons) throw new Error("doublon probable (même titre, même date)");
        seen.add(key);
        return row;
      });
      if (apercu) return { apercu: true, aCreer: rows.map((r) => present(r, people)) };
      // Un seul POST avec un tableau = une seule transaction.
      const created = await rest("events", { method: "POST", body: rows, prefer: "return=representation" });
      return { crees: created.map((r) => present(r, people)) };
    },

    async update_events({ modifications, apercu = false } = {}) {
      const [people, existing] = await Promise.all([loadPeople(), loadEvents()]);
      const before = new Map();
      const rows = buildAll(modifications, (m) => {
        const current = existing.find((r) => r.id === m.id);
        if (!current) throw new Error("aucun évènement avec cet id");
        if (before.has(m.id)) throw new Error("id présent deux fois");
        before.set(m.id, current);

        let tagged = m.personnes ? personIds(m.personnes, people) : [...(current.personnes_taguees || [])];
        for (const id of personIds(m.ajouterPersonnes, people)) if (!tagged.includes(id)) tagged.push(id);
        const removed = personIds(m.retirerPersonnes, people);
        tagged = tagged.filter((id) => !removed.includes(id));

        const row = {
          id: current.id,
          titre: m.titre !== undefined ? String(m.titre).trim() : current.titre,
          type: m.type !== undefined ? m.type : current.type,
          date_debut: m.date !== undefined ? m.date : current.date_debut,
          date_fin: m.dateFin !== undefined ? m.dateFin || null : current.date_fin,
          personnes_taguees: tagged,
          description: m.description !== undefined ? m.description || null : current.description,
          cree_par: current.cree_par
        };
        checkRow(row);
        return row;
      });
      const changes = (after) => after.map((r) => ({
        avant: present(before.get(r.id), people),
        apres: present(r, people)
      }));
      if (apercu) return { apercu: true, modifications: changes(rows) };
      // Upsert groupé sur des ids vérifiés ci-dessus : une seule transaction.
      const saved = await rest("events?on_conflict=id", {
        method: "POST", body: rows, prefer: "resolution=merge-duplicates,return=representation"
      });
      return { modifications: changes(saved) };
    }
  };
}

const date = { type: "string", description: "AAAA-MM-JJ" };
const names = { type: "array", items: { type: "string" }, description: "Noms ou surnoms" };
const eventFields = {
  titre: { type: "string" },
  type: { type: "string", enum: EVENT_TYPES },
  date,
  dateFin: { ...date, description: "AAAA-MM-JJ, seulement pour un évènement sur plusieurs jours" },
  personnes: names,
  description: { type: "string" }
};
const apercu = { type: "boolean", description: "true : valide et montre le résultat sans rien écrire" };

const TOOL_DEFINITIONS = [
  {
    name: "list_people",
    description: "Liste les personnes de la frise (noms et surnoms).",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true }
  },
  {
    name: "list_events",
    description: "Liste les évènements, avec leur id. Tous les filtres sont facultatifs.",
    inputSchema: {
      type: "object",
      properties: {
        personne: { type: "string" },
        type: { type: "string", enum: EVENT_TYPES },
        depuis: date,
        jusqua: date,
        texte: { type: "string", description: "Cherché dans le titre et la description" }
      }
    },
    annotations: { readOnlyHint: true }
  },
  {
    name: "create_events",
    description: "Crée un ou plusieurs évènements (tout ou rien). Écrit dans la vraie base, visible en direct par tous.",
    inputSchema: {
      type: "object",
      required: ["evenements"],
      properties: {
        evenements: { type: "array", items: { type: "object", required: ["titre", "type", "date"], properties: eventFields } },
        createur: { type: "string", description: "Nom de la personne qui crée" },
        apercu,
        autoriserDoublons: { type: "boolean" }
      }
    }
  },
  {
    name: "update_events",
    description: "Modifie un ou plusieurs évènements par id (tout ou rien). Seuls les champs fournis changent. Renvoie l'état avant et après.",
    inputSchema: {
      type: "object",
      required: ["modifications"],
      properties: {
        modifications: {
          type: "array",
          items: {
            type: "object",
            required: ["id"],
            properties: {
              id: { type: "string" },
              ...eventFields,
              dateFin: { type: ["string", "null"], description: "AAAA-MM-JJ, ou null pour l'effacer" },
              ajouterPersonnes: names,
              retirerPersonnes: names
            }
          }
        },
        apercu
      }
    }
  }
];

module.exports = { createTools, TOOL_DEFINITIONS, findPerson, isISODate };
