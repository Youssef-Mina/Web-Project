// npm test — the dev helper behind "npm run simulate-paid".
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_HMAC_SECRET = "TEST_HMAC_SECRET_0123456789ABCDEF";
process.env.PAYMOB_SECRET_KEY = "egy_sk_test_fake";

const app = require("../src/app");
const Order = require("../src/models/Order");
const Payment = require("../src/models/Payment");
const { simulatePaid } = require("../src/scripts/simulatePaid");

let mongo;
let server;
let baseUrl;
let n = 0;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongo.stop();
});

async function makeOrder(shortCode, { status = "pending_payment", started = true } = {}) {
  n += 1;
  const paymobOrderId = String(800000 + n);
  const id = new mongoose.Types.ObjectId();
  return Order.create({
    _id: id,
    restaurantId: new mongoose.Types.ObjectId(),
    tableId: new mongoose.Types.ObjectId(),
    tableNumber: "7",
    shortCode,
    status,
    items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "Tea", unitPricePiastres: 1500, qty: 3, lineTotalPiastres: 4500 }],
    totalPiastres: 4500,
    clientRequestId: `sim-${n}`,
    ...(started && {
      paymobOrderId,
      paymentAttempts: [{ reference: `${id}-1`, paymobOrderId }]
    })
  });
}

test("pays a pending order through the real callback route, marked simulated", async () => {
  const order = await makeOrder("AAAA");
  const result = await simulatePaid("aaaa", { baseUrl }); // case doesn't matter
  assert.equal(result.status, "paid");

  assert.equal((await Order.findById(order._id)).status, "paid");
  const payments = await Payment.find({ orderId: order._id });
  assert.equal(payments.length, 1);
  assert.equal(payments[0].hmacValid, true);
  assert.equal(payments[0].amountPiastres, 4500);
  assert.equal(payments[0].raw.simulated, true);
});

test("refuses when NODE_ENV=production", async () => {
  const order = await makeOrder("BBBB");
  process.env.NODE_ENV = "production";
  try {
    await assert.rejects(simulatePaid("BBBB", { baseUrl }), /production/);
  } finally {
    delete process.env.NODE_ENV;
  }
  assert.equal((await Order.findById(order._id)).status, "pending_payment");
  assert.equal(await Payment.countDocuments({ orderId: order._id }), 0);
});

test("refuses with live Paymob keys", async () => {
  await makeOrder("CCCC");
  process.env.PAYMOB_SECRET_KEY = "egy_sk_live_fake";
  try {
    await assert.rejects(simulatePaid("CCCC", { baseUrl }), /live/);
  } finally {
    process.env.PAYMOB_SECRET_KEY = "egy_sk_test_fake";
  }
});

test("explains: unknown code, not pending, or Pay never tapped", async () => {
  await makeOrder("DDDD", { status: "paid" });
  await makeOrder("EEEE", { started: false });
  await assert.rejects(simulatePaid("ZZZZ", { baseUrl }), /No order/);
  await assert.rejects(simulatePaid("DDDD", { baseUrl }), /paid/);
  await assert.rejects(simulatePaid("EEEE", { baseUrl }), /Pay/);
  await assert.rejects(simulatePaid(undefined, { baseUrl }), /short code/);
});
