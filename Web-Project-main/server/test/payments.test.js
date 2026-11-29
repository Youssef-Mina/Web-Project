// npm test — Paymob callback + return redirect, with fake callbacks signed by a test HMAC secret.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_PUBLIC_KEY = "egy_pk_test_fake";
process.env.PAYMOB_HMAC_SECRET = "TEST_HMAC_SECRET_0123456789ABCDEF";
process.env.PUBLIC_BASE_URL = "http://guest.example.test";

const app = require("../src/app");
const paymob = require("../src/services/paymob");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");
const Payment = require("../src/models/Payment");

let mongo;
let restaurant;
let table;
let tea;
let n = 0;
let nextPaymobOrderId = 700000;
let nextTransactionId = 500000;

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

beforeEach(() => {
  // Each intention gets a new numeric Paymob order id, like the real API.
  paymob.createPayment = async () => {
    nextPaymobOrderId += 1;
    return {
      paymobOrderId: String(nextPaymobOrderId),
      clientSecret: `egy_csk_test_${nextPaymobOrderId}`,
      checkoutUrl: paymob.checkoutUrlFor(`egy_csk_test_${nextPaymobOrderId}`)
    };
  };
});

async function makeOrder() {
  n += 1;
  return Order.create({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: tea._id, name: "Tea", unitPricePiastres: 1500, qty: 3, lineTotalPiastres: 4500 }],
    totalPiastres: 4500,
    clientRequestId: `cb-test-${n}`,
    statusHistory: [{ status: "pending_payment" }]
  });
}

// Starts a payment attempt through the real route; returns that attempt.
async function startAttempt(order) {
  const res = await request(app).post(`/api/public/orders/${order._id}/pay`).send({ trackingToken: order.trackingToken });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const saved = await Order.findById(order._id);
  return saved.paymentAttempts.at(-1);
}

function transaction(attempt, { success = true, pending = false, amount = 4500, currency = "EGP" } = {}) {
  nextTransactionId += 1;
  return {
    type: "TRANSACTION",
    obj: {
      id: nextTransactionId,
      pending,
      amount_cents: amount,
      success,
      is_auth: false,
      is_capture: false,
      is_standalone_payment: true,
      is_voided: false,
      is_refunded: false,
      is_3d_secure: true,
      integration_id: 1234567,
      has_parent_transaction: false,
      order: { id: Number(attempt.paymobOrderId), merchant_order_id: attempt.reference },
      created_at: "2026-11-29T10:00:00.123456",
      currency,
      source_data: { pan: "2346", type: "card", sub_type: "MasterCard" },
      error_occured: false,
      owner: 302852
    }
  };
}

function sendCallback(body, hmac = paymob.sign(paymob.callbackHmacString(body.obj))) {
  return request(app).post("/api/payments/paymob/callback").query({ hmac }).send(body);
}

const paidEntries = (order) => order.statusHistory.filter((h) => h.status === "paid").length;

test("HMAC string matches Paymob's documented sample", () => {
  const sample = {
    id: 192036465, pending: false, amount_cents: 100000, success: true, is_auth: false, is_capture: false,
    is_standalone_payment: true, is_voided: false, is_refunded: false, is_3d_secure: true,
    integration_id: 4097558, has_parent_transaction: false, order: { id: 217503754 },
    created_at: "2024-06-13T11:33:44.592345", currency: "EGP",
    source_data: { pan: "2346", type: "card", sub_type: "MasterCard" }, error_occured: false, owner: 302852
  };
  assert.equal(
    paymob.callbackHmacString(sample),
    "1000002024-06-13T11:33:44.592345EGPfalsefalse1920364654097558truefalsefalsefalsetruefalse217503754302852false2346MasterCardcardtrue"
  );
});

test("valid success callback -> paid once, one Payment", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  const res = await sendCallback(transaction(attempt));
  assert.equal(res.status, 200);

  const saved = await Order.findById(order._id);
  assert.equal(saved.status, "paid");
  assert.ok(saved.paidAt instanceof Date);
  assert.equal(paidEntries(saved), 1);
  const payments = await Payment.find({ orderId: order._id });
  assert.equal(payments.length, 1);
  assert.equal(payments[0].success, true);
  assert.equal(payments[0].hmacValid, true);
  assert.equal(payments[0].amountPiastres, 4500);
  assert.equal(String(payments[0].restaurantId), String(restaurant._id));
});

test("same callback twice -> one Payment, order paid once", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  const callback = transaction(attempt);
  assert.equal((await sendCallback(callback)).status, 200);
  const second = await sendCallback(callback);
  assert.equal(second.status, 200);
  assert.equal(second.body.duplicate, true);

  assert.equal(await Payment.countDocuments({ orderId: order._id }), 1);
  assert.equal(paidEntries(await Order.findById(order._id)), 1);
});

test("bad HMAC -> 401, nothing stored or changed", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  const callback = transaction(attempt);

  const wrong = await sendCallback(callback, "0".repeat(128));
  assert.equal(wrong.status, 401);
  const missing = await request(app).post("/api/payments/paymob/callback").send(callback);
  assert.equal(missing.status, 401);

  // Signed, then tampered with: the amount is part of the HMAC
  const hmac = paymob.sign(paymob.callbackHmacString(callback.obj));
  callback.obj.amount_cents = 1;
  assert.equal((await sendCallback(callback, hmac)).status, 401);

  assert.equal(await Payment.countDocuments({ orderId: order._id }), 0);
  assert.equal((await Order.findById(order._id)).status, "pending_payment");
});

test("wrong amount or currency (validly signed) -> stored, not paid", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  assert.equal((await sendCallback(transaction(attempt, { amount: 100 }))).status, 200);
  assert.equal((await sendCallback(transaction(attempt, { currency: "USD" }))).status, 200);

  assert.equal((await Order.findById(order._id)).status, "pending_payment");
  assert.equal(await Payment.countDocuments({ orderId: order._id }), 2);
});

test("declined -> payment_failed", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  assert.equal((await sendCallback(transaction(attempt, { success: false }))).status, 200);
  const saved = await Order.findById(order._id);
  assert.equal(saved.status, "payment_failed");
  assert.equal(saved.paidAt, undefined);
});

test("pending callback -> no status change", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  await sendCallback(transaction(attempt, { success: false, pending: true }));
  assert.equal((await Order.findById(order._id)).status, "pending_payment");
});

test("declined, then retry, then success -> paid", async () => {
  const order = await makeOrder();
  const first = await startAttempt(order);
  await sendCallback(transaction(first, { success: false }));
  assert.equal((await Order.findById(order._id)).status, "payment_failed");

  const second = await startAttempt(order);
  assert.equal(second.reference, `${order._id}-2`);
  assert.notEqual(second.paymobOrderId, first.paymobOrderId);
  assert.equal((await Order.findById(order._id)).status, "pending_payment");

  await sendCallback(transaction(second));
  const saved = await Order.findById(order._id);
  assert.equal(saved.status, "paid");
  assert.deepEqual(saved.statusHistory.map((h) => h.status), ["pending_payment", "payment_failed", "pending_payment", "paid"]);
});

test("late success for an older attempt -> paid once, later success changes nothing", async () => {
  const order = await makeOrder();
  const first = await startAttempt(order);
  await sendCallback(transaction(first, { success: false }));
  const second = await startAttempt(order);

  await sendCallback(transaction(first)); // the old attempt went through after all
  assert.equal((await Order.findById(order._id)).status, "paid");

  await sendCallback(transaction(second)); // and the new one too
  const saved = await Order.findById(order._id);
  assert.equal(saved.status, "paid");
  assert.equal(paidEntries(saved), 1);
  assert.equal(await Payment.countDocuments({ orderId: order._id, success: true }), 2);
});

test("late decline for an older attempt does not fail the current one", async () => {
  const order = await makeOrder();
  const first = await startAttempt(order);
  await sendCallback(transaction(first, { success: false }));
  await startAttempt(order);

  await sendCallback(transaction(first, { success: false }));
  assert.equal((await Order.findById(order._id)).status, "pending_payment");
});

test("success after a decline on the same checkout page -> paid", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  await sendCallback(transaction(attempt, { success: false }));
  await sendCallback(transaction(attempt));
  assert.equal((await Order.findById(order._id)).status, "paid");
});

function redirectQuery(attempt, success = "true") {
  const query = {
    id: "123", pending: "false", amount_cents: "4500", success, is_auth: "false", is_capture: "false",
    is_standalone_payment: "true", is_voided: "false", is_refunded: "false", is_3d_secure: "true",
    integration_id: "1234567", has_parent_transaction: "false", order: attempt.paymobOrderId,
    merchant_order_id: attempt.reference, created_at: "2026-11-29T10:00:00.123456", currency: "EGP",
    "source_data.pan": "2346", "source_data.type": "card", "source_data.sub_type": "MasterCard",
    error_occured: "false", owner: "302852"
  };
  query.hmac = paymob.sign(paymob.redirectHmacString(query));
  return query;
}

test("return redirect -> tracking page, never changes the order", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);

  const res = await request(app).get("/api/payments/paymob/return").query(redirectQuery(attempt));
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, `http://guest.example.test/orders/${order._id}?t=${order.trackingToken}`);
  assert.equal((await Order.findById(order._id)).status, "pending_payment", "success=true in the URL is not proof");
  assert.equal(await Payment.countDocuments({ orderId: order._id }), 0);
});

test("return redirect with a bad HMAC -> home page, no tracking token", async () => {
  const order = await makeOrder();
  const attempt = await startAttempt(order);
  const query = redirectQuery(attempt);
  query.hmac = "f".repeat(128);

  const res = await request(app).get("/api/payments/paymob/return").query(query);
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, "http://guest.example.test/");
});
