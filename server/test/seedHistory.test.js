// npm test — npm run seed-history: past orders for the dashboard, and removing them again.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { refuseReason, seedHistory, removeHistory } = require("../src/scripts/seedHistory");
const analytics = require("../src/services/analytics");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");

const NOW = new Date("2026-03-15T10:00:00Z");
let mongo, nile, closed, realOrderId, result;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Order.init(); // unique (restaurant, day, shortCode) index in place

  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  const table = await Table.create({ restaurantId: nile._id, number: "7" });
  const drinks = await Category.create({ restaurantId: nile._id, name: "Drinks" });
  const tea = await MenuItem.create({ restaurantId: nile._id, categoryId: drinks._id, name: "Tea", pricePiastres: 1500 });
  await MenuItem.create({ restaurantId: nile._id, categoryId: drinks._id, name: "Coffee", pricePiastres: 3550 });

  closed = await Restaurant.create({ name: "Closed Bar", slug: "closed-bar", status: "suspended" });
  await Table.create({ restaurantId: closed._id, number: "1" });

  const real = await Order.create({
    restaurantId: nile._id, tableId: table._id, tableNumber: "7",
    items: [{ menuItemId: tea._id, name: "Tea", unitPricePiastres: 1500, qty: 1, lineTotalPiastres: 1500 }],
    totalPiastres: 1500, clientRequestId: "real-order"
  });
  realOrderId = real._id;

  result = await seedHistory({ now: NOW, days: 60 });
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("refuses production databases, except the demo one", () => {
  const uri = (db) => `mongodb+srv://u:p@cluster.example.net/${db}?retryWrites=true`;
  assert.match(refuseReason({}), /MONGO_URI is missing/);
  assert.match(refuseReason({ NODE_ENV: "production", MONGO_URI: uri("qr_ordering") }), /Refusing/);
  assert.match(refuseReason({ NODE_ENV: "production", MONGO_URI: uri("") }), /Refusing/);
  assert.equal(refuseReason({ NODE_ENV: "production", MONGO_URI: uri("qr_ordering_demo") }), null);
  assert.equal(refuseReason({ MONGO_URI: uri("qr_ordering") }), null); // development
});

test("creates 60 days of past orders for active restaurants only", async () => {
  assert.equal(result.from, "2026-01-14");
  assert.equal(result.to, "2026-03-14"); // yesterday: today's real orders stay apart
  assert.ok(result.total > 60 * 4 * 0.8, `only ${result.total} orders`);

  const seeded = await Order.find({ seeded: true });
  assert.equal(seeded.length, result.total);
  assert.ok(seeded.every((o) => String(o.restaurantId) === String(nile._id)), "suspended restaurant skipped");

  const days = new Set(seeded.map((o) => o.day));
  assert.equal(days.size, 60, "every day has orders");
  for (const o of seeded) {
    assert.ok(o.day >= result.from && o.day <= result.to, o.day);
    assert.equal(o.day, Order.orderDay(o.createdAt), "day is the Cairo day it was placed");
    assert.equal(o.totalPiastres, o.items.reduce((sum, line) => sum + line.lineTotalPiastres, 0));
    assert.ok(Number.isInteger(o.totalPiastres) && o.totalPiastres > 0);
    assert.ok(["served", "payment_failed", "refunded"].includes(o.status), o.status);
    assert.equal(Boolean(o.paidAt), o.status !== "payment_failed");
    assert.equal(o.statusHistory.at(-1).status, o.status);
  }
  assert.ok(seeded.filter((o) => o.status === "served").length > result.total * 0.8, "mostly served");
});

test("the dashboard counts the seeded sales", async () => {
  const seeded = await Order.find({ seeded: true, status: "served" });
  const expected = seeded.reduce((sum, o) => sum + o.totalPiastres, 0);

  const daily = await analytics.dailySales(analytics.parseDayRange({ from: result.from, to: result.to }));
  assert.equal(daily.days.length, 60);
  assert.equal(daily.days.reduce((sum, d) => sum + d.salesPiastres, 0), expected);
  assert.equal(daily.days.reduce((sum, d) => sum + d.paidOrders, 0), seeded.length);
});

test("will not seed twice", async () => {
  await assert.rejects(seedHistory({ now: NOW }), /already has seeded history/);
});

test("--remove deletes only the seeded orders", async () => {
  assert.equal(await removeHistory(), result.total);
  assert.equal(await Order.countDocuments({ seeded: true }), 0);
  assert.ok(await Order.exists({ _id: realOrderId }), "real orders are kept");
});
