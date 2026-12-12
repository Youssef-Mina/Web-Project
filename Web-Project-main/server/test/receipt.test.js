// npm test — the guest order/receipt link: shows receipt details, stops working after 30 days.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Order = require("../src/models/Order");

const DAY_MS = 24 * 60 * 60 * 1000;
let mongo, restaurant, table, n = 0;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  restaurant = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  table = await Table.create({ restaurantId: restaurant._id, number: "7" });
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

async function makeOrder(ageDays = 0) {
  n += 1;
  const createdAt = new Date(Date.now() - ageDays * DAY_MS);
  const order = new Order({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: "7",
    items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "Tea", unitPricePiastres: 1500, qty: 2, lineTotalPiastres: 3000 }],
    totalPiastres: 3000,
    status: "served",
    paidAt: createdAt,
    clientRequestId: `receipt-${n}`,
    createdAt
  });
  return order.save();
}

const get = (order, t = order.trackingToken) =>
  request(app).get(`/api/v1/public/orders/${order._id}`).query({ t });

test("the order reply has what the receipt shows: restaurant, dates, table, items, total", async () => {
  const res = await get(await makeOrder());
  assert.equal(res.status, 200);
  assert.equal(res.body.restaurant.name, "Nile Café");
  assert.equal(res.body.table.number, "7");
  assert.equal(res.body.totalPiastres, 3000);
  assert.ok(res.body.placedAt && res.body.paidAt);
  assert.equal(res.body.trackingToken, undefined);
});

test("a link from 29 days ago still works; 31 days ago is a 404", async () => {
  assert.equal((await get(await makeOrder(29))).status, 200);
  const old = await get(await makeOrder(31));
  assert.equal(old.status, 404);
  assert.match(old.body.error, /expired/);
});

test("a wrong token is still a plain 404", async () => {
  const order = await makeOrder();
  assert.equal((await get(order, "x".repeat(32))).status, 404);
});
