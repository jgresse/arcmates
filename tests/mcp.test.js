const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createTools, findPerson, isISODate } = require("../mcp/tools.js");

const PEOPLE = [
  { id: "p1", nom: "Léa", surnoms: ["Lulu"] },
  { id: "p2", nom: "Paul", surnoms: [] }
];
const EVENTS = [{
  id: "e1", titre: "Concert d'été", type: "Concert", date_debut: "2024-07-01",
  date_fin: null, personnes_taguees: ["p1"], description: null, cree_par: "p1"
}];

// Faux Supabase : répond aux lectures, note les écritures et les renvoie.
function setup() {
  const writes = [];
  const tools = createTools(async (url, { method, body }) => {
    let data = url.includes("/people") ? PEOPLE : EVENTS;
    if (method === "POST") {
      data = JSON.parse(body);
      writes.push(data);
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(data) };
  });
  return { tools, writes };
}

test("findPerson() accepte nom et surnom, sans tenir compte des accents", () => {
  assert.equal(findPerson("lea", PEOPLE).id, "p1");
  assert.equal(findPerson("LULU", PEOPLE).id, "p1");
  assert.throws(() => findPerson("Zoé", PEOPLE), /inconnue/);
});

test("isISODate() rejette les dates impossibles", () => {
  assert.equal(isISODate("2024-02-29"), true);
  assert.equal(isISODate("2023-02-29"), false);
  assert.equal(isISODate("01/07/2024"), false);
});

test("create_events écrit le lot en une seule requête", async () => {
  const { tools, writes } = setup();
  const result = await tools.create_events({ evenements: [
    { titre: "Voyage", type: "Voyage", date: "2025-01-02", personnes: ["Lulu", "Paul"] },
    { titre: "Autre", type: "Concert", date: "2025-02-03" }
  ] });
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][0].personnes_taguees, ["p1", "p2"]);
  assert.equal(result.crees.length, 2);
});

test("create_events n'écrit rien si une seule entrée est invalide ou en doublon", async () => {
  const { tools, writes } = setup();
  await assert.rejects(tools.create_events({ evenements: [
    { titre: "Ok", type: "Voyage", date: "2025-01-02" },
    { titre: "concert d'ete", type: "Concert", date: "2024-07-01" }
  ] }), /doublon/);
  assert.equal(writes.length, 0);
});

test("apercu n'écrit rien", async () => {
  const { tools, writes } = setup();
  await tools.create_events({ apercu: true, evenements: [{ titre: "X", type: "Voyage", date: "2025-01-02" }] });
  await tools.update_events({ apercu: true, modifications: [{ id: "e1", titre: "Y" }] });
  assert.equal(writes.length, 0);
});

test("update_events ne change que les champs fournis", async () => {
  const { tools, writes } = setup();
  const result = await tools.update_events({ modifications: [{ id: "e1", ajouterPersonnes: ["Paul"] }] });
  assert.deepEqual(writes[0][0], { ...EVENTS[0], personnes_taguees: ["p1", "p2"] });
  assert.deepEqual(result.modifications[0].avant.personnes, ["Léa"]);
});

test("update_events refuse un id inconnu au lieu de créer une ligne", async () => {
  const { tools, writes } = setup();
  await assert.rejects(tools.update_events({ modifications: [{ id: "zzz", titre: "Y" }] }), /aucun évènement/);
  assert.equal(writes.length, 0);
});
