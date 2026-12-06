const test = require("node:test");
const assert = require("node:assert/strict");
const { canonTheme } = require("../src/engine.js");

test("un thème retiré retombe sur Graphite", () => {
  for (const id of ["studio", "lagon", "lin", "nuit", "braise", "default", "papier", "", null]) {
    assert.equal(canonTheme(id), "graphite");
  }
  for (const id of ["graphite", "encre", "noyer", "neige", "sable", "sauge"]) {
    assert.equal(canonTheme(id), id);
  }
});
