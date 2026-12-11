// npm test — EGP from a manager's form -> integer piastres (CLAUDE.md rule 1)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { egpToPiastres, MAX_PRICE_EGP } = require("../src/services/money");

test("converts EGP with up to 2 decimals to whole piastres", () => {
  assert.equal(egpToPiastres(70.5), 7050);
  assert.equal(egpToPiastres(70.55), 7055);
  assert.equal(egpToPiastres(0.1), 10);
  assert.equal(egpToPiastres(1.15), 115); // 1.15 * 100 = 114.99999999999999 in floats
  assert.equal(egpToPiastres(45), 4500);
  assert.equal(egpToPiastres(0), 0);
  assert.equal(egpToPiastres(MAX_PRICE_EGP), MAX_PRICE_EGP * 100);
});

test("rejects negatives, more than 2 decimals and absurd values", () => {
  for (const bad of [-1, -0.01, 70.505, 0.001, MAX_PRICE_EGP + 0.01, 1e12, NaN, Infinity]) {
    assert.throws(() => egpToPiastres(bad), { status: 400 }, `accepted ${bad}`);
  }
});

test("rejects anything that is not a number", () => {
  for (const bad of ["70.50", null, undefined, true, {}, []]) {
    assert.throws(() => egpToPiastres(bad), { status: 400 }, `accepted ${JSON.stringify(bad)}`);
  }
});
