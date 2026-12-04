const test = require("node:test");
const assert = require("node:assert/strict");
const { blankBudget, normalize, defaultGroupRules, matchGroup } = require("../src/engine.js");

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
