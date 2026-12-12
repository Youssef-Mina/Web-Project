// npm test — POST /api/v1/public/orders/:id/pay with Paymob stubbed out (no network).
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_PUBLIC_KEY = "egy_pk_test_fake";

const app = require("../src/app");
const paymob = require("../src/services/paymob");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");

let mongo;
let restaurant;
let table;
let tea;
let calls;
let n = 0;

async function makeOrder(status = "pending_payment") {
  n += 1;
  return Order.create({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: tea._id, name: "Tea", unitPricePiastres: 1500, qty: 3, lineTotalPiastres: 4500 }],
    totalPiastres: 4500,
    status,
    clientRequestId: `pay-test-${n}`
  });
}

function pay(order, trackingToken = order.trackingToken) {
  return request(app).post(`/api/v1/public/orders/${order._id}/pay`).send({ trackingToken });
}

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

beforeEach(async () => {
  await MenuItem.updateOne({ _id: tea._id }, { isAvailable: true });
  calls = [];
  paymob.createPayment = async (order, reference) => {
    calls.push({ order, reference });
    return {
      paymobOrderId: `pm-${calls.length}`,
      clientSecret: `egy_csk_test_${calls.length}`,
      checkoutUrl: paymob.checkoutUrlFor(`egy_csk_test_${calls.length}`)
    };
  };
});

test("pending order + right token -> checkoutUrl, paymobOrderId saved", async () => {
  const order = await makeOrder();
  const res = await pay(order);
  assert.equal(res.status, 200);
  assert.match(res.body.checkoutUrl, /^https:\/\/eg\.checkout\.paymob\.com\/\?publicKey=.+&clientSecret=egy_csk_test_1$/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].order.totalPiastres, 4500);
  assert.equal(calls[0].reference, `${order._id}-1`);

  const saved = await Order.findById(order._id);
  assert.equal(saved.paymobOrderId, "pm-1");
  assert.deepEqual(saved.paymentAttempts.map((a) => [a.reference, a.paymobOrderId]), [[`${order._id}-1`, "pm-1"]]);
  assert.equal(saved.paymobClientSecret, undefined, "client secret is hidden by default");
  assert.equal(saved.status, "pending_payment", "starting a payment never marks it paid");
});

test("paying again reuses the first Paymob intention", async () => {
  const order = await makeOrder();
  const first = await pay(order);
  const second = await pay(order);
  assert.equal(second.status, 200);
  assert.equal(second.body.checkoutUrl, first.body.checkoutUrl);
  assert.equal(calls.length, 1);
});

test("wrong token or unknown id -> 404", async () => {
  const order = await makeOrder();
  const wrong = await pay(order, "x".repeat(32));
  assert.equal(wrong.status, 404);
  const unknown = await request(app)
    .post(`/api/v1/public/orders/${new mongoose.Types.ObjectId()}/pay`)
    .send({ trackingToken: order.trackingToken });
  assert.equal(unknown.status, 404);
  const badId = await request(app).post("/api/v1/public/orders/nope/pay").send({ trackingToken: order.trackingToken });
  assert.equal(badId.status, 404);
  assert.equal(calls.length, 0);
});

test("missing token -> 400", async () => {
  const order = await makeOrder();
  const res = await request(app).post(`/api/v1/public/orders/${order._id}/pay`).send({});
  assert.equal(res.status, 400);
  assert.ok(res.body.error);
});

test("order not pending_payment -> 409", async () => {
  const order = await makeOrder("paid");
  const res = await pay(order);
  assert.equal(res.status, 409);
  assert.equal(calls.length, 0);
});

test("item sold out since ordering -> 409 ITEMS_UNAVAILABLE", async () => {
  const order = await makeOrder();
  await MenuItem.updateOne({ _id: tea._id }, { isAvailable: false });
  const res = await pay(order);
  assert.equal(res.status, 409);
  assert.equal(res.body.code, "ITEMS_UNAVAILABLE");
  assert.equal(res.body.error, "Sorry, Tea is no longer available");
  assert.deepEqual(res.body.items, [{ id: String(tea._id), name: "Tea" }]);
  assert.equal(calls.length, 0);
});

test("Paymob failure -> 500 with a clean message", async () => {
  const order = await makeOrder();
  paymob.createPayment = async () => { throw new paymob.PaymobError("boom", "details"); };
  const res = await pay(order);
  assert.equal(res.status, 500);
  assert.equal(res.body.error, "Card payment is unavailable right now. Please try again.");
});

test("intention body: DB total in piastres, EGP, per-attempt reference, callback + return URLs", async () => {
  const order = await makeOrder();
  const reference = paymob.attemptReference(order._id, 2);
  const body = paymob.intentionBody(order, reference, 123, "https://api.example.test");
  assert.equal(body.amount, 4500);
  assert.equal(body.currency, "EGP");
  assert.deepEqual(body.payment_methods, [123]);
  assert.equal(body.special_reference, `${order._id}-2`);
  assert.equal(body.items.reduce((sum, i) => sum + i.amount * i.quantity, 0), body.amount);
  assert.equal(body.notification_url, "https://api.example.test/api/v1/payments/paymob/callback");
  assert.equal(body.redirection_url, "https://api.example.test/api/v1/payments/paymob/return");
});

test("payment_failed -> pay again starts attempt 2 and sets pending_payment", async () => {
  const order = await makeOrder();
  await pay(order);
  await Order.updateOne({ _id: order._id }, { status: "payment_failed" });

  const res = await pay(order);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].reference, `${order._id}-2`);
  const saved = await Order.findById(order._id);
  assert.equal(saved.status, "pending_payment");
  assert.equal(saved.paymobOrderId, "pm-2");
  assert.equal(saved.paymentAttempts.length, 2);
});

test("GET /orders/:id?t= -> tracking info; wrong or missing token -> 404", async () => {
  const order = await makeOrder();
  const ok = await request(app).get(`/api/v1/public/orders/${order._id}`).query({ t: order.trackingToken });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.shortCode, order.shortCode);
  assert.equal(ok.body.status, "pending_payment");
  assert.equal(ok.body.totalPiastres, 4500);
  assert.deepEqual(ok.body.table, { number: "7" });
  assert.deepEqual(ok.body.items, [{ name: "Tea", qty: 3, unitPricePiastres: 1500, lineTotalPiastres: 4500 }]);
  assert.equal(ok.body.trackingToken, undefined);

  const wrong = await request(app).get(`/api/v1/public/orders/${order._id}`).query({ t: "y".repeat(32) });
  assert.equal(wrong.status, 404);
  const missing = await request(app).get(`/api/v1/public/orders/${order._id}`);
  assert.equal(missing.status, 404);
});
