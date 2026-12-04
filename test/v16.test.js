const test = require("node:test");
const assert = require("node:assert/strict");
const { blankBudget, forecast, normalize } = require("../src/engine.js");
const { parseDocument, applyToStore } = require("../src/inbox.js");

function budget() {
  const data = blankBudget(new Date("2026-10-15T12:00:00Z"));
  data.salary = 1000;
  data.floor = 0;
  return data;
}

function pack(data) {
  return {
    version: 2,
    activeId: "p",
    profiles: [{ id: "p", name: "Perso", data }],
  };
}

function doc(body) {
  const parsed = parseDocument(JSON.stringify(body));
  assert.equal(parsed.ok, true, parsed.error);
  return parsed.document;
}

function byMonth(data, opts) {
  const rows = forecast(data, { y: 2026, m: 10 }, null, opts);
  return Object.fromEntries(rows.map((row) => [row.id, row]));
}

test("une rentrée s’ajoute au mois, le salaire reste à part, l’extra retire toujours", () => {
  const data = budget();
  data.incomes = [{ label: "Action Logement", amount: 180, month: "2026-11" }];
  data.exceptions = [{ month: "2026-11", extra: 20, extraLabel: "déjà sorti" }];
  const by = byMonth(data);
  assert.equal(by["2026-11"].salary, 1000);
  assert.equal(by["2026-11"].otherIncome, 180);
  assert.equal(by["2026-11"].incomeDetail[0].label, "Action Logement");
  assert.equal(by["2026-11"].extra, 20);
  assert.equal(by["2026-10"].reste, 1000);
  assert.equal(by["2026-11"].reste, 1000 + 1000 + 180 - 20);
});

test("le report cumulé est le comportement par défaut, et on peut le couper", () => {
  const data = budget();
  const on = byMonth(data);
  const off = byMonth(data, { carry: false });
  assert.equal(on["2026-11"].report, 1000);
  assert.equal(on["2026-11"].reste, 2000);
  assert.equal(off["2026-10"].reste, 1000);
  assert.equal(off["2026-11"].report, 0);
  assert.equal(off["2026-11"].reste, 1000);
  assert.equal(off["2026-12"].reste, 1000);
  assert.equal(on["2026-12"].report, 2000);
});

test("une dépense sans lignes garde son montant, et les lignes font le total", () => {
  const data = budget();
  data.expenses.push({ kind: "once", label: "Courses", amount: 40, month: "2026-12" });
  let by = byMonth(data);
  assert.equal(by["2026-12"].expenses, 40);
  data.expenses[0].items = [
    { day: "2026-12-01", note: "Solde initial", amount: 40 },
    { day: "2026-12-04", note: "Carrefour", amount: 12 },
  ];
  data.expenses[0].amount = 52;
  by = byMonth(data);
  assert.equal(by["2026-12"].expenses, 52);
  const old = { kind: "once", label: "Laverie", amount: 5, month: "2026-12" };
  normalize({ expenses: [old], charges: [] });
  assert.equal(old.amount, 5);
  assert.equal(old.items, undefined);
});

test("une répétition détaillée ne change que le mois des lignes", () => {
  const data = budget();
  data.expenses.push({
    kind: "repeat",
    label: "Courses",
    amount: 30,
    start: "2026-10",
    end: "2026-12",
    items: [{ day: "2026-12-04", note: "Marché", amount: 12 }],
  });
  const by = byMonth(data);
  assert.equal(by["2026-10"].expenses, 30);
  assert.equal(by["2026-11"].expenses, 30);
  assert.equal(by["2026-12"].expenses, 12);
});

test("une demande de rentrée et une ligne ajoutée à Courses", () => {
  const data = budget();
  data.expenses.push({ kind: "once", label: "Courses", amount: 40, month: "2026-12" });
  const store = pack(data);
  const income = applyToStore(store, doc({
    version: 1,
    source: "grok",
    op: "add",
    target: "income",
    externalId: "grok-prime",
    item: { label: "Prime d’activité", amount: 90, month: "2026-12" },
  }));
  assert.equal(income.ok, true, income.error);
  assert.match(income.lines[0], /ajouté ✔/);
  assert.equal(store.profiles[0].data.incomes[0].amount, 90);

  const entry = {
    version: 1,
    source: "grok",
    op: "add",
    target: "expense",
    externalId: "grok-courses-2026-12-04",
    match: { label: "Courses", month: "2026-12" },
    item: {
      label: "Courses",
      month: "2026-12",
      entry: { day: "2026-12-04", note: "Carrefour", amount: 12 },
    },
  };
  const first = applyToStore(store, doc(entry));
  assert.equal(first.ok, true, first.error);
  assert.match(first.lines[0], /Courses .*ajouté ✔/);
  const courses = store.profiles[0].data.expenses[0];
  assert.equal(courses.items.length, 2);
  assert.equal(courses.items[0].note, "Solde initial");
  assert.equal(courses.items[0].amount, 40);
  assert.equal(courses.items[1].note, "Carrefour");
  assert.equal(courses.amount, 52);
  assert.equal(store.profiles[0].data.expenses.length, 1);

  const again = applyToStore(store, doc(entry));
  assert.equal(again.results[0].status, "deja");
  assert.equal(courses.items.length, 2);
  assert.equal(courses.amount, 52);
});

test("une ligne sans dépense existante crée la dépense", () => {
  const store = pack(budget());
  const out = applyToStore(store, doc({
    op: "add",
    target: "expense",
    source: "grok",
    externalId: "grok-laverie-1",
    item: {
      label: "Laverie",
      month: "2026-12",
      entry: { day: "2026-12-02", note: "Laverie", amount: 5 },
    },
  }));
  assert.equal(out.ok, true, out.error);
  const expense = store.profiles[0].data.expenses[0];
  assert.equal(expense.label, "Laverie");
  assert.equal(expense.amount, 5);
  assert.equal(expense.items.length, 1);
  assert.equal(expense.items[0].note, "Laverie");
  const by = byMonth(store.profiles[0].data);
  assert.equal(by["2026-12"].expenses, 5);
});
