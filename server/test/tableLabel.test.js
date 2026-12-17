// npm test — one rule for showing a table: digits get "Table" in front, names don't.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { tableLabel } = require("../src/services/tableLabel");
const paymob = require("../src/services/paymob");

test("digits are shown as Table N", () => {
  assert.equal(tableLabel("7"), "Table 7");
  assert.equal(tableLabel("012"), "Table 012");
  assert.equal(tableLabel("\u0667"), "Table \u0667"); // Arabic-Indic seven
});

test("any other name is shown as it is", () => {
  for (const name of ["Terrace 10", "12A", "Bar", "7 ", ""]) {
    assert.equal(tableLabel(name), name);
  }
});

test("Paymob gets the same table label", () => {
  const order = { _id: "o1", totalPiastres: 100, items: [] };
  const lastName = (tableNumber) => paymob
    .intentionBody({ ...order, tableNumber }, "o1-1", 1, "https://api.example.test")
    .billing_data.last_name;
  assert.equal(lastName("7"), "Table 7");
  assert.equal(lastName("Terrace 10"), "Terrace 10");
});
