const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { blankBudget, forecast, normalize } = require("../src/engine.js");
const { parseDocument, applyToStore } = require("../src/inbox.js");
const { backupBudgetOnce } = require("../electron/backup.js");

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

function byMonth(data) {
  const rows = forecast(data, { y: 2026, m: 10 });
  return Object.fromEntries(rows.map((row) => [row.id, row.otherIncome]));
}

test("une rentrée avec seulement month devient un mois unique, et reste lisible", () => {
  const item = { label: "Action Logement", amount: 180, month: "2026-12" };
  normalize({ incomes: [item], charges: [], expenses: [] });
  assert.equal(item.start, "2026-12");
  assert.equal(item.end, "2026-12");
  assert.equal(item.month, "2026-12");
  normalize({ incomes: [item], charges: [], expenses: [] });
  assert.equal(item.end, "2026-12");
  const data = budget();
  data.incomes = [item];
  const by = byMonth(data);
  assert.equal(by["2026-11"], 0);
  assert.equal(by["2026-12"], 180);
  assert.equal(by["2027-01"], 0);
});

test("début et fin comptent chaque mois, et sans fin ça continue", () => {
  const ranged = budget();
  ranged.incomes = [{ label: "Prime d’activité", amount: 90, start: "2026-12", end: "2027-12", month: "2026-12" }];
  let by = byMonth(ranged);
  assert.equal(by["2026-11"], 0);
  assert.equal(by["2026-12"], 90);
  assert.equal(by["2027-06"], 90);
  assert.equal(by["2027-12"], 90);
  assert.equal(by["2028-01"], 0);

  const open = budget();
  open.incomes = [{ label: "Action Logement", amount: 50, start: "2027-01", month: "2027-01" }];
  normalize(open);
  assert.equal(open.incomes[0].end, undefined);
  assert.equal(open.incomes[0].month, "2027-01");
  by = byMonth(open);
  assert.equal(by["2026-12"], 0);
  assert.equal(by["2027-01"], 50);
  assert.equal(by["2027-08"], 50);
});

test("l’inbox accepte month, start et end", () => {
  const store = pack(budget());
  const once = applyToStore(store, doc({
    op: "add",
    target: "income",
    source: "grok",
    externalId: "prime",
    item: { label: "Prime d’activité", amount: 90, month: "2026-12" },
  }));
  assert.equal(once.ok, true, once.error);
  assert.equal(store.profiles[0].data.incomes[0].start, "2026-12");
  assert.equal(store.profiles[0].data.incomes[0].end, "2026-12");
  assert.equal(store.profiles[0].data.incomes[0].month, "2026-12");

  const again = applyToStore(store, doc({
    op: "add",
    target: "income",
    source: "grok",
    externalId: "prime",
    item: { label: "Prime d’activité", amount: 90, month: "2026-12" },
  }));
  assert.equal(again.results[0].status, "deja");
  assert.equal(store.profiles[0].data.incomes.length, 1);

  const range = applyToStore(store, doc({
    op: "add",
    target: "income",
    source: "grok",
    externalId: "logement",
    item: { label: "Action Logement", amount: 180, start: "2026-12", end: "2027-12" },
  }));
  assert.equal(range.ok, true, range.error);
  assert.match(range.results[0].detail, /2026-12 → 2027-12/);
  const row = store.profiles[0].data.incomes[1];
  assert.equal(row.month, "2026-12");
  assert.equal(row.end, "2027-12");

  const updated = applyToStore(store, doc({
    op: "update",
    target: "income",
    source: "grok",
    externalId: "logement",
    item: { amount: 200 },
  }));
  assert.equal(updated.ok, true, updated.error);
  assert.equal(store.profiles[0].data.incomes[1].amount, 200);
  assert.equal(store.profiles[0].data.incomes[1].end, "2027-12");
  assert.equal(store.profiles[0].data.incomes[1].month, "2026-12");

  const bad = applyToStore(store, doc({
    op: "add",
    target: "income",
    source: "grok",
    externalId: "trop-tot",
    item: { label: "X", amount: 10, start: "2027-03", end: "2026-12" },
  }));
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "dernier mois avant le début");
});

test("la copie du budget 1.6 est faite une seule fois", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-backup-"));
  const file = path.join(dir, "budget.json");
  const backup = path.join(dir, "budget.backup-1.6.json");
  assert.equal(backupBudgetOnce(file), false);
  fs.writeFileSync(file, "{\"version\":2,\"note\":\"avant\"}");
  assert.equal(backupBudgetOnce(file), true);
  assert.equal(fs.readFileSync(backup, "utf8"), "{\"version\":2,\"note\":\"avant\"}");
  fs.writeFileSync(file, "{\"version\":2,\"note\":\"apres\"}");
  assert.equal(backupBudgetOnce(file), false);
  assert.equal(fs.readFileSync(backup, "utf8"), "{\"version\":2,\"note\":\"avant\"}");
  assert.match(fs.readFileSync(path.join(__dirname, "../electron/main.js"), "utf8"), /backupBudgetOnce\(budgetFile\(\)\)/);
  assert.match(fs.readFileSync(path.join(__dirname, "../src/ui-a.js"), "utf8"), /toggle-carry/);
  assert.match(fs.readFileSync(path.join(__dirname, "../src/ui-b.js"), "utf8"), /dressFolds/);
  assert.match(fs.readFileSync(path.join(__dirname, "../src/ui-b.js"), "utf8"), /Argent et rentrées/);
});
