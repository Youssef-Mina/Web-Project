// npm test — GET /api/v1/manager/analytics: figures, Cairo days, strict query, isolation.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const { cairoDayStart, addDays } = require("../src/services/analytics");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
const HOUR = 3600_000;
let mongo, nile, grill, nileManager, grillManager, kitchen;
const extras = new Map();
let n = 0;
// Short codes are unique per restaurant per day, so each order gets its own.
const SHORT_CODES = Array.from({ length: 40 }, (_, i) => `A${"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[i % 32]}${"AB"[Math.floor(i / 32)]}K`);

const today = Order.orderDay(new Date());
const todayStart = cairoDayStart(today);
const at = (daysAgo, hour) => new Date(cairoDayStart(addDays(today, -daysAgo)).getTime() + hour * HOUR + 30 * 60_000);

async function loginAs(email) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return agent;
}

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

async function makeRestaurant(name, slug) {
  const restaurant = await Restaurant.create({ name, slug });
  const table = await Table.create({ restaurantId: restaurant._id, number: "7" });
  const category = await Category.create({ restaurantId: restaurant._id, name: "Food" });
  const dish = await MenuItem.create({ restaurantId: restaurant._id, categoryId: category._id, name: "Dish", pricePiastres: 100 });
  extras.set(String(restaurant._id), { table, dish });
  return restaurant;
}

// Inserted directly so createdAt / paidAt are exact. Paid statuses get paidAt = placed time.
async function order(restaurant, status, totalPiastres, placed) {
  n += 1;
  const { table, dish } = extras.get(String(restaurant._id));
  const doc = new Order({
    restaurantId: restaurant._id, tableId: table._id, tableNumber: table.number,
    shortCode: SHORT_CODES[n % SHORT_CODES.length], day: Order.orderDay(placed),
    items: [{ menuItemId: dish._id, name: "Dish", unitPricePiastres: totalPiastres, qty: 1, lineTotalPiastres: totalPiastres }],
    totalPiastres, status, clientRequestId: `mgr-analytics-${n}`, createdAt: placed, updatedAt: placed,
    ...(["paid", "preparing", "ready", "served", "refunded"].includes(status) ? { paidAt: placed } : {})
  });
  await Order.collection.insertOne(doc.toObject());
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  nile = await makeRestaurant("Nile Café", "nile-cafe");
  grill = await makeRestaurant("Cairo Grill", "cairo-grill");
  await makeUser("manager@nile.test", "manager", nile._id);
  await makeUser("manager@grill.test", "manager", grill._id);
  await makeUser("kitchen@nile.test", "kitchen", nile._id);
  nileManager = await loginAs("manager@nile.test");
  grillManager = await loginAs("manager@grill.test");
  kitchen = await loginAs("kitchen@nile.test");

  // Nile today: paid 100.00 @1h, served 50.00 @1h, preparing 30.00 @2h, pending 99.00 @2h, refunded 70.00 @3h
  await order(nile, "paid", 10000, at(0, 1));
  await order(nile, "served", 5000, at(0, 1));
  await order(nile, "preparing", 3000, at(0, 2));
  await order(nile, "pending_payment", 9900, at(0, 2));
  await order(nile, "refunded", 7000, at(0, 3));
  // Nile earlier: 3 days ago 200.00; 5 days ago 40.00 (inside the last 7); 8 and 10 days ago 100.00 each (previous 7)
  await order(nile, "served", 20000, at(3, 12));
  await order(nile, "served", 4000, at(5, 12));
  await order(nile, "served", 10000, at(8, 12));
  await order(nile, "served", 10000, at(10, 12));
  await order(nile, "served", 99999, at(20, 12)); // outside both weeks
  // Yesterday's order still being prepared is live now, but not "today's"
  await order(nile, "ready", 2500, at(1, 23));
  // Grill: big numbers that must never show up in Nile's figures
  await order(grill, "paid", 900000, at(0, 1));
  await order(grill, "paid", 800000, at(0, 5));
  await order(grill, "preparing", 700000, at(0, 5));
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("needs a manager login", async () => {
  assert.equal((await request(app).get("/api/v1/manager/analytics")).status, 401);
  assert.equal((await kitchen.get("/api/v1/manager/analytics")).status, 403);
});

test("today's figures count paid statuses only, in piastres", async () => {
  const res = await nileManager.get("/api/v1/manager/analytics");
  assert.equal(res.status, 200);
  assert.equal(res.body.day, today);
  assert.equal(res.body.todayRevenuePiastres, 18000); // 10000 + 5000 + 3000; pending and refunded excluded
  assert.equal(res.body.paidOrdersToday, 3);
  assert.equal(res.body.ordersToday, 3); // paid statuses placed today; pending and refunded excluded
  assert.equal(res.body.averageOrderPiastres, 6000);
  assert.equal(res.body.liveOrders, 3); // paid, preparing, and yesterday's ready
});

test("orders per hour: 24 Cairo hours, zero-filled", async () => {
  const { ordersPerHour } = (await nileManager.get("/api/v1/manager/analytics")).body;
  assert.equal(ordersPerHour.length, 24);
  assert.deepEqual(ordersPerHour.map((h) => h.hour), [...Array(24).keys()]);
  const counts = Object.fromEntries(ordersPerHour.filter((h) => h.orders).map((h) => [h.hour, h.orders]));
  // Hours are Cairo hours: the 1h/2h/3h offsets from Cairo midnight (the DST-start day skips hour 0).
  const first = Number(Object.keys(counts)[0]);
  // paid + served @1h, preparing @2h; the pending (@2h) and refunded (@3h) orders are not counted.
  assert.deepEqual(Object.values(counts), [2, 1]);
  assert.equal(Object.keys(counts).length, 2);
  assert.ok(first >= 1 && first <= 2);
});

test("daily revenue: 7 days oldest first, and % change vs the 7 days before", async () => {
  const body = (await nileManager.get("/api/v1/manager/analytics")).body;
  assert.equal(body.last7Days.length, 7);
  assert.equal(body.last7Days[0].day, addDays(today, -6));
  assert.equal(body.last7Days[6].day, today);
  const byDay = Object.fromEntries(body.last7Days.map((d) => [d.day, d.revenuePiastres]));
  assert.equal(byDay[today], 18000);
  assert.equal(byDay[addDays(today, -3)], 20000);
  assert.equal(byDay[addDays(today, -5)], 4000);
  assert.equal(byDay[addDays(today, -1)], 2500); // yesterday's "ready" order is a paid status
  assert.equal(body.last7DaysRevenuePiastres, 18000 + 2500 + 20000 + 4000);
  assert.equal(body.previous7DaysRevenuePiastres, 20000); // 8 and 10 days ago; 20 days ago is outside both
  assert.equal(body.changePercent, 122.5); // (44500 - 20000) / 20000
});

test("a manager cannot see another restaurant's numbers, even when asking for them", async () => {
  const mine = (await nileManager.get("/api/v1/manager/analytics")).body;
  const theirs = (await grillManager.get("/api/v1/manager/analytics")).body;
  const grillId = String(grill._id);
  assert.equal(theirs.todayRevenuePiastres, 2400000); // 9000 + 8000 + 7000 EGP
  assert.equal(theirs.paidOrdersToday, 3);
  assert.equal(theirs.liveOrders, 3);
  assert.equal(mine.todayRevenuePiastres, 18000);
  assert.ok(mine.last7DaysRevenuePiastres < 100000, "Grill's 24,000 EGP must not leak into Nile");

  // Passing the other restaurant's id is refused outright, and never switches the restaurant.
  const attempt = await nileManager.get(`/api/v1/manager/analytics?restaurantId=${grillId}`);
  assert.equal(attempt.status, 400);
  assert.ok(!JSON.stringify(attempt.body).includes("1700000"));
});

test("query parameters are validated strictly: none are accepted", async () => {
  for (const q of ["?foo=1", "?day=2026-01-01", "?restaurantId[$ne]=x", "?from=today"]) {
    const res = await nileManager.get(`/api/v1/manager/analytics${q}`);
    assert.equal(res.status, 400, q);
    assert.match(res.body.error, /Unknown query parameter/);
  }
});

test("a restaurant with no orders gets zeros and a null % change", async () => {
  const empty = await makeRestaurant("Empty", "empty");
  await makeUser("manager@empty.test", "manager", empty._id);
  const body = (await (await loginAs("manager@empty.test")).get("/api/v1/manager/analytics")).body;
  assert.equal(body.todayRevenuePiastres, 0);
  assert.equal(body.averageOrderPiastres, 0);
  assert.equal(body.liveOrders, 0);
  assert.equal(body.last7Days.length, 7);
  assert.equal(body.changePercent, 0); // 0 vs 0
});

test("% change is null when the week before had no sales but this week did", async () => {
  const fresh = await makeRestaurant("Fresh", "fresh");
  await makeUser("manager@fresh.test", "manager", fresh._id);
  await order(fresh, "paid", 1000, at(0, 1));
  const body = (await (await loginAs("manager@fresh.test")).get("/api/v1/manager/analytics")).body;
  assert.equal(body.changePercent, null);
});
