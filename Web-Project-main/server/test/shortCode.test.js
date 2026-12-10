// npm test — order short codes are unique per restaurant per (Cairo) day.
const { test, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");

const realNewShortCode = Order.newShortCode;
let mongo;
let nile, grill, nileTable, grillTable, tea;
let n = 0;

function orderFields(restaurant, table, extra = {}) {
  n += 1;
  return {
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: tea._id, name: "Tea", unitPricePiastres: 1500, qty: 1, lineTotalPiastres: 1500 }],
    totalPiastres: 1500,
    clientRequestId: `short-code-test-${n}`,
    ...extra
  };
}

const placeOrder = () =>
  request(app).post("/api/v1/public/orders").send({
    qrToken: nileTable.qrToken,
    items: [{ menuItemId: String(tea._id), qty: 1 }],
    clientRequestId: crypto.randomUUID()
  });

// Order.newShortCode returns these codes in turn (the last one forever).
function nextCodes(...codes) {
  Order.newShortCode = () => (codes.length > 1 ? codes.shift() : codes[0]);
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Order.init(); // unique indexes ready

  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  nileTable = await Table.create({ restaurantId: nile._id, number: "7" });
  grillTable = await Table.create({ restaurantId: grill._id, number: "7" });
  const drinks = await Category.create({ restaurantId: nile._id, name: "Drinks" });
  tea = await MenuItem.create({ restaurantId: nile._id, categoryId: drinks._id, name: "Tea", pricePiastres: 1500 });
});

afterEach(() => {
  Order.newShortCode = realNewShortCode;
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("orderDay is the calendar day in Cairo, not UTC", () => {
  // 23:30 UTC on 29 Nov is 01:30 on 30 Nov in Cairo (UTC+2)
  assert.equal(Order.orderDay(new Date("2026-11-29T23:30:00Z")), "2026-11-30");
  assert.equal(Order.orderDay(new Date("2026-11-29T12:00:00Z")), "2026-11-29");
});

test("a new order gets today's Cairo day", async () => {
  const order = await Order.create(orderFields(nile, nileTable));
  assert.equal(order.day, Order.orderDay(new Date()));
});

test("the same short code twice on one day at one restaurant is rejected", async () => {
  await Order.create(orderFields(nile, nileTable, { shortCode: "KKKK" }));
  await assert.rejects(Order.create(orderFields(nile, nileTable, { shortCode: "KKKK" })), (err) => {
    assert.equal(err.code, 11000);
    assert.ok(err.keyPattern.shortCode);
    return true;
  });
});

test("the same short code is fine at another restaurant or on another day", async () => {
  await Order.create(orderFields(nile, nileTable, { shortCode: "MMMM" }));
  await Order.create(orderFields(grill, grillTable, { shortCode: "MMMM" }));
  await Order.create(orderFields(nile, nileTable, { shortCode: "MMMM", day: "2026-01-01" }));
  assert.equal(await Order.countDocuments({ shortCode: "MMMM" }), 3);
});

test("POST /api/v1/public/orders picks a new code when the first one is taken today", async () => {
  await Order.create(orderFields(nile, nileTable, { shortCode: "AAAA" }));
  nextCodes("AAAA", "AAAA", "BBBB");

  const res = await placeOrder();
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.shortCode, "BBBB");
  assert.equal(await Order.countDocuments({ restaurantId: nile._id, shortCode: "AAAA" }), 1);
});

test("POST /api/v1/public/orders gives up with 500 if every code is taken", async () => {
  await Order.create(orderFields(nile, nileTable, { shortCode: "ZZZZ" }));
  nextCodes("ZZZZ");
  const before = await Order.countDocuments();

  const originalError = console.error;
  console.error = () => {}; // the handler logs 500s; keep test output clean
  try {
    const res = await placeOrder();
    assert.equal(res.status, 500);
    assert.ok(res.body.error);
  } finally {
    console.error = originalError;
  }
  assert.equal(await Order.countDocuments(), before);
});

test("older orders without a day don't block today's codes", async () => {
  const old = await Order.create(orderFields(nile, nileTable, { shortCode: "PPPP" }));
  await Order.collection.updateOne({ _id: old._id }, { $unset: { day: "" } });
  await Order.collection.insertOne({ ...(await Order.findById(old._id).lean()), _id: new mongoose.Types.ObjectId(),
    clientRequestId: "legacy-copy", trackingToken: "legacy-copy" }); // a second day-less PPPP is allowed
  nextCodes("PPPP");
  const res = await placeOrder();
  assert.equal(res.status, 201);
  assert.equal(res.body.shortCode, "PPPP");
});
