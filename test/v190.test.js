const test = require("node:test");
const assert = require("node:assert/strict");
const { blankBudget, forecast, normalize, openStore } = require("../src/engine.js");

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 0.02, `${label}: ${actual} ≠ ${expected}`);
}

function budget() {
  const data = blankBudget(new Date("2026-12-15T12:00:00Z"));
  data.start = "2026-12";
  data.salary = 1000;
  data.floor = 0;
  data.debts = [{
    person: "Evan",
    amount: 400,
    paid: 0,
    cap: 200,
    mode: "Progressif",
    settled: false,
    pause: false,
    halfBills: false,
    after: "",
    start: "2026-12",
  }];
  return data;
}

test("des dépenses au-delà du disponible rendent le reste négatif, sans réduire les remboursements", () => {
  const data = budget();
  data.expenses = [{ kind: "once", label: "Courses", amount: 100, month: "2026-12" }];
  let row = forecast(data, { y: 2026, m: 12 })[0];
  near(row.cashPaid, 200, "remboursement prévu");
  near(row.reste, 700, "reste avant le surplus");
  near(row.debts[0].close, 200, "encore dû avant");

  data.expenses[0].amount = 900;
  row = forecast(data, { y: 2026, m: 12 })[0];
  near(row.cashPaid, 200, "remboursement inchangé");
  near(row.reste, -100, "reste négatif");
  near(row.debts[0].pay, 200, "paiement Evan");
  near(row.debts[0].close, 200, "encore dû inchangé");
  near(row.encore, 200, "encore dû du mois");
});

test("un reste négatif se reporte au mois suivant", () => {
  const data = budget();
  data.expenses = [{ kind: "once", label: "Courses", amount: 900, month: "2026-12" }];
  const rows = forecast(data, { y: 2026, m: 12 });
  const by = Object.fromEntries(rows.map((row) => [row.id, row]));
  near(by["2026-12"].reste, -100, "décembre");
  near(by["2027-01"].report, -100, "déjà en poche janvier");
  near(by["2027-01"].cashPaid, 200, "janvier rembourse encore");
  near(by["2027-01"].reste, 700, "janvier après report");

  const alone = forecast(data, { y: 2026, m: 12 }, null, { carry: false });
  const off = Object.fromEntries(alone.map((row) => [row.id, row]));
  near(off["2026-12"].reste, -100, "décembre sans report");
  near(off["2027-01"].report, 0, "janvier part de zéro");
  near(off["2027-01"].reste, 800, "janvier seul");
});

test("un ancien fichier sans découvert reste lisible, et le réglage se garde", () => {
  const data = budget();
  delete data.overdraft;
  normalize(data);
  assert.equal(data.overdraft, 0);
  data.overdraft = 250;
  const store = openStore({ version: 2, activeId: "p", profiles: [{ id: "p", name: "Perso", data }] });
  assert.equal(store.profiles[0].data.overdraft, 250);
  assert.equal(store.profiles[0].data.debts[0].person, "Evan");
  const row = forecast(store.profiles[0].data, { y: 2026, m: 12 })[0];
  near(row.overdraft, 250, "découvert du mois");
});
