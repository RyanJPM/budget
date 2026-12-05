const test = require("node:test");
const assert = require("node:assert/strict");
const { classifyExpense, expenseShownAmount } = require("../src/engine.js");

test("les dépenses se rangent en ce mois, à venir, récurrentes et passées", () => {
  assert.equal(classifyExpense({ kind: "once", month: "2026-12", amount: 10 }, "2026-12"), "now");
  assert.equal(classifyExpense({ kind: "once", month: "2027-02", amount: 10 }, "2026-12"), "later");
  assert.equal(classifyExpense({ kind: "once", month: "2026-10", amount: 10 }, "2026-12"), "past");
  assert.equal(classifyExpense({ kind: "repeat", start: "2026-10", end: "2027-03", amount: 30 }, "2026-12"), "repeat");
  assert.equal(classifyExpense({ kind: "repeat", start: "2026-01", end: "2026-06", amount: 30 }, "2026-12"), "past");
  assert.equal(classifyExpense({ kind: "installment", start: "2027-01", first: 80, next: 40, count: 2 }, "2026-12"), "later");
  assert.equal(classifyExpense({ kind: "installment", start: "2026-11", first: 80, next: 40, count: 3 }, "2026-12"), "repeat");
});

test("un montant vide reste à zéro, un prélèvement montre le suivant", () => {
  assert.equal(expenseShownAmount({ kind: "once", amount: null }), 0);
  assert.equal(expenseShownAmount({ kind: "once", amount: 8 }), 8);
  assert.equal(expenseShownAmount({ kind: "installment", first: 80, next: 40 }), 40);
  assert.equal(expenseShownAmount({ kind: "installment", first: 80, next: 0 }), 80);
});
