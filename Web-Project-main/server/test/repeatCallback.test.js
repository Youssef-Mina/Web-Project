// npm test — the acceptance-check helper behind "npm run demo:repeat-callback".
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_HMAC_SECRET = "TEST_HMAC_SECRET_0123456789ABCDEF";

const app = require("../src/app");
const Order = require("../src/models/Order");
const Payment = require("../src/models/Payment");
const { demoCallback, refuseUnlessDemoSafe } = require("../src/scripts/repeatCallback");

const SAFE = {
  MONGO_URI: "mongodb+srv://user:pw@host.example/qr_ordering_demo?retryWrites=true",
  NODE_ENV: "production",
  PAYMOB_SECRET_KEY: "egy_sk_test_fake",
  PAYMOB_PUBLIC_KEY: "egy_pk_test_fake",
  PAYMOB_HMAC_SECRET: process.env.PAYMOB_HMAC_SECRET,
  PUBLIC_API_URL: "https://demo.trycloudflare.com"
};

let mongo;
let server;
let baseUrl;
let n = 0;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([Order.init(), Payment.init()]); // the unique indexes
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
  const paymobOrderId = String(900000 + n);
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
    clientRequestId: `repeat-${n}`,
    ...(started && { paymobOrderId, paymentAttempts: [{ reference: `${id}-1`, paymobOrderId }] })
  });
}

const run = (code, options = {}) => demoCallback(code, { env: SAFE, baseUrl, ...options });

test("accepts the demo settings with Paymob test keys", () => {
  assert.doesNotThrow(() => refuseUnlessDemoSafe(SAFE));
});

test("refuses any settings that aren't the demo database with test keys", () => {
  const unsafe = [
    [{ MONGO_URI: "mongodb+srv://user:pw@host.example/qr_ordering" }, /qr_ordering_demo/],
    [{ NODE_ENV: "development" }, /NODE_ENV/],
    [{ PAYMOB_SECRET_KEY: "egy_sk_live_fake" }, /test keys/],
    [{ PAYMOB_PUBLIC_KEY: "egy_pk_live_fake" }, /test keys/],
    [{ PAYMOB_SECRET_KEY: "something-else" }, /test keys/],
    [{ PAYMOB_PUBLIC_KEY: undefined }, /test keys/],
    [{ PAYMOB_HMAC_SECRET: "" }, /PAYMOB_HMAC_SECRET/],
    [{ PUBLIC_API_URL: "http://localhost:3000" }, /PUBLIC_API_URL/]
  ];
  for (const [change, expected] of unsafe) {
    assert.throws(() => refuseUnlessDemoSafe({ ...SAFE, ...change }), expected);
  }
});

test("a refusal sends nothing", async () => {
  const order = await makeOrder("LLLL");
  const env = { ...SAFE, PAYMOB_SECRET_KEY: "egy_sk_live_fake" };
  await assert.rejects(demoCallback("LLLL", { env, baseUrl }), /test keys/);
  assert.equal((await Order.findById(order._id)).status, "pending_payment");
  assert.equal(await Payment.countDocuments({ orderId: order._id }), 0);
});

test("the same signed success callback twice pays the order once", async () => {
  const order = await makeOrder("RRRR");
  const result = await run("rrrr");

  assert.equal(result.passed, true);
  assert.deepEqual(result.replies, [
    { status: 200, body: { received: true } },
    { status: 200, body: { received: true, duplicate: true } }
  ]);
  assert.equal(result.status, "paid");
  assert.equal(result.storedPayments, 1);
  assert.equal(result.paidEntries, 1);
  assert.equal(result.paidAtUnchanged, true);

  const payments = await Payment.find({ orderId: order._id });
  assert.equal(payments.length, 1);
  assert.equal(payments[0].raw.simulated, true);
});

test("--decline sends one signed decline: payment_failed, never paid", async () => {
  const order = await makeOrder("DDDD");
  const result = await run("DDDD", { decline: true });

  assert.equal(result.passed, true);
  assert.deepEqual(result.replies, [{ status: 200, body: { received: true } }]);
  assert.equal(result.status, "payment_failed");
  assert.equal(result.paidEntries, 0);
  assert.equal((await Order.findById(order._id)).paidAt, undefined);
});

test("reports a failure when the server refuses the signature", async () => {
  await makeOrder("FFFF");
  // Stands in for a server whose HMAC secret differs from ours.
  const refusing = http.createServer((req, res) => {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end('{"error":"Invalid HMAC"}');
  }).listen(0);
  try {
    const result = await run("FFFF", { baseUrl: `http://127.0.0.1:${refusing.address().port}` });
    assert.equal(result.passed, false);
    assert.equal(result.replies[0].status, 401);
    assert.equal(result.status, "pending_payment");
  } finally {
    refusing.close();
  }
});

test("only takes a pending order whose payment was started", async () => {
  await makeOrder("PPPP", { status: "paid" });
  await makeOrder("NNNN", { started: false });
  await assert.rejects(run("PPPP"), /is paid, not pending_payment/);
  await assert.rejects(run("NNNN"), /Pay by card/);
  await assert.rejects(run("ZZZZ"), /No order/);
  await assert.rejects(run(""), /4-character/);
});
