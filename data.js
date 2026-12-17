/* ---------------------------------------------------------
   1) DONNÉES — modèle statique (types/titres) + chargement Supabase
   Les personnes et les évènements ne sont plus générés côté client : ils
   sont chargés depuis Supabase (cf. storage.js, Plan V1 Phase C) via
   initData(), appelée une seule fois au démarrage par le boot() de
   chart.js avant le premier render().

   Les personnes elles-mêmes sont gérées à la main par le propriétaire du
   projet via scripts/seed-people.sql (pas de formulaire d'inscription,
   cf. Plan V1) — data.js ne fait que les récupérer et calculer leur
   couleur/avatar/côté d'affichage une fois qu'on connaît leur nombre réel.
--------------------------------------------------------- */

// Types d'évènements codés en dur pour le MVP (cf. plan).
const EVENT_TYPES = ["Fête / Anniversaire", "Rencontre / Retrouvaille", "Déménagement", "Voyage", "Concert"];

// Couleur fixe par type d'évènement (indépendante des couleurs par personne,
// qui elles restent réservées aux arcs) — c'est ce qui colore les nœuds.
// Palette validée (skill dataviz), colonne DARK (les slots ont chacun une
// marche claire/sombre pré-validée pour le contraste selon la surface —
// la carte est maintenant sombre, donc on prend la marche prévue pour ça
// plutôt que la version "light" utilisée avant le passage en dark mode).
const TYPE_COLORS = {
  "Fête / Anniversaire": "#d95926",     // slot 2 — orange (dark)
  "Rencontre / Retrouvaille": "#199e70", // slot 3 — aqua (dark)
  "Déménagement": "#c98500",         // slot 4 — jaune (dark)
  "Voyage": "#d55181",               // slot 5 — magenta (dark)
  "Concert": "#22b022"               // slot 6 — vert, éclairci pour rester visible sur fond quasi-noir
};
const TYPE_EMOJIS = {
  "Fête / Anniversaire": "🎉",
  "Rencontre / Retrouvaille": "🤝",
  "Déménagement": "📦",
  "Voyage": "✈️",
  "Concert": "🎤"
};
function typeColor(type) {
  return TYPE_COLORS[type] || "#999";
}

// Avatars en emoji (conforme à la décision du concept : pas d'upload d'image,
// pas de dépendance à une lib externe — un emoji par personne suffit).
// Sélection thématique rabbeutique plutôt que des animaux neutres : alcool,
// craze, religion parodique — cohérent avec le lore de L'Almonarque. Le pool
// est plus petit que le nombre de personnes en général (cycle avec %).
const AVATAR_EMOJIS = [
  "🍺", "🍻", "🥃", "🍷", "🥂", "🍾", "🔥", "👑", "😇", "🐐", "🍖", "🕺",
  "🍸", "🍹", "🧉", "🌭", "💀", "👹", "🙏", "📿", "⛪", "😈", "🎸", "🧢", "🎀", "💊"
];

// Bindings peuplés par initData() — vides tant que Supabase n'a pas répondu.
// `color` ne peut être construite qu'une fois qu'on connaît le nombre réel
// de personnes (palette dimensionnée sur people.length, cf. commentaire plus
// bas), donc elle aussi n'existe qu'après le premier chargement.
let people = [];
let events = [];
let allArcs = [];
let color;

/* ---------------------------------------------------------
   2) CHARGEMENT DEPUIS SUPABASE
--------------------------------------------------------- */

// Construit `people` (enrichi couleur/avatar/side) + la palette `color` à
// partir des lignes brutes renvoyées par listPeople(). Extrait de initData()
// pour être réutilisable quand une personne est ajoutée/complétée en cours
// de session (cf. chart.js) : la palette est dimensionnée sur le nombre
// total de personnes, donc un simple push de la nouvelle entrée sans
// recalculer `color` laisserait les couleurs incohérentes avec ce que
// donnerait un rechargement de page.
function buildPeople(rawPeople) {
  // Palette dynamique, dimensionnée sur le nombre réel de personnes plutôt
  // qu'une palette catégorielle fixe (d3.schemeTableau10 n'a que 10 teintes :
  // au-delà, deux personnes finiraient avec la même couleur d'arc). Teintes
  // réparties régulièrement sur la roue des couleurs (toujours distinctes
  // quel que soit N), désaturées/éclaircies façon aquarelle plutôt qu'un
  // arc-en-ciel plein, luminosité relevée pour bien ressortir en dark mode.
  const newColor = d3.scaleOrdinal(
    d3.quantize(t => d3.hsl(t * 360, 0.55, 0.64), Math.max(rawPeople.length, 1))
  ).domain(rawPeople.map(p => p.nom));

  const newPeople = rawPeople.map((p, i) => ({
    id: p.id,
    nom: p.nom,
    email: p.email,
    couleur: newColor(p.nom),
    avatar: p.emoji || AVATAR_EMOJIS[i % AVATAR_EMOJIS.length],
    // Une personne sur deux a ses arcs au-dessus / en-dessous du tronc, pour
    // désencombrer une frise dense (cf. retour POC).
    side: i % 2 === 0 ? "above" : "below"
  }));

  return { people: newPeople, color: newColor };
}

async function initData() {
  const rawPeople = await listPeople();
  ({ people, color } = buildPeople(rawPeople));

  events = await listEvents();

  recomputeArcs();
}

/* ---------------------------------------------------------
   3) CALCUL DES ARCS
   Pour chaque personne : trier ses évènements par date,
   relier chaque paire consécutive par un arc.
--------------------------------------------------------- */

// `eventsList` par défaut = `events` (binding du module, peuplé par
// initData()) — paramètre explicite surtout pour permettre aux tests
// unitaires d'appeler cette fonction avec un jeu d'évènements contrôlé,
// sans dépendre du chargement Supabase (cf. tests/data.test.js).
function computeArcsForPerson(person, eventsList = events) {
  const personEvents = eventsList
    .filter(e => e.personnesTaguees.includes(person.id))
    .sort((a, b) => a.date - b.date);

  const arcs = [];
  for (let i = 0; i < personEvents.length - 1; i++) {
    arcs.push({
      personId: person.id,
      side: person.side,
      from: personEvents[i],
      to: personEvents[i + 1]
    });
  }
  return arcs;
}

function recomputeArcs() {
  allArcs = people.flatMap(p => computeArcsForPerson(p));
}

/* ---------------------------------------------------------
   3ter) ALMANARC — bilan annuel (groupe + par personne).
   Calcul pur, appelé par almanarc.js pour construire les slides. Un évènement
   compte dans l'année de sa date de *début* (`date`) : un évènement à cheval
   sur deux années ne compte pas double. Partout, les ex-aequo sont départagés
   par l'ordre de la liste de référence (EVENT_TYPES ou `peopleList`).
--------------------------------------------------------- */

// Années civiles distinctes présentes dans `eventsList`, triées décroissant.
function availableYears(eventsList = events) {
  const years = new Set(eventsList.map(e => e.date.getFullYear()));
  return [...years].sort((a, b) => b - a);
}

// Lien direct : "#almanarc" (année en cours) ou "#almanarc=2026". Renvoie null
// si l'adresse ne vise pas l'Almanarc.
function parseAlmanarcHash(hash) {
  const match = /^#almanarc(?:=(\d{4}))?$/.exec(hash);
  return match ? { year: match[1] ? Number(match[1]) : null } : null;
}

// Map clé -> nombre d'occurrences ; `keysOf` renvoie les clés d'un élément.
function countBy(items, keysOf) {
  const counts = new Map();
  for (const item of items) {
    for (const key of keysOf(item)) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

// Personnes présentes dans `counts`, par compte décroissant (tri stable).
function rankPeople(counts, peopleList) {
  return peopleList
    .filter(p => counts.has(p.id))
    .map(person => ({ person, count: counts.get(person.id) }))
    .sort((a, b) => b.count - a.count);
}

// "Artiste @ Salle" -> { artist, venue } ; sans "@", pas de salle.
function parseConcertTitle(titre = "") {
  const at = titre.lastIndexOf("@");
  if (at === -1) return { artist: titre.trim(), venue: null };
  return {
    artist: titre.slice(0, at).trim() || titre.trim(),
    venue: titre.slice(at + 1).trim() || null
  };
}

function eventsOfAlmanarcYear(eventsList, year) {
  return eventsList
    .filter(e => e.date.getFullYear() === year)
    .sort((a, b) => a.date - b.date);
}

// Ce qui se calcule pareil pour le groupe et pour une personne, à partir
// d'évènements déjà filtrés et triés.
function summarizeAlmanarcEvents(list) {
  const typeCounts = countBy(list, e => [e.type]);
  const types = EVENT_TYPES
    .filter(type => typeCounts.has(type))
    .map(type => ({ type, count: typeCounts.get(type) }))
    .sort((a, b) => b.count - a.count);

  const concerts = list
    .filter(e => e.type === "Concert")
    .map(e => ({ ...parseConcertTitle(e.titre), date: e.date, count: e.personnesTaguees.length }));

  // Salle la plus fréquentée, seulement à partir de 2 passages.
  const venueCounts = countBy(concerts, c => c.venue ? [c.venue.toLowerCase()] : []);
  let topVenue = null;
  for (const c of concerts) {
    const count = c.venue ? venueCounts.get(c.venue.toLowerCase()) : 0;
    if (count >= 2 && (topVenue === null || count > topVenue.count)) topVenue = { venue: c.venue, count };
  }

  // `days` reste null sans date de fin : la durée est inconnue, pas "1 jour".
  const voyages = list
    .filter(e => e.type === "Voyage")
    .map(e => ({
      titre: e.titre,
      date: e.date,
      days: e.dateFin ? Math.round((e.dateFin - e.date) / 86400000) + 1 : null
    }));

  const months = new Array(12).fill(0);
  for (const e of list) months[e.date.getMonth()]++;

  return { types, concerts, topVenue, voyages, months };
}

// Frise miniature : un nœud par évènement (dans l'ordre chronologique) et un
// arc entre deux évènements consécutifs d'une même personne. `rank` numérote
// les personnes qui ont au moins un arc, la plus présente d'abord.
function almanarcTimeline(eventsList, peopleList = people) {
  const sorted = [...eventsList].sort((a, b) => a.date - b.date);
  const ranked = rankPeople(countBy(sorted, e => e.personnesTaguees), peopleList)
    .filter(entry => entry.count > 1);
  return {
    nodes: sorted.map(e => ({ titre: e.titre, size: e.personnesTaguees.length })),
    arcs: ranked.flatMap(({ person }, rank) => {
      const at = sorted.flatMap((e, i) => e.personnesTaguees.includes(person.id) ? [i] : []);
      return at.slice(1).map((to, k) => ({ personId: person.id, rank, from: at[k], to }));
    })
  };
}

// Bilan de groupe d'une année.
function computeAlmanarcGroupe(year, eventsList = events, peopleList = people) {
  const list = eventsOfAlmanarcYear(eventsList, year);
  const perYear = countBy(eventsList, e => [e.date.getFullYear()]);

  // Meilleure des *autres* années (la plus récente en cas d'égalité) : un
  // record se juge sur toute la frise, pas seulement sur le passé de `year`.
  const bestOther = [...perYear]
    .filter(([y]) => y !== year)
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .map(([y, count]) => ({ year: y, count }))[0] || null;

  const firstYear = Math.min(year, ...perYear.keys());
  const history = [];
  for (let y = firstYear; y <= year; y++) history.push({ year: y, count: perYear.get(y) || 0 });

  let biggest = null;
  for (const e of list) {
    const count = e.personnesTaguees.length;
    if (count >= 2 && (biggest === null || count > biggest.count)) biggest = { event: e, count };
  }

  const ranking = rankPeople(countBy(list, e => e.personnesTaguees), peopleList);

  // "Nouvelles têtes" : aucun évènement avant `year`. Sans objet pour la
  // toute première année de la frise, où tout le monde serait nouveau.
  const earlier = eventsList.filter(e => e.date.getFullYear() < year);
  const known = new Set(earlier.flatMap(e => e.personnesTaguees));
  const newcomers = earlier.length === 0 ? [] : ranking.map(r => r.person).filter(p => !known.has(p.id));

  return {
    year,
    totalEvents: list.length,
    previousCount: perYear.get(year - 1) || 0,
    bestOther,
    history,
    biggest,
    ranking,
    newcomers,
    peopleCount: peopleList.length,
    ...summarizeAlmanarcEvents(list),
    timeline: almanarcTimeline(list, peopleList)
  };
}

// Profil de l'année, façon "personnalité d'écoute" : une clé, les libellés
// sont dans almanarc.js.
function almanarcProfile(types, totalEvents) {
  if (totalEvents === 0) return null;
  if (totalEvents === 1) return "comete";
  if (types[0].count / totalEvents < 0.6) return "touche";
  return {
    "Concert": "pit",
    "Voyage": "passeport",
    "Fête / Anniversaire": "fete",
    "Rencontre / Retrouvaille": "retrouvailles",
    "Déménagement": "cartons"
  }[types[0].type] || "touche";
}

// Bilan individuel d'une année pour `personId`.
function computeAlmanarcPersonne(personId, year, eventsList = events, peopleList = people) {
  const yearList = eventsOfAlmanarcYear(eventsList, year);
  const list = yearList.filter(e => e.personnesTaguees.includes(personId));
  const totalEvents = list.length;

  const ranking = rankPeople(countBy(yearList, e => e.personnesTaguees), peopleList);
  const rank = totalEvents === 0 ? null : 1 + ranking.filter(r => r.count > totalEvents).length;

  const summary = summarizeAlmanarcEvents(list);
  return {
    personId,
    year,
    totalEvents,
    rank,
    topMates: rankPeople(countBy(list, e => e.personnesTaguees.filter(id => id !== personId)), peopleList),
    profile: almanarcProfile(summary.types, totalEvents),
    ...summary,
    timeline: almanarcTimeline(list, peopleList)
  };
}

/* ---------------------------------------------------------
   3quater) DIAPORAMA — fenêtre temporelle à donner au zoom D3 pour centrer
   la caméra sur l'évènement courant, cf. plans/diaporama.md. Calcul pur
   (dates en entrée, pas d'évènement complet) pour rester testable sans
   dépendre du rendu ; chart.js se charge de convertir un évènement (avec
   sa date de fin éventuelle) en date "centre" avant d'appeler cette
   fonction.
--------------------------------------------------------- */

// Fenêtre [start, end] centrée sur `currentDate`, dimensionnée pour garder
// le voisin le plus proche (précédent OU suivant dans l'ordre de lecture)
// visible — plus les deux évènements sont proches, plus on zoome ; plus
// ils sont loin, plus on dézoome, dans les bornes minSpanMs/maxSpanMs.
// `prevDate`/`nextDate` valent `null` en bout de liste (premier/dernier
// évènement) ; si aucun des deux n'existe (une seule date au total), on
// retombe sur `defaultSpanMs`.
function diaporamaWindow(prevDate, currentDate, nextDate, opts = {}) {
  const minSpanMs = opts.minSpanMs ?? 1000 * 60 * 60 * 24 * 14;       // 14 jours
  const maxSpanMs = opts.maxSpanMs ?? 1000 * 60 * 60 * 24 * 365 * 2;  // 2 ans
  const defaultSpanMs = opts.defaultSpanMs ?? 1000 * 60 * 60 * 24 * 365; // 1 an

  const gapPrev = prevDate ? currentDate - prevDate : null;
  const gapNext = nextDate ? nextDate - currentDate : null;
  const gaps = [gapPrev, gapNext].filter(g => g !== null && g > 0);
  const chosenGap = gaps.length ? Math.min(...gaps) : defaultSpanMs;

  const span = Math.max(minSpanMs, Math.min(maxSpanMs, chosenGap * 2.6));
  const halfSpan = span / 2;
  return {
    start: new Date(currentDate.getTime() - halfSpan),
    end: new Date(currentDate.getTime() + halfSpan)
  };
}

/* ---------------------------------------------------------
   3bis) IDENTITÉ DÉCLARATIVE — décisions pures utilisées par le flux
   "qui es-tu" de chart.js. Extraites ici (plutôt que laissées inline dans
   chart.js) pour rester testables sans dépendre du rendu D3/SVG, même
   principe que computeArcsForPerson/applyRealtimeChange ci-dessus.
--------------------------------------------------------- */

// Vrai si aucune identité locale valide n'est connue : soit rien n'a jamais
// été choisi (currentId vide), soit la personne choisie a depuis disparu de
// `peopleList` (supprimée entretemps) — dans les deux cas, l'écran "qui
// es-tu" doit s'afficher.
function needsIdentitySelection(currentId, peopleList = people) {
  return !currentId || !peopleList.some(p => p.id === currentId);
}

// Vrai si le profil d'une personne est incomplet — critère retenu : absence
// d'email (pas de colonne booléenne séparée, cf. plans/roadmap.md).
function needsProfileCompletion(person) {
  return !person.email;
}

/* ---------------------------------------------------------
   4) TEMPS RÉEL — merge des changements Supabase Realtime
   (cf. storage.js#subscribeToEvents). Upsert idempotent par id : réappliquer
   un changement déjà présent (notamment le sien — on ne cherche pas à
   filtrer sa propre origine) ne crée pas de doublon, juste un remplacement
   par une valeur identique.
--------------------------------------------------------- */

// `eventsList` par défaut = `events` (même pattern que computeArcsForPerson) :
// permet aux tests d'appeler cette fonction avec un tableau contrôlé, et à
// chart.js de l'appeler sans argument pour merger dans le binding partagé
// (recomputeArcs()/render() restent à la charge de l'appelant).
function applyRealtimeChange(change, eventsList = events) {
  let next;
  if (change.eventType === "DELETE") {
    next = eventsList.filter(e => e.id !== change.id);
  } else {
    const idx = eventsList.findIndex(e => e.id === change.event.id);
    next = idx === -1
      ? [...eventsList, change.event]
      : eventsList.map((e, i) => i === idx ? change.event : e);
  }
  if (eventsList === events) events = next;
  return next;
}

// Export CommonJS pour les tests unitaires Node (cf. tests/data.test.js) —
// ignoré dans le navigateur (chargé en <script> classique, `module` n'existe
// pas), donc aucun impact sur le comportement de l'app.
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    EVENT_TYPES,
    TYPE_COLORS, TYPE_EMOJIS, typeColor, AVATAR_EMOJIS,
    buildPeople, computeArcsForPerson, applyRealtimeChange,
    needsIdentitySelection, needsProfileCompletion,
    availableYears, computeAlmanarcGroupe, computeAlmanarcPersonne,
    parseAlmanarcHash, parseConcertTitle, almanarcTimeline, almanarcProfile,
    diaporamaWindow
  };
}
