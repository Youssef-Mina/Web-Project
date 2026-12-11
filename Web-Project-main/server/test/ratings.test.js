// npm test — order ratings: guest POST proven by trackingToken, once per order, served only;
// manager overview (own restaurant only) and admin averages.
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
const Rating = require("../src/models/Rating");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo, nile, grill, manager, grillManager, admin, n = 0;
const tables = new Map();

const loginAs = async (email) => {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200);
  return agent;
};
async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}
async function makeOrder(restaurant, status = "served") {
  n += 1;
  return Order.create({
    restaurantId: restaurant._id, tableId: tables.get(String(restaurant._id))._id, tableNumber: "7",
    items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "Tea", unitPricePiastres: 1500, qty: 1, lineTotalPiastres: 1500 }],
    totalPiastres: 1500, status, paidAt: new Date(), clientRequestId: `rate-${n}`
  });
}
const rate = (order, body, token = order.trackingToken) =>
  request(app).post(`/api/v1/public/orders/${order._id}/rating`).send({ trackingToken: token, ...body });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Rating.init();
  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  for (const r of [nile, grill]) tables.set(String(r._id), await Table.create({ restaurantId: r._id, number: "7" }));
  await makeUser("manager@nile.test", "manager", nile._id);
  await makeUser("manager@grill.test", "manager", grill._id);
  await makeUser("admin@x.test", "platform_admin");
  manager = await loginAs("manager@nile.test");
  grillManager = await loginAs("manager@grill.test");
  admin = await loginAs("admin@x.test");
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("a guest rates a served order once: 201, then 409; the rating is stored for the order's restaurant", async () => {
  const order = await makeOrder(nile);
  const first = await rate(order, { stars: 4, comment: "  Lovely tea  " });
  assert.equal(first.status, 201);
  assert.deepEqual(first.body, { rating: { stars: 4 } });
  const stored = await Rating.findOne({ orderId: order._id });
  assert.equal(String(stored.restaurantId), String(nile._id));
  assert.equal(stored.comment, "Lovely tea");

  const second = await rate(order, { stars: 1 });
  assert.equal(second.status, 409);
  assert.equal((await Rating.countDocuments({ orderId: order._id })), 1);
  assert.equal((await Rating.findOne({ orderId: order._id })).stars, 4, "no editing");
});

test("two requests at once store one rating", async () => {
  const order = await makeOrder(nile);
  const results = await Promise.all([rate(order, { stars: 5 }), rate(order, { stars: 2 })]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await Rating.countDocuments({ orderId: order._id }), 1);
});

test("the guest's order reply shows the rating once given", async () => {
  const order = await makeOrder(nile);
  const get = () => request(app).get(`/api/v1/public/orders/${order._id}`).query({ t: order.trackingToken });
  assert.equal((await get()).body.rating, null);
  await rate(order, { stars: 3 });
  assert.deepEqual((await get()).body.rating, { stars: 3 });
});

test("proof: wrong, missing or another order's token is a 404 / 400, and nothing is stored", async () => {
  const order = await makeOrder(nile);
  const other = await makeOrder(grill);
  assert.equal((await rate(order, { stars: 5 }, "x".repeat(32))).status, 404);
  assert.equal((await rate(order, { stars: 5 }, other.trackingToken)).status, 404);
  assert.equal((await rate(order, { stars: 5 }, "short")).status, 400);
  assert.equal((await request(app).post(`/api/v1/public/orders/${order._id}/rating`).send({ stars: 5 })).status, 400);
  assert.equal((await request(app).post("/api/v1/public/orders/not-an-id/rating").send({ trackingToken: order.trackingToken, stars: 5 })).status, 404);
  assert.equal(await Rating.countDocuments({ orderId: { $in: [order._id, other._id] } }), 0);
});

test("only a served order can be rated", async () => {
  for (const status of ["pending_payment", "paid", "preparing", "ready", "refunded", "expired"]) {
    const order = await makeOrder(nile, status);
    assert.equal((await rate(order, { stars: 5 })).status, 409, status);
  }
});

test("strict validation: stars 1-5 whole numbers, comment text of at most 300 characters", async () => {
  const order = await makeOrder(nile);
  for (const stars of [0, 6, 2.5, "5", null, undefined, [5], { $gt: 0 }]) {
    assert.equal((await rate(order, { stars })).status, 400, JSON.stringify(stars));
  }
  const second = await makeOrder(nile); // the limiter counts per order
  assert.equal((await rate(second, { stars: 5, comment: "x".repeat(301) })).status, 400);
  assert.equal((await rate(second, { stars: 5, comment: { $ne: "" } })).status, 400);
  assert.equal((await rate(second, { stars: 5, comment: "bad\u0000char" })).status, 400);
  assert.equal(await Rating.countDocuments({ orderId: { $in: [order._id, second._id] } }), 0);
  assert.equal((await rate(second, { stars: 5, comment: "x".repeat(300) })).status, 201); // exactly 300 is fine
});

test("restaurantId in the body is ignored: the rating belongs to the order's restaurant", async () => {
  const order = await makeOrder(nile);
  await rate(order, { stars: 5, restaurantId: String(grill._id) });
  assert.equal(String((await Rating.findOne({ orderId: order._id })).restaurantId), String(nile._id));
});

test("a rating link older than 30 days stops working like the receipt link", async () => {
  const order = await makeOrder(nile);
  await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) } });
  assert.equal((await rate(order, { stars: 5 })).status, 404);
});

test("the guest rating endpoint is rate limited", async () => {
  const order = await makeOrder(nile, "paid");
  let last;
  for (let i = 0; i < 12; i++) last = await rate(order, { stars: 5 });
  assert.equal(last.status, 429);
  assert.ok(last.body.error);
});

test("manager overview: today's average and latest ratings with or without a comment, own restaurant only", async () => {
  await Rating.deleteMany({});
  const a = await makeOrder(nile), b = await makeOrder(nile), c = await makeOrder(nile), g = await makeOrder(grill);
  await rate(a, { stars: 5, comment: "Great" });
  await rate(b, { stars: 4 });
  await rate(c, { stars: 3, comment: "<script>alert(1)</script>" });
  await rate(g, { stars: 1, comment: "Grill secret" });

  const res = await manager.get("/api/v1/manager/analytics");
  assert.equal(res.status, 200);
  const { ratings } = res.body;
  assert.equal(ratings.averageToday, 4);
  assert.equal(ratings.countToday, 3);
  assert.deepEqual(ratings.latest.map((r) => [r.stars, r.comment]),
    [[3, "<script>alert(1)</script>"], [4, ""], [5, "Great"]], "newest first, star-only ratings included");
  assert.ok(!JSON.stringify(res.body).includes("Grill secret"));
  // the comment travels as a JSON string; the page prints it with Angular's escaping (never innerHTML)
  assert.match(res.headers["content-type"], /application\/json/);

  const other = await grillManager.get("/api/v1/manager/analytics");
  assert.equal(other.body.ratings.averageToday, 1);
  assert.deepEqual(other.body.ratings.latest.map((r) => r.comment), ["Grill secret"]);
});

test("manager overview lists at most 5 ratings, and only today's", async () => {
  await Rating.deleteMany({});
  const yesterday = new Date(Date.now() - 36 * 60 * 60 * 1000);
  await Rating.collection.insertOne({
    restaurantId: nile._id, orderId: new mongoose.Types.ObjectId(), stars: 2, comment: "Yesterday", createdAt: yesterday
  });
  for (let i = 1; i <= 6; i++) await rate(await makeOrder(nile), { stars: 5, comment: `Today ${i}` });
  const { ratings } = (await manager.get("/api/v1/manager/analytics")).body;
  assert.equal(ratings.countToday, 6);
  assert.deepEqual(ratings.latest.map((r) => r.comment), ["Today 6", "Today 5", "Today 4", "Today 3", "Today 2"]);
});

test("manager overview with no ratings today: average null", async () => {
  await Rating.deleteMany({});
  const res = await manager.get("/api/v1/manager/analytics");
  assert.deepEqual(res.body.ratings, { averageToday: null, countToday: 0, latest: [] });
});

test("admin analytics: average per restaurant; managers are refused", async () => {
  await Rating.deleteMany({});
  for (const [r, stars] of [[nile, 5], [nile, 4], [grill, 2]]) await rate(await makeOrder(r), { stars });
  const today = Order.orderDay();
  const res = await admin.get("/api/v1/admin/analytics/ratings").query({ from: today, to: today });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.restaurants.map((r) => [r.name, r.average, r.count]), [["Nile Café", 4.5, 2], ["Cairo Grill", 2, 1]]);
  assert.equal((await manager.get("/api/v1/admin/analytics/ratings").query({ from: today, to: today })).status, 403);
  assert.equal((await admin.get("/api/v1/admin/analytics/ratings")).status, 400);
});
