// npm test  (node:test + supertest + mongodb-memory-server: a throwaway MongoDB, never Atlas)
// PATCH /api/v1/staff/orders/:id/status: who may move an order to which status, atomically.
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
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo;
let nile, grill, nileTable, grillTable;
const users = {};
let orderCount = 0;

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

async function makeOrder(status, restaurant = nile, table = nileTable) {
  orderCount += 1;
  const order = await Order.create({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "Tea", unitPricePiastres: 2000, qty: 1, lineTotalPiastres: 2000 }],
    totalPiastres: 2000,
    status,
    clientRequestId: `status-test-${orderCount}`
  });
  return String(order._id);
}

async function loginAs(email) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return agent;
}

const setStatus = (agent, id, status) => agent.patch(`/api/v1/staff/orders/${id}/status`).send({ status });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  nileTable = await Table.create({ restaurantId: nile._id, number: "7" });
  grillTable = await Table.create({ restaurantId: grill._id, number: "7" });

  users.kitchen = await makeUser("kitchen@nile.test", "kitchen", nile._id);
  users.waiter = await makeUser("waiter@nile.test", "waiter", nile._id);
  users.manager = await makeUser("manager@nile.test", "manager", nile._id);
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("kitchen: paid -> preparing -> ready; waiter: ready -> served; history records who", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const waiter = await loginAs("waiter@nile.test");
  const id = await makeOrder("paid");

  const preparing = await setStatus(kitchen, id, "preparing");
  assert.equal(preparing.status, 200);
  assert.equal(preparing.body.order.status, "preparing");
  assert.equal(preparing.body.order.trackingToken, undefined);

  const ready = await setStatus(kitchen, id, "ready");
  assert.equal(ready.status, 200);
  assert.equal(ready.body.order.status, "ready");

  const served = await setStatus(waiter, id, "served");
  assert.equal(served.status, 200);
  assert.equal(served.body.order.status, "served");

  const saved = await Order.findById(id);
  assert.deepEqual(
    saved.statusHistory.map((h) => [h.status, String(h.byUserId)]),
    [
      ["preparing", String(users.kitchen._id)],
      ["ready", String(users.kitchen._id)],
      ["served", String(users.waiter._id)]
    ]
  );
  assert.ok(saved.statusHistory.every((h) => h.at instanceof Date));
});

test("manager can make every allowed move", async () => {
  const manager = await loginAs("manager@nile.test");
  const id = await makeOrder("paid");

  for (const status of ["preparing", "ready", "served"]) {
    const res = await setStatus(manager, id, status);
    assert.equal(res.status, 200, status);
    assert.equal(res.body.order.status, status);
  }
});

test("waiter can't start preparing -> 403, order unchanged", async () => {
  const waiter = await loginAs("waiter@nile.test");
  const id = await makeOrder("paid");

  const res = await setStatus(waiter, id, "preparing");
  assert.equal(res.status, 403);
  assert.ok(res.body.error);
  assert.equal((await Order.findById(id)).status, "paid");
});

test("kitchen can't mark served -> 403, order unchanged", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const id = await makeOrder("ready");

  const res = await setStatus(kitchen, id, "served");
  assert.equal(res.status, 403);
  assert.ok(res.body.error);
  assert.equal((await Order.findById(id)).status, "ready");
});

test("moves out of order -> 409 (skip a step, go backwards, unpaid order, non-staff target)", async () => {
  const manager = await loginAs("manager@nile.test");

  const cases = [
    ["paid", "ready"],
    ["paid", "served"],
    ["ready", "preparing"],
    ["served", "ready"],
    ["pending_payment", "preparing"],
    ["preparing", "paid"],
    ["served", "refunded"]
  ];
  for (const [from, to] of cases) {
    const id = await makeOrder(from);
    const res = await setStatus(manager, id, to);
    assert.equal(res.status, 409, `${from} -> ${to}`);
    assert.ok(res.body.error);
    assert.equal((await Order.findById(id)).status, from);
  }
});

test("missing or unknown status -> 400", async () => {
  const manager = await loginAs("manager@nile.test");
  const id = await makeOrder("paid");

  for (const body of [{}, { status: "cooked" }, { status: { $ne: "x" } }]) {
    const res = await manager.patch(`/api/v1/staff/orders/${id}/status`).send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.ok(res.body.error);
  }
});

test("double tap: two staff at once -> exactly one 200, one 409, one history entry", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const manager = await loginAs("manager@nile.test");
  const id = await makeOrder("paid");

  const results = await Promise.all([setStatus(kitchen, id, "preparing"), setStatus(manager, id, "preparing")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);

  const saved = await Order.findById(id);
  assert.equal(saved.status, "preparing");
  assert.equal(saved.statusHistory.filter((h) => h.status === "preparing").length, 1);
});

test("another restaurant's order -> 404, untouched; bad id -> 404", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const grillId = await makeOrder("paid", grill, grillTable);

  const res = await setStatus(kitchen, grillId, "preparing");
  assert.equal(res.status, 404);
  assert.equal(res.body.error, "Order not found");
  assert.equal((await Order.findById(grillId)).status, "paid");

  const bad = await setStatus(kitchen, "not-an-id", "preparing");
  assert.equal(bad.status, 404);
});

test("no cookie -> 401", async () => {
  const id = await makeOrder("paid");
  const res = await setStatus(request(app), id, "preparing");
  assert.equal(res.status, 401);
});
