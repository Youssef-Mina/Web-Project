// npm test  (pure function, no database)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { priceOrder, PricingError, MAX_QTY, MAX_LINES } = require("../src/services/pricing");

const menu = [
  { _id: "a".repeat(24), name: "Koshari", pricePiastres: 8550, isAvailable: true },
  { _id: "b".repeat(24), name: "Mint tea", pricePiastres: 2500, isAvailable: true },
  { _id: "c".repeat(24), name: "Om Ali", pricePiastres: 7050, isAvailable: false }
];
const [koshari, tea, omAli] = menu.map((item) => item._id);

function rejects(fn, status, code) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof PricingError, `expected PricingError, got ${err}`);
    assert.equal(err.status, status);
    if (code) assert.equal(err.code, code);
    return true;
  });
}

test("prices each line from the menu and adds an integer total", () => {
  const { lines, totalPiastres } = priceOrder(
    [{ menuItemId: koshari, qty: 2 }, { menuItemId: tea, qty: 3 }],
    menu
  );
  assert.deepEqual(lines, [
    { menuItemId: koshari, name: "Koshari", unitPricePiastres: 8550, qty: 2, lineTotalPiastres: 17100 },
    { menuItemId: tea, name: "Mint tea", unitPricePiastres: 2500, qty: 3, lineTotalPiastres: 7500 }
  ]);
  assert.equal(totalPiastres, 24600);
  assert.ok(Number.isInteger(totalPiastres));
});

test("ignores any price the browser sends", () => {
  const { lines, totalPiastres } = priceOrder(
    [{ menuItemId: koshari, qty: 1, pricePiastres: 1, unitPricePiastres: 1, lineTotalPiastres: 1, price: 0.01 }],
    menu
  );
  assert.equal(lines[0].unitPricePiastres, 8550);
  assert.equal(lines[0].lineTotalPiastres, 8550);
  assert.equal(totalPiastres, 8550);
});

test("rejects an item that is not on this restaurant's menu", () => {
  rejects(() => priceOrder([{ menuItemId: "d".repeat(24), qty: 1 }], menu), 400, "UNKNOWN_ITEMS");
});

test("rejects sold-out items with 409 and lists them", () => {
  assert.throws(
    () => priceOrder([{ menuItemId: koshari, qty: 1 }, { menuItemId: omAli, qty: 1 }], menu),
    (err) => {
      assert.equal(err.status, 409);
      assert.equal(err.code, "ITEMS_UNAVAILABLE");
      assert.equal(err.message, "Sorry, Om Ali is no longer available");
      assert.deepEqual(err.items, [{ id: omAli, name: "Om Ali" }]);
      return true;
    }
  );
});

test("qty must be a whole number from 1 to 20", () => {
  for (const qty of [0, -1, MAX_QTY + 1, 1.5, "2", null, undefined]) {
    rejects(() => priceOrder([{ menuItemId: koshari, qty }], menu), 400);
  }
  assert.equal(priceOrder([{ menuItemId: koshari, qty: 1 }], menu).totalPiastres, 8550);
  assert.equal(priceOrder([{ menuItemId: koshari, qty: MAX_QTY }], menu).totalPiastres, 8550 * MAX_QTY);
});

test("an order has 1 to 30 lines, each item once", () => {
  rejects(() => priceOrder([], menu), 400);
  rejects(() => priceOrder("not a list", menu), 400);
  const tooMany = Array.from({ length: MAX_LINES + 1 }, (_, i) => ({ menuItemId: String(i), qty: 1 }));
  rejects(() => priceOrder(tooMany, menu), 400);
  rejects(() => priceOrder([{ menuItemId: koshari, qty: 1 }, { menuItemId: koshari, qty: 1 }], menu), 400);
});
