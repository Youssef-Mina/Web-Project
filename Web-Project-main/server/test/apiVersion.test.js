// npm test — the API lives under /api/v1. /api/health stays as an alias, old /api/... addresses
// answer 308 to /api/v1/... for one release, and Paymob's old callback address still works.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_PUBLIC_KEY = "egy_pk_test_fake";
process.env.PAYMOB_HMAC_SECRET = "TEST_HMAC_SECRET_0123456789ABCDEF";
process.env.PUBLIC_BASE_URL = "http://guest.example.test";

const app = require("../src/app");
const paymob = require("../src/services/paymob");
const { fakeTransaction } = require("../src/scripts/fakeCallback");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");

let mongo;
let restaurant;
let table;
let tea;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  restaurant = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  table = await Table.create({ restaurantId: restaurant._id, number: "7" });
  const drinks = await Category.create({ restaurantId: restaurant._id, name: "Drinks" });
  tea = await MenuItem.create({ restaurantId: restaurant._id, categoryId: drinks._id, name: "Tea", pricePiastres: 1500 });
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("v1 health and the unversioned /api/health alias both answer 200 (no redirect)", async () => {
  for (const url of ["/api/v1/health", "/api/health"]) {
    const res = await request(app).get(url);
    assert.equal(res.status, 200, url);
    assert.deepEqual(res.body, { status: "ok", database: "connected" }, url);
  }
});

test("v1 routes work: menu, order, login", async () => {
  const menu = await request(app).get(`/api/v1/public/tables/${table.qrToken}`);
  assert.equal(menu.status, 200);
  assert.equal(menu.body.table.number, "7");

  const order = await request(app).post("/api/v1/public/orders").send({
    qrToken: table.qrToken,
    clientRequestId: crypto.randomUUID(),
    items: [{ menuItemId: String(tea._id), qty: 2 }]
  });
  assert.equal(order.status, 201, JSON.stringify(order.body));

  const login = await request(app).post("/api/v1/auth/login").send({ email: "nobody@example.test", password: "wrong-password" });
  assert.equal(login.status, 401);
  assert.equal((await request(app).get("/api/v1/staff/orders")).status, 401);
  assert.equal((await request(app).get("/api/v1/manager/tables")).status, 401);
  assert.equal((await request(app).get("/api/v1/admin/restaurants")).status, 401);
});

test("old /api/... addresses answer 308 to the same address under /api/v1, query included", async () => {
  const cases = [
    ["get", `/api/public/tables/${table.qrToken}`, `/api/v1/public/tables/${table.qrToken}`],
    ["get", "/api/public/orders/abc?t=xyz", "/api/v1/public/orders/abc?t=xyz"],
    ["post", "/api/public/orders", "/api/v1/public/orders"],
    ["post", "/api/auth/login", "/api/v1/auth/login"],
    ["patch", "/api/staff/orders/abc/status", "/api/v1/staff/orders/abc/status"],
    ["get", "/api/manager/tables", "/api/v1/manager/tables"],
    ["get", "/api/admin/analytics/summary?month=2026-12", "/api/v1/admin/analytics/summary?month=2026-12"]
  ];
  for (const [method, from, to] of cases) {
    const res = await request(app)[method](from).send({});
    assert.equal(res.status, 308, `${method} ${from}`);
    assert.equal(res.headers.location, to, `${method} ${from}`);
  }
});

test("following the 308 gives the v1 answer (method and body kept)", async () => {
  const res = await fetchFollowing("POST", "/api/public/orders", {
    qrToken: table.qrToken,
    clientRequestId: crypto.randomUUID(),
    items: [{ menuItemId: String(tea._id), qty: 1 }]
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.totalPiastres, 1500);
});

test("unknown v1 paths are a JSON 404, not a redirect", async () => {
  for (const url of ["/api/v1/nope", "/api/v1/public/nope", "/api/v1"]) {
    const res = await request(app).get(url);
    assert.equal(res.status, 404, url);
    assert.ok(res.body.error, url);
  }
});

test("Paymob's old callback address is served as it is (not redirected) and marks the order paid", async () => {
  paymob.createPayment = async () => ({
    paymobOrderId: "880001",
    clientSecret: "egy_csk_test_880001",
    checkoutUrl: paymob.checkoutUrlFor("egy_csk_test_880001")
  });
  const created = await request(app).post("/api/v1/public/orders").send({
    qrToken: table.qrToken,
    clientRequestId: crypto.randomUUID(),
    items: [{ menuItemId: String(tea._id), qty: 3 }]
  });
  assert.equal(created.status, 201);
  const pay = await request(app).post(`/api/v1/public/orders/${created.body.orderId}/pay`)
    .send({ trackingToken: created.body.trackingToken });
  assert.equal(pay.status, 200, JSON.stringify(pay.body));

  const attempt = (await Order.findById(created.body.orderId)).paymentAttempts.at(-1);
  const body = fakeTransaction({ id: 990001, paymobOrderId: attempt.paymobOrderId, reference: attempt.reference, amountPiastres: 4500 });
  const res = await request(app).post("/api/payments/paymob/callback")
    .query({ hmac: paymob.sign(paymob.callbackHmacString(body.obj)) })
    .send(body);
  assert.equal(res.status, 200);
  assert.equal((await Order.findById(created.body.orderId)).status, "paid");

  // The guest's browser coming back to the old return address is served too
  const back = await request(app).get("/api/payments/paymob/return").query({ hmac: "bad" });
  assert.notEqual(back.status, 308);
});

test("new Paymob intentions point at the v1 addresses", () => {
  const body = paymob.intentionBody(
    { _id: "o1", tableNumber: "7", items: [{ name: "Tea", unitPricePiastres: 1500, qty: 1 }], totalPiastres: 1500 },
    "o1-1", 1, "https://api.example.test"
  );
  assert.equal(body.notification_url, "https://api.example.test/api/v1/payments/paymob/callback");
  assert.equal(body.redirection_url, "https://api.example.test/api/v1/payments/paymob/return");
});

// supertest doesn't follow redirects; run the app on a port and let fetch follow the 308.
async function fetchFollowing(method, path, body) {
  const server = app.listen(0);
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}
