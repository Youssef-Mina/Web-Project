// npm test  (node:test + supertest + mongodb-memory-server: a throwaway MongoDB, never Atlas)
// Proves CLAUDE.md rule 3: staff only ever see their own restaurant's data.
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
const ids = {};

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

async function makeOrder(restaurant, table, status, n) {
  return Order.create({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "Tea", unitPricePiastres: 2000, qty: 1, lineTotalPiastres: 2000 }],
    totalPiastres: 2000,
    status,
    clientRequestId: `${restaurant.slug}-${n}`
  });
}

// Logged-in supertest agent (keeps the cookie between requests)
async function loginAs(email) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return agent;
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  const nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  const grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  const nileTable = await Table.create({ restaurantId: nile._id, number: "7" });
  const grillTable = await Table.create({ restaurantId: grill._id, number: "7" });

  ids.nile = String(nile._id);
  ids.grill = String(grill._id);
  ids.nileOrder = String((await makeOrder(nile, nileTable, "paid", 1))._id);
  await makeOrder(nile, nileTable, "preparing", 2);
  ids.grillOrder = String((await makeOrder(grill, grillTable, "paid", 1))._id);

  await Promise.all([
    makeUser("kitchen@nile.test", "kitchen", nile._id),
    makeUser("waiter@nile.test", "waiter", nile._id),
    makeUser("admin@platform.test", "platform_admin", null)
  ]);
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("no cookie -> 401 on staff and admin routes", async () => {
  for (const path of ["/api/v1/staff/orders", `/api/v1/staff/orders/${ids.nileOrder}`, "/api/v1/admin/restaurants"]) {
    const res = await request(app).get(path);
    assert.equal(res.status, 401, path);
    assert.ok(res.body.error);
  }
});

test("login and /me include the restaurant name (null for platform_admin)", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const me = await kitchen.get("/api/v1/auth/me");
  assert.deepEqual(me.body.restaurant, { name: "Nile Café" });

  const login = await request(app).post("/api/v1/auth/login").send({ email: "admin@platform.test", password: PASSWORD });
  assert.equal(login.body.restaurant, null);
});

test("waiter on /api/v1/admin -> 403", async () => {
  const waiter = await loginAs("waiter@nile.test");
  const res = await waiter.get("/api/v1/admin/restaurants");
  assert.equal(res.status, 403);
  assert.ok(res.body.error);
});

test("platform_admin can list restaurants but is not staff -> 403 on /api/v1/staff", async () => {
  const admin = await loginAs("admin@platform.test");
  const list = await admin.get("/api/v1/admin/restaurants");
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.restaurants.map((r) => r.slug).sort(), ["cairo-grill", "nile-cafe"]);

  const staff = await admin.get("/api/v1/staff/orders");
  assert.equal(staff.status, 403);
});

test("Nile Café kitchen reading a Cairo Grill order by id -> 404", async () => {
  const kitchen = await loginAs("kitchen@nile.test");

  const own = await kitchen.get(`/api/v1/staff/orders/${ids.nileOrder}`);
  assert.equal(own.status, 200);
  assert.equal(own.body.order.restaurantId, ids.nile);
  assert.equal(own.body.order.trackingToken, undefined);

  const other = await kitchen.get(`/api/v1/staff/orders/${ids.grillOrder}`);
  assert.equal(other.status, 404);
  assert.equal(other.body.error, "Order not found");
});

test("list with ?restaurantId=<Cairo Grill> still returns only Nile Café orders", async () => {
  const kitchen = await loginAs("kitchen@nile.test");

  const res = await kitchen.get(`/api/v1/staff/orders?restaurantId=${ids.grill}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.orders.length, 2);
  assert.ok(res.body.orders.every((o) => o.restaurantId === ids.nile));
});

test("?status= filters within the own restaurant; bad status -> 400", async () => {
  const kitchen = await loginAs("kitchen@nile.test");

  const paid = await kitchen.get("/api/v1/staff/orders?status=paid");
  assert.equal(paid.status, 200);
  assert.deepEqual(paid.body.orders.map((o) => o._id), [ids.nileOrder]);

  const bad = await kitchen.get("/api/v1/staff/orders?status[$ne]=x");
  assert.equal(bad.status, 400);
});

test("?status=paid,preparing returns both, own restaurant only; one bad entry -> 400", async () => {
  const kitchen = await loginAs("kitchen@nile.test");

  const open = await kitchen.get("/api/v1/staff/orders?status=paid,preparing");
  assert.equal(open.status, 200);
  assert.deepEqual(open.body.orders.map((o) => o.status).sort(), ["paid", "preparing"]);
  assert.ok(open.body.orders.every((o) => o.restaurantId === ids.nile));

  for (const query of ["status=paid,nope", "status=paid,", "status=paid&status=preparing"]) {
    const bad = await kitchen.get(`/api/v1/staff/orders?${query}`);
    assert.equal(bad.status, 400, query);
  }
});

test("a deactivated account is locked out at once -> 401", async () => {
  const waiter = await loginAs("waiter@nile.test");
  await User.updateOne({ email: "waiter@nile.test" }, { active: false });

  const res = await waiter.get("/api/v1/staff/orders");
  assert.equal(res.status, 401);
});
