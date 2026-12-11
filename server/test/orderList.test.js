// npm test â€” GET /api/v1/admin/orders and GET /api/v1/manager/orders: pagination and filters.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const orderList = require("../src/services/orderList");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo, admin, manager, nile, grill;
const tables = new Map();
const dishes = new Map();
const ids = {};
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

// Inserted directly so createdAt and shortCode are exact.
async function order(restaurant, { status, totalPiastres, createdAt, shortCode, extra = {} }) {
  n += 1;
  const table = tables.get(String(restaurant._id));
  const dish = dishes.get(String(restaurant._id));
  const placed = new Date(createdAt);
  const doc = new Order({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    shortCode,
    day: Order.orderDay(placed),
    items: [{ menuItemId: dish._id, name: "Dish", unitPricePiastres: totalPiastres, qty: 1, lineTotalPiastres: totalPiastres }],
    totalPiastres,
    status,
    clientRequestId: `order-list-test-${n}`,
    createdAt: placed,
    updatedAt: placed,
    ...extra
  });
  await doc.validate();
  await Order.collection.insertOne(doc.toObject());
  return doc._id;
}

const adminGet = (query = "") => admin.get(`/api/v1/admin/orders${query}`);
const managerGet = (query = "") => manager.get(`/api/v1/manager/orders${query}`);
const codes = (res) => res.body.items.map((o) => o.shortCode);
const idSet = (res) => new Set(res.body.items.map((o) => o._id));

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  nile = await makeRestaurant("Nile CafÃ©", "nile-cafe");
  grill = await makeRestaurant("Cairo Grill", "cairo-grill");
  await makeUser("admin@platform.test", "platform_admin", null);
  await makeUser("manager@nile.test", "manager", nile._id);
  admin = await loginAs("admin@platform.test");
  manager = await loginAs("manager@nile.test");

  // 20 filler Nile orders, 1..20 February, 10 EGP each
  for (let d = 1; d <= 20; d++) {
    await order(nile, {
      status: "served", totalPiastres: 1000, shortCode: "FFFF",
      createdAt: `2026-02-${String(d).padStart(2, "0")}T10:00:00Z`
    });
  }
  // 5 named Nile orders in March
  ids.N1 = await order(nile, { status: "served", totalPiastres: 5000, shortCode: "AAAA", createdAt: "2026-03-01T10:00:00Z" });
  ids.N2 = await order(nile, {
    status: "paid", totalPiastres: 12000, shortCode: "ABCD", createdAt: "2026-03-02T10:00:00Z",
    extra: { paymobOrderId: "pm-123", paymobClientSecret: "csk_secret", paidAt: new Date("2026-03-02T10:05:00Z"),
      paymentAttempts: [{ reference: "x-1", paymobOrderId: "pm-123" }] }
  });
  ids.N3 = await order(nile, { status: "pending_payment", totalPiastres: 3000, shortCode: "BBBB", createdAt: "2026-03-03T10:00:00Z" });
  ids.N4 = await order(nile, { status: "preparing", totalPiastres: 25000, shortCode: "ABZZ", createdAt: "2026-03-04T10:00:00Z" });
  ids.N5 = await order(nile, { status: "refunded", totalPiastres: 8000, shortCode: "CCCC", createdAt: "2026-03-05T10:00:00Z" });
  // 2 Grill orders; G1 has the same code as N2
  ids.G1 = await order(grill, { status: "paid", totalPiastres: 12000, shortCode: "ABCD", createdAt: "2026-03-02T11:00:00Z" });
  ids.G2 = await order(grill, { status: "served", totalPiastres: 50000, shortCode: "GGGG", createdAt: "2026-03-06T10:00:00Z" });
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

// ---- access --------------------------------------------------------------------

test("each list needs its own role", async () => {
  assert.equal((await request(app).get("/api/v1/admin/orders")).status, 401);
  assert.equal((await request(app).get("/api/v1/manager/orders")).status, 401);
  assert.equal((await manager.get("/api/v1/admin/orders")).status, 403);
  assert.equal((await admin.get("/api/v1/manager/orders")).status, 403);
});

// ---- pagination ----------------------------------------------------------------

test("defaults: page 1, limit 20, newest first, across all restaurants for the admin", async () => {
  const res = await adminGet();
  assert.equal(res.status, 200);
  assert.deepEqual(
    { page: res.body.page, limit: res.body.limit, total: res.body.total, pages: res.body.pages },
    { page: 1, limit: 20, total: 27, pages: 2 }
  );
  assert.equal(res.body.items.length, 20);
  assert.deepEqual(codes(res).slice(0, 4), ["GGGG", "CCCC", "ABZZ", "BBBB"]);
});

test("pagination math: pages, last partial page, past the end, no overlap", async () => {
  const pages = [];
  for (let page = 1; page <= 3; page++) {
    const res = await managerGet(`?limit=10&page=${page}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 25);
    assert.equal(res.body.pages, 3);
    assert.equal(res.body.page, page);
    assert.equal(res.body.limit, 10);
    pages.push(res);
  }
  assert.deepEqual(pages.map((r) => r.body.items.length), [10, 10, 5]);
  const all = new Set(pages.flatMap((r) => [...idSet(r)]));
  assert.equal(all.size, 25, "every order exactly once");

  const past = await managerGet("?limit=10&page=4");
  assert.equal(past.status, 200);
  assert.deepEqual(past.body.items, []);
  assert.equal(past.body.total, 25);
  assert.equal(past.body.pages, 3);

  const none = await managerGet("?q=ZZZZ");
  assert.deepEqual({ total: none.body.total, pages: none.body.pages, items: none.body.items }, { total: 0, pages: 0, items: [] });
});

test("limit is capped at 50", async () => {
  const res = await adminGet("?limit=500");
  assert.equal(res.status, 200);
  assert.equal(res.body.limit, 50);
  assert.equal(res.body.items.length, 27);
  assert.equal(res.body.pages, 1);
});

test("unit: page math helper", () => {
  assert.equal(orderList.pageCount(0, 20), 0);
  assert.equal(orderList.pageCount(1, 20), 1);
  assert.equal(orderList.pageCount(20, 20), 1);
  assert.equal(orderList.pageCount(21, 20), 2);
  assert.equal(orderList.pageCount(25, 10), 3);
});

// ---- sort ----------------------------------------------------------------------

test("sort: oldest and total", async () => {
  const oldest = await managerGet("?sort=oldest&limit=1");
  assert.equal(new Date(oldest.body.items[0].createdAt).toISOString(), "2026-02-01T10:00:00.000Z");

  const total = await managerGet("?sort=total&limit=3");
  assert.deepEqual(codes(total), ["ABZZ", "ABCD", "CCCC"]);

  const adminTotal = await adminGet("?sort=total&limit=1");
  assert.deepEqual(codes(adminTotal), ["GGGG"]);
});

// ---- each filter alone -------------------------------------------------------------

test("status: one or a comma list", async () => {
  assert.deepEqual(codes(await managerGet("?status=paid")), ["ABCD"]);
  assert.deepEqual(codes(await managerGet("?status=paid,preparing")), ["ABZZ", "ABCD"]);
  assert.equal((await adminGet("?status=paid")).body.total, 2);
});

test("from / to are Cairo days, both included, each usable alone", async () => {
  assert.deepEqual(codes(await managerGet("?from=2026-03-02&to=2026-03-04")), ["ABZZ", "BBBB", "ABCD"]);
  assert.deepEqual(codes(await managerGet("?from=2026-03-04")), ["CCCC", "ABZZ"]);
  assert.equal((await managerGet("?to=2026-02-28")).body.total, 20);
  // 23:30 UTC on Mar 3 is 01:30 Mar 4 in Cairo
  const late = await order(nile, { status: "served", totalPiastres: 1000, shortCode: "LATE", createdAt: "2026-03-03T23:30:00Z" });
  try {
    assert.ok(idSet(await managerGet("?from=2026-03-04&to=2026-03-04")).has(String(late)));
    assert.ok(!idSet(await managerGet("?from=2026-03-03&to=2026-03-03")).has(String(late)));
  } finally {
    await Order.deleteOne({ _id: late });
  }
});

test("minTotal / maxTotal are EGP, inclusive, up to 2 decimals", async () => {
  assert.deepEqual(codes(await managerGet("?minTotal=100")), ["ABZZ", "ABCD"]);
  assert.deepEqual(codes(await managerGet("?minTotal=120.00")), ["ABZZ", "ABCD"]);
  assert.deepEqual(codes(await managerGet("?minTotal=120.01")), ["ABZZ"]);
  assert.equal((await managerGet("?maxTotal=50")).body.total, 22); // 20 fillers + BBBB + AAAA
  assert.deepEqual(codes(await managerGet("?minTotal=50&maxTotal=80")), ["CCCC", "AAAA"]);
});

test("q: short code, any case, from the start", async () => {
  assert.deepEqual(codes(await managerGet("?q=abcd")), ["ABCD"]);
  assert.deepEqual(codes(await managerGet("?q=AB")), ["ABZZ", "ABCD"]);
  assert.equal((await adminGet("?q=ABCD")).body.total, 2);
});

test("restaurantId (admin): one restaurant; an unknown id is an empty list", async () => {
  const res = await adminGet(`?restaurantId=${grill._id}`);
  assert.deepEqual(codes(res), ["GGGG", "ABCD"]);
  assert.ok(res.body.items.every((o) => o.restaurantId === String(grill._id)));

  const unknown = await adminGet(`?restaurantId=${new mongoose.Types.ObjectId()}`);
  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.total, 0);
});

// ---- combined ------------------------------------------------------------------

test("filters combine", async () => {
  const res = await managerGet("?status=paid,preparing,served&from=2026-03-01&to=2026-03-04&minTotal=50&sort=total");
  assert.deepEqual(codes(res), ["ABZZ", "ABCD", "AAAA"]);
  assert.equal(res.body.total, 3);

  const admin2 = await adminGet(`?restaurantId=${nile._id}&q=AB&status=paid&maxTotal=120`);
  assert.deepEqual(codes(admin2), ["ABCD"]);
  assert.equal(admin2.body.items[0]._id, String(ids.N2));

  const paged = await managerGet("?status=served&limit=5&page=2&sort=oldest");
  assert.equal(paged.body.total, 21);
  assert.equal(paged.body.pages, 5);
  assert.equal(new Date(paged.body.items[0].createdAt).toISOString(), "2026-02-06T10:00:00.000Z");
});

// ---- isolation -----------------------------------------------------------------

test("a manager only ever sees their own restaurant, even when asking for another", async () => {
  const res = await managerGet(`?restaurantId=${grill._id}&limit=50`);
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 25);
  assert.ok(res.body.items.every((o) => o.restaurantId === String(nile._id)));

  assert.equal((await managerGet("?q=GGGG")).body.total, 0);
  const shared = await managerGet("?q=ABCD");
  assert.deepEqual([...idSet(shared)], [String(ids.N2)]);
});

// ---- no secrets ----------------------------------------------------------------

test("items carry no tracking token or payment secrets", async () => {
  for (const res of [await adminGet("?limit=50"), await managerGet("?limit=50")]) {
    for (const item of res.body.items) {
      for (const hidden of ["trackingToken", "clientRequestId", "paymobClientSecret", "paymobOrderId", "paymentAttempts", "__v"]) {
        assert.ok(!(hidden in item), `${hidden} leaked`);
      }
    }
  }
  const n2 = (await managerGet("?q=ABCD")).body.items[0];
  assert.equal(n2.totalPiastres, 12000);
  assert.equal(n2.status, "paid");
  assert.equal(n2.tableNumber, "7");
});

// ---- bad input -----------------------------------------------------------------

const BAD_QUERIES = [
  ["?page=0", "page must be a whole number from 1 to 10000"],
  ["?page=-1", "page must be a whole number from 1 to 10000"],
  ["?page=1.5", "page must be a whole number from 1 to 10000"],
  ["?page=abc", "page must be a whole number from 1 to 10000"],
  ["?page=10001", "page must be a whole number from 1 to 10000"],
  ["?page[$gt]=1", "page must be a whole number from 1 to 10000"],
  ["?page=1&page=2", "page must be a whole number from 1 to 10000"],
  ["?limit=0", "limit must be a whole number, 1 or more"],
  ["?limit=ten", "limit must be a whole number, 1 or more"],
  ["?status=bogus", "status must be a comma list of: " + Order.STATUSES.join(", ")],
  ["?status=", "status must be a comma list of: " + Order.STATUSES.join(", ")],
  ["?status=paid,", "status must be a comma list of: " + Order.STATUSES.join(", ")],
  ["?status[$ne]=paid", "status must be a comma list of: " + Order.STATUSES.join(", ")],
  ["?from=2026-02-30", "from must be a date like YYYY-MM-DD"],
  ["?to=yesterday", "to must be a date like YYYY-MM-DD"],
  ["?from[$gt]=2026-01-01", "from must be a date like YYYY-MM-DD"],
  ["?from=2026-03-05&to=2026-03-01", "from must be on or before to"],
  ["?minTotal=-1", "minTotal must be an amount in EGP like 70 or 70.50"],
  ["?minTotal=1.234", "minTotal must be an amount in EGP like 70 or 70.50"],
  ["?minTotal=1e3", "minTotal must be an amount in EGP like 70 or 70.50"],
  ["?maxTotal=abc", "maxTotal must be an amount in EGP like 70 or 70.50"],
  ["?minTotal[$gt]=0", "minTotal must be an amount in EGP like 70 or 70.50"],
  ["?minTotal=100&maxTotal=50", "minTotal must be at most maxTotal"],
  ["?q=", "q must be 1-4 characters of a short code"],
  ["?q=ABCDE", "q must be 1-4 characters of a short code"],
  ["?q=O0", "q must be 1-4 characters of a short code"],
  ["?q=.*", "q must be 1-4 characters of a short code"],
  ["?q[$regex]=.*", "q must be 1-4 characters of a short code"],
  ["?sort=price", "sort must be one of: newest, oldest, total"],
  ["?foo=bar", "Unknown query parameter: foo"],
  ["?$where=1", "Unknown query parameter: $where"]
];

test("bad input is a 400 with a clear error, for both lists", async () => {
  for (const get of [adminGet, managerGet]) {
    for (const [query, error] of BAD_QUERIES) {
      const res = await get(query);
      assert.equal(res.status, 400, query);
      assert.equal(res.body.error, error, query);
    }
  }
});

test("admin restaurantId must be a valid id", async () => {
  for (const query of ["?restaurantId=xyz", "?restaurantId[$ne]=x", `?restaurantId=${nile._id}&restaurantId=${grill._id}`]) {
    const res = await adminGet(query);
    assert.equal(res.status, 400, query);
    assert.equal(res.body.error, "restaurantId must be a restaurant id");
  }
});

// ---- indexes -------------------------------------------------------------------

test("list queries are served by an index, without an in-memory sort", async () => {
  await Order.syncIndexes();
  const keys = (await Order.collection.indexes()).map((i) => JSON.stringify(i.key));
  for (const key of [
    { restaurantId: 1, createdAt: -1, _id: -1 },
    { restaurantId: 1, totalPiastres: -1, createdAt: -1, _id: -1 },
    { createdAt: -1, _id: -1 }
  ]) {
    assert.ok(keys.includes(JSON.stringify(key)), JSON.stringify(key));
  }

  const plans = [
    orderList.buildQuery(orderList.parseQuery({}, { restaurantId: nile._id })),
    orderList.buildQuery(orderList.parseQuery({ sort: "oldest", from: "2026-03-01" }, { restaurantId: nile._id })),
    orderList.buildQuery(orderList.parseQuery({ sort: "total" }, { restaurantId: nile._id })),
    orderList.buildQuery(orderList.parseQuery({}, { admin: true }))
  ];
  for (const { filter, sort } of plans) {
    const explain = await Order.find(filter).sort(sort).limit(20).explain();
    const winning = JSON.stringify((explain.queryPlanner || explain[0].queryPlanner).winningPlan);
    assert.ok(winning.includes("IXSCAN"), `index used for ${JSON.stringify(sort)}`);
    assert.ok(!winning.includes('"stage":"SORT"'), `no in-memory sort for ${JSON.stringify(sort)}`);
  }
});
