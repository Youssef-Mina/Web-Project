// npm test — /api/v1/admin/analytics: summary, daily sales, sales by restaurant, orders by status.
// Months and days are Cairo's (UTC+2 in winter, UTC+3 in summer), so the boundary orders
// below sit a few minutes either side of Cairo midnight.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const analytics = require("../src/services/analytics");
const Restaurant = require("../src/models/Restaurant");
const Subscription = require("../src/models/Subscription");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo, admin, manager;
let nile, grill;
const tables = new Map();
const dishes = new Map();
let n = 0;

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
  tables.set(String(restaurant._id), await Table.create({ restaurantId: restaurant._id, number: "7" }));
  const category = await Category.create({ restaurantId: restaurant._id, name: "Food" });
  dishes.set(String(restaurant._id), await MenuItem.create({
    restaurantId: restaurant._id, categoryId: category._id, name: "Dish", pricePiastres: 100
  }));
  return restaurant;
}

// An order with exact times. Inserted directly: create() would set createdAt to now.
async function order(restaurant, status, totalPiastres, { paidAt, createdAt } = {}) {
  n += 1;
  const placed = createdAt ? new Date(createdAt) : new Date(new Date(paidAt).getTime() - 5 * 60 * 1000);
  const table = tables.get(String(restaurant._id));
  const dish = dishes.get(String(restaurant._id));
  const doc = new Order({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: dish._id, name: "Dish", unitPricePiastres: totalPiastres, qty: 1, lineTotalPiastres: totalPiastres }],
    totalPiastres,
    status,
    clientRequestId: `analytics-test-${n}`,
    ...(paidAt ? { paidAt: new Date(paidAt) } : {}),
    createdAt: placed,
    updatedAt: placed
  });
  await doc.validate();
  await Order.collection.insertOne(doc.toObject());
}

async function subscription(restaurant, status, pricePiastresPerMonth, createdAt) {
  const sub = await Subscription.create({
    restaurantId: restaurant._id, status, pricePiastresPerMonth, currentPeriodEnd: new Date("2027-12-31")
  });
  await Subscription.collection.updateOne({ _id: sub._id }, { $set: { createdAt: new Date(createdAt) } });
}

const get = (path) => admin.get(`/api/v1/admin/analytics${path}`);

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  nile = await makeRestaurant("Nile Café", "nile-cafe");
  grill = await makeRestaurant("Cairo Grill", "cairo-grill");
  const oldBar = await makeRestaurant("Old Bar", "old-bar");

  await makeUser("admin@platform.test", "platform_admin", null);
  await makeUser("manager@nile.test", "manager", nile._id);
  admin = await loginAs("admin@platform.test");
  manager = await loginAs("manager@nile.test");

  // Subscriptions: only "active" ones are income
  await subscription(nile, "active", 5000, "2026-02-10T10:00:00Z");
  await subscription(grill, "active", 3000, "2026-03-15T10:00:00Z");
  await subscription(oldBar, "trial", 9900, "2026-01-05T10:00:00Z");

  // Winter (UTC+2) around the end of February and of March 2026
  await order(nile, "served", 10000, { paidAt: "2026-02-28T21:30:00Z" }); // Feb 28 23:30 Cairo
  await order(nile, "paid", 20000, { paidAt: "2026-02-28T22:30:00Z" }); // Mar 1 00:30 Cairo
  await order(grill, "served", 30000, { paidAt: "2026-03-15T10:00:00Z" });
  await order(grill, "preparing", 5000, { paidAt: "2026-03-31T21:59:00Z" }); // Mar 31 23:59 Cairo
  await order(nile, "ready", 7000, { paidAt: "2026-03-31T22:00:00Z" }); // Apr 1 00:00 Cairo
  // Not sales
  await order(nile, "refunded", 99900, { paidAt: "2026-03-10T10:05:00Z", createdAt: "2026-03-10T10:00:00Z" });
  await order(nile, "pending_payment", 88800, { createdAt: "2026-03-10T10:00:00Z" });
  await order(nile, "payment_failed", 77700, { createdAt: "2026-03-10T10:00:00Z" });

  // Summer time starts on Friday 2026-04-24: 00:00 becomes 01:00 (UTC+3)
  await order(nile, "served", 1100, { paidAt: "2026-04-23T21:30:00Z" }); // Apr 23 23:30 Cairo
  await order(nile, "served", 2200, { paidAt: "2026-04-23T22:30:00Z" }); // Apr 24 01:30 Cairo

  // Summer (UTC+3) around the end of July
  await order(nile, "served", 4000, { paidAt: "2026-07-31T20:30:00Z" }); // Jul 31 23:30 Cairo
  await order(grill, "served", 6000, { paidAt: "2026-07-31T21:30:00Z" }); // Aug 1 00:30 Cairo
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

// ---- access --------------------------------------------------------------------

test("analytics needs a platform_admin login", async () => {
  for (const path of ["/summary?month=2026-03", "/daily-sales?from=2026-03-01&to=2026-03-31",
    "/sales-by-restaurant?from=2026-03-01&to=2026-03-31", "/orders-by-status?from=2026-03-01&to=2026-03-31"]) {
    assert.equal((await request(app).get(`/api/v1/admin/analytics${path}`)).status, 401, path);
    assert.equal((await manager.get(`/api/v1/admin/analytics${path}`)).status, 403, path);
  }
});

// ---- Cairo calendar ------------------------------------------------------------

test("Cairo days start at Cairo midnight, summer time included", () => {
  assert.equal(analytics.cairoDayStart("2026-03-01").toISOString(), "2026-02-28T22:00:00.000Z");
  assert.equal(analytics.cairoDayStart("2026-08-01").toISOString(), "2026-07-31T21:00:00.000Z");
  // No 00:00 on the day summer time starts: the day starts at 01:00 (UTC+3)
  assert.equal(analytics.cairoDayStart("2026-04-24").toISOString(), "2026-04-23T22:00:00.000Z");
  assert.equal(analytics.previousMonth("2026-01"), "2025-12");
});

// ---- summary -------------------------------------------------------------------

test("summary: the month, the month before, and the % change", async () => {
  const res = await get("/summary?month=2026-03");
  assert.equal(res.status, 200);
  assert.equal(res.body.timeZone, "Africa/Cairo");
  assert.deepEqual(res.body.month, {
    month: "2026-03",
    salesPiastres: 55000, // 20000 (Mar 1 00:30 Cairo) + 30000 + 5000 (Mar 31 23:59 Cairo)
    paidOrders: 3,
    averageOrderPiastres: 18333, // whole piastres
    activeRestaurants: 2,
    subscriptionIncomePiastres: 8000
  });
  assert.deepEqual(res.body.previousMonth, {
    month: "2026-02",
    salesPiastres: 10000,
    paidOrders: 1,
    averageOrderPiastres: 10000,
    activeRestaurants: 1,
    subscriptionIncomePiastres: 5000 // grill's subscription only started in March
  });
  assert.deepEqual(res.body.changePercent, {
    salesPiastres: 450,
    paidOrders: 200,
    averageOrderPiastres: 83.3,
    activeRestaurants: 100,
    subscriptionIncomePiastres: 60
  });
});

test("summary: refunded, unpaid and declined orders are not sales", async () => {
  const res = await get("/summary?month=2026-03");
  assert.ok(res.body.month.salesPiastres < 77700, "no excluded order is counted");
});

test("summary: summer-time month boundary (UTC+3)", async () => {
  const res = await get("/summary?month=2026-08");
  assert.equal(res.status, 200);
  assert.equal(res.body.month.salesPiastres, 6000); // Aug 1 00:30 Cairo
  assert.equal(res.body.previousMonth.month, "2026-07");
  assert.equal(res.body.previousMonth.salesPiastres, 4000); // Jul 31 23:30 Cairo
  assert.equal(res.body.changePercent.salesPiastres, 50);
  assert.equal(res.body.changePercent.subscriptionIncomePiastres, 0);
});

test("summary: an empty month is all zeros, and January compares with December", async () => {
  const res = await get("/summary?month=2027-01");
  assert.equal(res.status, 200);
  assert.equal(res.body.previousMonth.month, "2026-12");
  for (const figures of [res.body.month, res.body.previousMonth]) {
    assert.equal(figures.salesPiastres, 0);
    assert.equal(figures.paidOrders, 0);
    assert.equal(figures.averageOrderPiastres, 0);
    assert.equal(figures.activeRestaurants, 0);
  }
  assert.equal(res.body.changePercent.salesPiastres, 0);
});

test("summary: no % change when the month before had nothing", async () => {
  const res = await get("/summary?month=2026-02");
  assert.equal(res.body.previousMonth.salesPiastres, 0);
  assert.equal(res.body.changePercent.salesPiastres, null);
  assert.equal(res.body.changePercent.subscriptionIncomePiastres, null);
});

test("summary: month defaults to this Cairo month; a bad month is a 400", async () => {
  const res = await get("/summary");
  assert.equal(res.status, 200);
  assert.match(res.body.month.month, /^\d{4}-\d{2}$/);

  for (const bad of ["2026-13", "2026-00", "2026-3", "march", "2026-03-01"]) {
    const r = await get(`/summary?month=${bad}`);
    assert.equal(r.status, 400, bad);
    assert.equal(r.body.error, "month must look like YYYY-MM");
  }
  assert.equal((await get("/summary?month=2026-03&month=2026-04")).status, 400);
});

// ---- daily sales ---------------------------------------------------------------

test("daily-sales: one row per Cairo day, missing days are 0", async () => {
  const res = await get("/daily-sales?from=2026-02-27&to=2026-03-02");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.days, [
    { day: "2026-02-27", salesPiastres: 0, paidOrders: 0 },
    { day: "2026-02-28", salesPiastres: 10000, paidOrders: 1 },
    { day: "2026-03-01", salesPiastres: 20000, paidOrders: 1 },
    { day: "2026-03-02", salesPiastres: 0, paidOrders: 0 }
  ]);
});

test("daily-sales: the day summer time starts, and a summer midnight", async () => {
  const spring = await get("/daily-sales?from=2026-04-23&to=2026-04-24");
  assert.deepEqual(spring.body.days.map((d) => d.salesPiastres), [1100, 2200]);

  const summer = await get("/daily-sales?from=2026-07-31&to=2026-08-01");
  assert.deepEqual(summer.body.days.map((d) => d.salesPiastres), [4000, 6000]);
});

test("daily-sales: a single day, and an empty range", async () => {
  const one = await get("/daily-sales?from=2026-03-31&to=2026-03-31");
  assert.deepEqual(one.body.days, [{ day: "2026-03-31", salesPiastres: 5000, paidOrders: 1 }]);

  const empty = await get("/daily-sales?from=2025-01-01&to=2025-01-31");
  assert.equal(empty.body.days.length, 31);
  assert.ok(empty.body.days.every((d) => d.salesPiastres === 0 && d.paidOrders === 0));
});

test("date ranges are checked: real dates, in order, at most 366 days", async () => {
  const cases = [
    ["", "from must be a date like YYYY-MM-DD"],
    ["?from=2026-03-01", "to must be a date like YYYY-MM-DD"],
    ["?from=2026-02-30&to=2026-03-01", "from must be a date like YYYY-MM-DD"],
    ["?from=2026-02-29&to=2026-03-01", "from must be a date like YYYY-MM-DD"], // 2026 is not a leap year
    ["?from=2026-3-1&to=2026-03-02", "from must be a date like YYYY-MM-DD"],
    ["?from=2026-03-02&to=2026-03-01", "from must be on or before to"],
    ["?from=2026-01-01&to=2027-01-02", "The range can be at most 366 days"]
  ];
  for (const path of ["/daily-sales", "/sales-by-restaurant", "/orders-by-status"]) {
    for (const [query, error] of cases) {
      const res = await get(`${path}${query}`);
      assert.equal(res.status, 400, `${path}${query}`);
      assert.equal(res.body.error, error, `${path}${query}`);
    }
  }

  const longest = await get("/daily-sales?from=2026-01-01&to=2027-01-01");
  assert.equal(longest.status, 200);
  assert.equal(longest.body.days.length, 366);
});

// ---- sales by restaurant -------------------------------------------------------

test("sales-by-restaurant: biggest first, with names", async () => {
  const res = await get("/sales-by-restaurant?from=2026-03-01&to=2026-03-31");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.restaurants, [
    { restaurantId: String(grill._id), name: "Cairo Grill", slug: "cairo-grill",
      salesPiastres: 35000, paidOrders: 2, averageOrderPiastres: 17500 },
    { restaurantId: String(nile._id), name: "Nile Café", slug: "nile-cafe",
      salesPiastres: 20000, paidOrders: 1, averageOrderPiastres: 20000 }
  ]);
});

test("sales-by-restaurant: empty range is an empty list", async () => {
  const res = await get("/sales-by-restaurant?from=2025-01-01&to=2025-01-31");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.restaurants, []);
});

// ---- orders by status ----------------------------------------------------------

test("orders-by-status: orders placed in the range, every status listed", async () => {
  const res = await get("/orders-by-status?from=2026-03-10&to=2026-03-10");
  assert.equal(res.status, 200);
  assert.equal(res.body.totalOrders, 3);
  assert.deepEqual(res.body.statuses, [
    { status: "pending_payment", orders: 1 },
    { status: "payment_failed", orders: 1 },
    { status: "paid", orders: 0 },
    { status: "preparing", orders: 0 },
    { status: "ready", orders: 0 },
    { status: "served", orders: 0 },
    { status: "refunded", orders: 1 },
    { status: "expired", orders: 0 }
  ]);
});

test("orders-by-status: placed 00:25 Cairo on Mar 1 counts for Mar 1, not Feb 28", async () => {
  const mar1 = await get("/orders-by-status?from=2026-03-01&to=2026-03-01");
  assert.equal(mar1.body.totalOrders, 1);
  assert.equal(mar1.body.statuses.find((s) => s.status === "paid").orders, 1);

  const feb28 = await get("/orders-by-status?from=2026-02-28&to=2026-02-28");
  assert.equal(feb28.body.totalOrders, 1);
  assert.equal(feb28.body.statuses.find((s) => s.status === "served").orders, 1);

  const empty = await get("/orders-by-status?from=2025-01-01&to=2025-01-31");
  assert.equal(empty.body.totalOrders, 0);
  assert.equal(empty.body.statuses.length, Order.STATUSES.length);
});

test("the analytics indexes exist", async () => {
  await Order.syncIndexes();
  const keys = (await Order.collection.indexes()).map((i) => JSON.stringify(i.key));
  assert.ok(keys.includes(JSON.stringify({ status: 1, paidAt: 1 })));
  assert.ok(keys.includes(JSON.stringify({ createdAt: 1 })));
});
