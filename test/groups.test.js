const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { blankBudget, normalize, defaultGroupRules, matchGroup, forecast, eur } = require("../src/engine.js");
const { parseDocument, applyToStore } = require("../src/inbox.js");

function budget() {
  const data = blankBudget(new Date("2026-10-15T12:00:00Z"));
  data.salary = 1000;
  data.floor = 0;
  return data;
}

function pack(data) {
  return { version: 2, activeId: "p", profiles: [{ id: "p", name: "Perso", data }] };
}

function doc(body) {
  const parsed = parseDocument(JSON.stringify(body));
  assert.equal(parsed.ok, true, parsed.error);
  return parsed.document;
}

function once(extra) {
  const item = Object.assign({ kind: "once", label: "Monster", amount: 2.8, month: "2026-12" }, extra && extra.item);
  return Object.assign({
    version: 1,
    source: "grok",
    op: "add",
    target: "expense",
    externalId: "grok-monster",
    item,
  }, extra && extra.request);
}

test("le mot entier ignore la casse et les accents, et Free ne prend pas Freezer", () => {
  const rules = [
    { label: "Courses", keywords: ["Intermarché", "épicerie", "Free", "Carrefour City", "Carrefour", "pain"] },
    { label: "Laverie", keywords: ["machine à laver", "Pressing"] },
  ];
  assert.equal(matchGroup(rules, ["INTERMARCHE"]).label, "Courses");
  assert.equal(matchGroup(rules, ["intermarche market"]).label, "Courses");
  assert.equal(matchGroup(rules, ["À l'épicerie du coin"]).label, "Courses");
  assert.equal(matchGroup(rules, ["Freezer"]), null);
  assert.equal(matchGroup(rules, ["mon Freezer"]), null);
  assert.equal(matchGroup(rules, ["Free mobile"]).label, "Courses");
  assert.equal(matchGroup(rules, ["abonnement FREE"]).label, "Courses");
  assert.equal(matchGroup(rules, ["CarrefourCity"]), null);
  assert.equal(matchGroup(rules, ["au Carrefour"]).keyword, "Carrefour");
  assert.equal(matchGroup(rules, ["Carrefour City"]).keyword, "Carrefour City");
  assert.equal(matchGroup(rules, ["La machine à laver"]).label, "Laverie");
  assert.equal(matchGroup(rules, ["campagne"]), null);
  assert.equal(matchGroup(rules, ["du pain"]).label, "Courses");
  assert.equal(matchGroup(null, ["Free"]), null);
  assert.equal(matchGroup(rules, ["", null]), null);
});

test("les règles préremplies couvrent les courses, les repas et la laverie", () => {
  const rules = defaultGroupRules();
  assert.equal(rules[0].label, "Courses");
  assert.equal(rules[1].label, "Laverie");
  const hit = (text) => {
    const found = matchGroup(rules, [text]);
    return found ? found.label : "";
  };
  assert.equal(hit("Monster"), "Courses");
  assert.equal(hit("boisson"), "Courses");
  assert.equal(hit("UBER EATS"), "Courses");
  assert.equal(hit("Deliveroo"), "Courses");
  assert.equal(hit("Just Eat"), "Courses");
  assert.equal(hit("O'Tacos"), "Courses");
  assert.equal(hit("otacos"), "Courses");
  assert.equal(hit("Burger King"), "Courses");
  assert.equal(hit("McDonald's"), "Courses");
  assert.equal(hit("pizza"), "Courses");
  assert.equal(hit("sushi"), "Courses");
  assert.equal(hit("kebab"), "Courses");
  assert.equal(hit("Intermarché"), "Courses");
  assert.equal(hit("Super U"), "Courses");
  assert.equal(hit("épicerie"), "Courses");
  assert.equal(hit("Action"), "Courses");
  assert.equal(hit("transaction"), "");
  assert.equal(hit("satisfaction"), "");
  assert.equal(hit("LAVERIE"), "Laverie");
  assert.equal(hit("laundry"), "Laverie");
  assert.equal(hit("lavomatic"), "Laverie");
  assert.equal(hit("washing machine"), "Laverie");
  assert.equal(hit("séchoir"), "Laverie");
  assert.equal(hit("Pressing du coin"), "Laverie");
  assert.equal(hit("Freezer"), "");
  assert.equal(hit("pizzas"), "");
  const copy = defaultGroupRules();
  copy[0].keywords.push("zzz");
  assert.equal(defaultGroupRules()[0].keywords.includes("zzz"), false);
});

test("un budget neuf a les règles, une liste vide reste vide", () => {
  const fresh = blankBudget(new Date("2026-12-04T12:00:00Z"));
  assert.equal(fresh.groupRules[0].label, "Courses");
  assert.ok(fresh.groupRules[0].keywords.includes("Monster"));
  assert.ok(fresh.groupRules[1].keywords.includes("laverie"));
  const legacy = { salary: 1, charges: [], mac: { sold: false }, pc: { first: 0 } };
  normalize(legacy);
  assert.equal(legacy.groupRules[1].label, "Laverie");
  const cleared = { charges: [], groupRules: [] };
  normalize(cleared);
  assert.deepEqual(cleared.groupRules, []);
  assert.equal(matchGroup(cleared.groupRules, ["Monster"]), null);
});

test("une demande Monster devient une ligne de Courses, créée s’il le faut", () => {
  const store = pack(budget());
  const body = once();
  const first = applyToStore(store, doc(body));
  assert.equal(first.ok, true, first.error);
  assert.equal(first.changed, true);
  assert.equal(first.lines[0], "Monster " + eur(2.8) + " → Courses");
  assert.equal(first.results[0].status, "ajoute");
  assert.equal(first.results[0].parent, "Courses");
  const expense = store.profiles[0].data.expenses[0];
  assert.equal(store.profiles[0].data.expenses.length, 1);
  assert.equal(expense.label, "Courses");
  assert.equal(expense.externalId, undefined);
  assert.equal(expense.amount, 2.8);
  assert.equal(expense.month, "2026-12");
  assert.equal(expense.items.length, 1);
  assert.equal(expense.items[0].note, "Monster");
  assert.equal(expense.items[0].amount, 2.8);
  assert.equal(expense.items[0].externalId, "grok-monster");
  const row = forecast(store.profiles[0].data, { y: 2026, m: 10 }).find((item) => item.id === "2026-12");
  assert.equal(row.expenses, 2.8);

  const again = applyToStore(store, doc(body));
  assert.equal(again.ok, true, again.error);
  assert.equal(again.changed, false);
  assert.equal(again.results[0].status, "deja");
  assert.equal(expense.items.length, 1);
  assert.equal(expense.amount, 2.8);

  const changed = applyToStore(store, doc(once({ item: { amount: 4 } })));
  assert.equal(changed.ok, false);
  assert.match(changed.error, /modification/);
  assert.equal(expense.amount, 2.8);
});

test("le mot-clé, le commerçant et la catégorie rangent la ligne, sinon la dépense reste seule", () => {
  const store = pack(budget());
  const lidl = applyToStore(store, doc(once({
    request: { externalId: "lidl" },
    item: { label: "Ticket", amount: 10, merchant: "Lidl" },
  })));
  assert.equal(lidl.lines[0], "Ticket " + eur(10) + " → Courses");
  assert.equal(store.profiles[0].data.expenses[0].amount, 10);

  const named = applyToStore(store, doc(once({
    request: { externalId: "cadeau", category: "Cadeaux" },
    item: { label: "Lidl", amount: 6 },
  })));
  assert.equal(named.results[0].parent, "Cadeaux");
  assert.equal(store.profiles[0].data.expenses.length, 2);
  assert.equal(store.profiles[0].data.expenses[1].label, "Cadeaux");
  assert.equal(store.profiles[0].data.expenses[1].items[0].note, "Lidl");

  const alias = applyToStore(store, doc({
    op: "add",
    target: "expense",
    source: "grok",
    externalId: "alias",
    parent: "courses",
    item: { kind: "once", label: "Eau", amount: 1, month: "2026-12" },
  }));
  assert.equal(alias.ok, true, alias.error);
  assert.equal(alias.results[0].parent, "Courses");
  assert.equal(store.profiles[0].data.expenses[0].amount, 11);

  const alone = applyToStore(store, doc(once({
    request: { externalId: "casque" },
    item: { label: "Casque", amount: 40 },
  })));
  assert.match(alone.lines[0], /Casque .*ajouté ✔/);
  const casque = store.profiles[0].data.expenses.find((expense) => expense.label === "Casque");
  assert.equal(casque.externalId, "casque");
  assert.equal(casque.items, undefined);

  const accent = applyToStore(store, doc(once({
    request: { externalId: "marche" },
    item: { label: "INTERMARCHE", amount: 3 },
  })));
  assert.equal(accent.results[0].parent, "Courses");
});

test("modifier et supprimer une micro-transaction par externalId", () => {
  const data = budget();
  data.expenses.push({ kind: "once", label: "Courses", amount: 40, month: "2026-12" });
  const store = pack(data);
  const added = applyToStore(store, doc(once()));
  assert.equal(added.ok, true, added.error);
  let courses = store.profiles[0].data.expenses[0];
  assert.equal(courses.items[0].note, "Solde initial");
  assert.equal(courses.items[0].amount, 40);
  assert.equal(courses.items[1].note, "Monster");
  assert.equal(courses.amount, 42.8);

  const updated = applyToStore(store, doc({
    op: "update",
    target: "expense",
    source: "grok",
    externalId: "grok-monster",
    item: { amount: 3, label: "Monster energy" },
  }));
  assert.equal(updated.ok, true, updated.error);
  assert.match(updated.lines[0], /Monster energy .*→ Courses modifié ✔/);
  courses = store.profiles[0].data.expenses[0];
  assert.equal(courses.items[1].amount, 3);
  assert.equal(courses.items[1].note, "Monster energy");
  assert.equal(courses.amount, 43);

  const moved = applyToStore(store, doc({
    op: "update",
    target: "expense",
    source: "grok",
    externalId: "grok-monster",
    item: { month: "2027-01", category: "Laverie" },
  }));
  assert.equal(moved.ok, true, moved.error);
  assert.equal(moved.results[0].parent, "Laverie");
  courses = store.profiles[0].data.expenses.find((expense) => expense.label === "Courses");
  assert.equal(courses.items.length, 1);
  assert.equal(courses.amount, 40);
  const laundry = store.profiles[0].data.expenses.find((expense) => expense.label === "Laverie");
  assert.equal(laundry.month, "2027-01");
  assert.equal(laundry.items[0].externalId, "grok-monster");
  assert.equal(laundry.amount, 3);

  const removed = applyToStore(store, doc({
    op: "delete",
    target: "expense",
    externalId: "grok-monster",
  }));
  assert.equal(removed.results[0].status, "supprime");
  assert.match(removed.lines[0], /→ Laverie supprimé ✔/);
  assert.equal(store.profiles[0].data.expenses.some((expense) => expense.label === "Laverie"), false);
  courses = store.profiles[0].data.expenses.find((expense) => expense.label === "Courses");
  assert.equal(courses.amount, 40);

  const gone = applyToStore(store, doc({ op: "delete", target: "expense", externalId: "grok-monster" }));
  assert.equal(gone.results[0].status, "absent");
  assert.equal(gone.changed, false);
});

test("une category seule sur une dépense déjà identifiée ne retire pas ses lignes", () => {
  const data = budget();
  data.expenses.push({
    kind: "once",
    label: "Courses",
    amount: 42.8,
    month: "2026-12",
    externalId: "courses-parent",
    source: "grok",
    items: [
      { day: "2026-12-01", note: "Solde initial", amount: 40 },
      { day: "2026-12-04", note: "Monster", amount: 2.8, externalId: "grok-monster" },
    ],
  });
  const store = pack(data);
  const out = applyToStore(store, doc({
    op: "update",
    target: "expense",
    source: "grok",
    externalId: "courses-parent",
    item: { category: "Courses" },
  }));
  assert.equal(out.ok, true, out.error);
  assert.equal(out.changed, false);
  const expense = store.profiles[0].data.expenses[0];
  assert.equal(expense.items.length, 2);
  assert.equal(expense.amount, 42.8);
});

test("sans correspondance de règle, Freezer reste une dépense, et une répétition n’est pas regroupée", () => {
  const data = budget();
  data.groupRules = [{ label: "Courses", keywords: ["Free"] }];
  const store = pack(data);
  const freezer = applyToStore(store, doc(once({
    request: { externalId: "freezer" },
    item: { label: "Freezer", amount: 80 },
  })));
  assert.equal(freezer.results[0].status, "ajoute");
  assert.equal(freezer.results[0].parent, undefined);
  assert.equal(store.profiles[0].data.expenses[0].label, "Freezer");
  assert.equal(store.profiles[0].data.expenses[0].items, undefined);

  const word = applyToStore(store, doc(once({
    request: { externalId: "free" },
    item: { label: "Free mobile", amount: 9 },
  })));
  assert.equal(word.results[0].parent, "Courses");
  assert.equal(store.profiles[0].data.expenses.length, 2);

  const repeat = applyToStore(store, doc({
    op: "add",
    target: "expense",
    source: "grok",
    externalId: "pizza-mois",
    item: { kind: "repeat", label: "Pizza", amount: 12, start: "2026-12", end: "2027-02" },
  }));
  assert.equal(repeat.ok, true, repeat.error);
  const pizza = store.profiles[0].data.expenses.find((expense) => expense.externalId === "pizza-mois");
  assert.equal(pizza.kind, "repeat");
  assert.equal(pizza.items, undefined);
});

test("les réglages et la saisie montrent le regroupement", () => {
  const uiA = fs.readFileSync(path.join(__dirname, "../src/ui-a.js"), "utf8");
  const uiB = fs.readFileSync(path.join(__dirname, "../src/ui-b.js"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "../src/styles.css"), "utf8");
  assert.match(uiA, /group-notice/);
  assert.match(uiA, /data-action="undo-group"/);
  assert.match(uiA, /data-action="separate-group"/);
  assert.match(uiA, /Garder séparée/);
  assert.match(uiB, /Nouvelle catégorie/);
  assert.match(uiB, /data-action="add-keyword"/);
  assert.match(uiB, /data-action="remove-keyword"/);
  assert.match(uiB, /data-action="add-group"/);
  assert.match(uiB, /data-action="remove-group"/);
  assert.match(uiB, /attachGrouped/);
  assert.match(css, /\.group-notice/);
  assert.match(css, /\.keyword-chip/);
});
