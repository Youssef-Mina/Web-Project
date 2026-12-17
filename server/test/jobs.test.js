// npm test — background jobs (src/jobs) on an in-memory MongoDB with a fixed clock:
// expire-orders, subscriptions, the run lock, and that nothing is scheduled under tests.
const { test, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { connectTestDb, disconnectTestDb } = require("./support/db");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_PUBLIC_KEY = "egy_pk_test_fake";
process.env.PAYMOB_HMAC_SECRET = "TEST_HMAC_SECRET_0123456789ABCDEF";
process.env.PUBLIC_BASE_URL = "http://guest.example.test";

const app = require("../src/app");
const live = require("../src/services/live");
const paymob = require("../src/services/paymob");
const { fakeTransaction } = require("../src/scripts/fakeCallback");
const { isOrderingOpen } = require("../src/services/ordering");
const { JOBS, runJob } = require("../src/jobs");
const scheduler = require("../src/jobs/scheduler");
const jobScript = require("../src/scripts/job");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");
const Payment = require("../src/models/Payment");
const Subscription = require("../src/models/Subscription");
const JobLock = require("../src/models/JobLock");

// The fixed clock: 02:00 in Cairo (UTC+2 in March).
const NOW = new Date("2026-03-10T00:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(NOW.getTime() - ms);
const quietLog = () => {};

let restaurant, table, tea;
let n = 0;
let nextPaymobOrderId = 910000;
let liveOrders, liveSubscriptions;
const realOrderUpdated = live.orderUpdated;
const realSubscriptionUpdated = live.subscriptionUpdated;

before(async () => {
  await connectTestDb();
  restaurant = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  table = await Table.create({ restaurantId: restaurant._id, number: "7" });
  const drinks = await Category.create({ restaurantId: restaurant._id, name: "Drinks" });
  tea = await MenuItem.create({ restaurantId: restaurant._id, categoryId: drinks._id, name: "Tea", pricePiastres: 1500 });
});

after(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await Promise.all([Order.deleteMany({}), Payment.deleteMany({}), Subscription.deleteMany({}), JobLock.deleteMany({})]);
  // Record live updates instead of sending them (the socket side is covered in live.test.js)
  liveOrders = [];
  liveSubscriptions = [];
  live.orderUpdated = (order) => liveOrders.push({ id: String(order._id), status: order.status });
  live.subscriptionUpdated = (sub) => liveSubscriptions.push({ id: String(sub._id), status: sub.status });
  paymob.createPayment = async () => {
    nextPaymobOrderId += 1;
    const secret = `egy_csk_test_${nextPaymobOrderId}`;
    return { paymobOrderId: String(nextPaymobOrderId), clientSecret: secret, checkoutUrl: paymob.checkoutUrlFor(secret) };
  };
});

afterEach(() => {
  live.orderUpdated = realOrderUpdated;
  live.subscriptionUpdated = realSubscriptionUpdated;
});

// An order in `status` that was last changed at `updatedAt` (written straight to the
// collection, so Mongoose's timestamps don't replace it with the real time).
async function makeOrder(status, updatedAt) {
  n += 1;
  const order = await Order.create({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: tea._id, name: "Tea", unitPricePiastres: 1500, qty: 1, lineTotalPiastres: 1500 }],
    totalPiastres: 1500,
    status,
    clientRequestId: `jobs-test-${n}`,
    statusHistory: [{ status: "pending_payment" }]
  });
  await setUpdatedAt(order, updatedAt);
  return order;
}

const setUpdatedAt = (order, at) => Order.collection.updateOne({ _id: order._id }, { $set: { updatedAt: at } });
const statusOf = async (doc, Model = Order) => (await Model.findById(doc._id)).status;
const expireNow = (now = NOW) => runJob("expire-orders", { now, log: quietLog });
const subscriptionsAt = (now) => runJob("subscriptions", { now, log: quietLog });

// ---- expire-orders -----------------------------------------------------------------

test("expire-orders: pending_payment untouched for over 2 hours -> expired, newer ones stay", async () => {
  const stale = await makeOrder("pending_payment", ago(2 * HOUR + 1000));
  const recent = await makeOrder("pending_payment", ago(2 * HOUR - 1000));

  const { ran, result } = await expireNow();
  assert.equal(ran, true);
  assert.equal(result.expired, 1);
  assert.deepEqual(result.orders.map((o) => o.orderId), [String(stale._id)]);

  const saved = await Order.findById(stale._id);
  assert.equal(saved.status, "expired");
  assert.equal(saved.expiredAt.getTime(), NOW.getTime());
  assert.equal(saved.updatedAt.getTime(), NOW.getTime());
  assert.deepEqual(saved.statusHistory.at(-1).status, "expired");
  assert.equal(await statusOf(recent), "pending_payment");
  assert.deepEqual(liveOrders, [{ id: String(stale._id), status: "expired" }]);
});

test("expire-orders: payment_failed follows the same 2-hour rule", async () => {
  const stale = await makeOrder("payment_failed", ago(2 * HOUR + 1000));
  const recent = await makeOrder("payment_failed", ago(2 * HOUR - 1000));
  const lines = [];
  const { result } = await runJob("expire-orders", { now: NOW, log: (line) => lines.push(line) });
  assert.equal(result.expired, 1);
  assert.equal(await statusOf(stale), "expired");
  assert.equal(await statusOf(recent), "payment_failed");
  assert.ok(lines.some((line) => line.includes("payment_failed -> expired")));
  assert.deepEqual(liveOrders, [{ id: String(stale._id), status: "expired" }]);
});

test("expire-orders: a late success after a failed, expired order is flagged for refund", async () => {
  const order = await makeOrder("pending_payment", NOW);
  await request(app).post(`/api/v1/public/orders/${order._id}/pay`).send({ trackingToken: order.trackingToken });
  const attempt = (await Order.findById(order._id)).paymentAttempts.at(-1);
  const send = (body) => request(app).post("/api/v1/payments/paymob/callback")
    .query({ hmac: paymob.sign(paymob.callbackHmacString(body.obj)) }).send(body);
  await send(fakeTransaction({ id: 990010, paymobOrderId: attempt.paymobOrderId, reference: attempt.reference, amountPiastres: 1500, success: false }));
  assert.equal(await statusOf(order), "payment_failed");
  await setUpdatedAt(order, ago(3 * HOUR));
  await expireNow();
  assert.equal(await statusOf(order), "expired");

  await send(fakeTransaction({ id: 990011, paymobOrderId: attempt.paymobOrderId, reference: attempt.reference, amountPiastres: 1500 }));
  assert.equal(await statusOf(order), "expired");
  const flagged = await Payment.find({ orderId: order._id, needsRefund: true });
  assert.equal(flagged.length, 1);
  assert.equal(flagged[0].refundReason, "order_expired");
});

test("expire-orders: never touches paid or later orders, however old", async () => {
  const old = ago(30 * DAY);
  const others = [];
  for (const status of ["paid", "preparing", "ready", "served", "refunded"]) {
    others.push(await makeOrder(status, old));
  }
  const { result } = await expireNow();
  assert.equal(result.expired, 0);
  for (const order of others) assert.equal(await statusOf(order), order.status);
  assert.deepEqual(liveOrders, []);
});

test("expire-orders: a second run changes nothing", async () => {
  await makeOrder("pending_payment", ago(3 * HOUR));
  assert.equal((await expireNow()).result.expired, 1);
  assert.equal((await expireNow(new Date(NOW.getTime() + HOUR))).result.expired, 0);
  assert.equal(liveOrders.length, 1);
});

test("expire-orders: a guest sees the expired order and can't pay it", async () => {
  const order = await makeOrder("pending_payment", ago(3 * HOUR));
  await expireNow();

  const tracked = await request(app).get(`/api/v1/public/orders/${order._id}`).query({ t: order.trackingToken });
  assert.equal(tracked.status, 200);
  assert.equal(tracked.body.status, "expired");

  const pay = await request(app).post(`/api/v1/public/orders/${order._id}/pay`).send({ trackingToken: order.trackingToken });
  assert.equal(pay.status, 409);
  assert.deepEqual(pay.body, { error: "This order expired. Please order again." });
});

test("expire-orders: a late Paymob success is stored and flagged for refund; the order stays expired", async () => {
  const order = await makeOrder("pending_payment", NOW);
  const pay = await request(app).post(`/api/v1/public/orders/${order._id}/pay`).send({ trackingToken: order.trackingToken });
  assert.equal(pay.status, 200);
  const attempt = (await Order.findById(order._id)).paymentAttempts.at(-1);
  await setUpdatedAt(order, ago(3 * HOUR)); // the guest walked away from checkout
  await expireNow();

  const body = fakeTransaction({ id: 990001, paymobOrderId: attempt.paymobOrderId, reference: attempt.reference, amountPiastres: 1500 });
  const res = await request(app).post("/api/v1/payments/paymob/callback")
    .query({ hmac: paymob.sign(paymob.callbackHmacString(body.obj)) }).send(body);
  assert.equal(res.status, 200);

  const saved = await Order.findById(order._id);
  assert.equal(saved.status, "expired");
  assert.equal(saved.statusHistory.filter((h) => h.status === "paid").length, 0);
  const payments = await Payment.find({ orderId: order._id });
  assert.equal(payments.length, 1);
  assert.equal(payments[0].success, true);
  assert.equal(payments[0].amountPiastres, 1500);
  assert.equal(payments[0].needsRefund, true);
  assert.equal(payments[0].refundReason, "order_expired");
});

test("expire-orders: a success that lands first keeps the order paid (job matches nothing)", async () => {
  const order = await makeOrder("pending_payment", ago(3 * HOUR));
  // Paymob's success wins the race: same atomic filter as the callback route
  await Order.updateOne({ _id: order._id, status: "pending_payment" }, { $set: { status: "paid" } });
  await setUpdatedAt(order, ago(3 * HOUR));
  assert.equal((await expireNow()).result.expired, 0);
  assert.equal(await statusOf(order), "paid");
});

// ---- subscriptions -----------------------------------------------------------------

async function makeSubscription(fields) {
  const created = await Subscription.create({ restaurantId: new mongoose.Types.ObjectId(), ...fields });
  return created;
}

test("subscriptions: trial/active past currentPeriodEnd -> past_due; others unchanged", async () => {
  const activeOver = await makeSubscription({ status: "active", currentPeriodEnd: ago(HOUR) });
  const trialOver = await makeSubscription({ status: "trial", currentPeriodEnd: ago(DAY) });
  const activeOk = await makeSubscription({ status: "active", currentPeriodEnd: new Date(NOW.getTime() + DAY) });
  const suspended = await makeSubscription({ status: "suspended", currentPeriodEnd: ago(90 * DAY) });

  const { result } = await subscriptionsAt(NOW);
  assert.equal(result.pastDue.length, 2);
  assert.equal(result.suspended.length, 0);

  for (const sub of [activeOver, trialOver]) {
    const saved = await Subscription.findById(sub._id);
    assert.equal(saved.status, "past_due");
    assert.equal(saved.pastDueSince.getTime(), NOW.getTime());
  }
  assert.equal(await statusOf(activeOk, Subscription), "active");
  assert.equal(await statusOf(suspended, Subscription), "suspended");
  assert.deepEqual(liveSubscriptions.map((e) => e.status).sort(), ["past_due", "past_due"]);
});

test("subscriptions: past_due on night 0 stays open for 7 nights and is suspended on night 8", async () => {
  const sub = await makeSubscription({ status: "active", currentPeriodEnd: ago(HOUR) });
  const rest = await Restaurant.create({ name: "Night Café", slug: "night-cafe" });
  await Subscription.updateOne({ _id: sub._id }, { $set: { restaurantId: rest._id } });

  await subscriptionsAt(NOW); // night 0
  for (let night = 1; night <= 7; night++) {
    // A real nightly run starts a little early or late
    const jitter = night % 2 ? -150 : 150;
    await subscriptionsAt(new Date(NOW.getTime() + night * DAY + jitter));
    assert.equal(await statusOf(sub, Subscription), "past_due", `night ${night}`);
    assert.equal(await isOrderingOpen(rest), true);
  }

  const { result } = await subscriptionsAt(new Date(NOW.getTime() + 8 * DAY));
  assert.equal(result.suspended.length, 1);
  const saved = await Subscription.findById(sub._id);
  assert.equal(saved.status, "suspended");
  assert.equal(saved.pastDueSince, undefined);
  assert.equal(await isOrderingOpen(rest), false); // suspended blocks ordering
  assert.deepEqual(liveSubscriptions.map((e) => e.status), ["past_due", "suspended"]);
});

test("subscriptions: past_due without a start date starts its 7 days now instead of being suspended", async () => {
  const sub = await makeSubscription({ status: "active", currentPeriodEnd: ago(60 * DAY) });
  await Subscription.collection.updateOne({ _id: sub._id }, { $set: { status: "past_due" } });

  const { result } = await subscriptionsAt(NOW);
  assert.equal(result.pastDueClockStarted, 1);
  assert.equal(result.suspended.length, 0);
  const saved = await Subscription.findById(sub._id);
  assert.equal(saved.status, "past_due");
  assert.equal(saved.pastDueSince.getTime(), NOW.getTime());
});

test("subscriptions: an admin status change through save() keeps pastDueSince in step", async () => {
  const sub = await makeSubscription({ status: "active", currentPeriodEnd: ago(DAY) });
  sub.status = "past_due";
  await sub.save();
  assert.ok(sub.pastDueSince instanceof Date);
  sub.status = "active";
  await sub.save();
  assert.equal((await Subscription.findById(sub._id)).pastDueSince, undefined);
});

// ---- running: lock, logs, scheduling, manual script ---------------------------------

test("two runs at once: one runs, the other is skipped", async () => {
  await makeOrder("pending_payment", ago(3 * HOUR));
  // Hold the first run inside the job (lease taken) until the second has tried. Two calls in
  // Promise.all don't always overlap: on a busy machine the first can finish and free the lease
  // before the second asks for it, and then running again is correct.
  const realJob = JOBS["expire-orders"];
  let entered, finish;
  const inside = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { finish = resolve; });
  let calls = 0;
  JOBS["expire-orders"] = async (options) => {
    calls += 1;
    if (calls === 1) {
      entered();
      await gate;
    }
    return realJob(options);
  };
  try {
    const first = expireNow();
    await inside;
    const second = await expireNow();
    finish();
    const a = await first;
    assert.equal(a.ran, true);
    assert.equal(second.ran, false);
    assert.equal(a.result.expired, 1);
  } finally {
    finish();
    JOBS["expire-orders"] = realJob;
  }
  assert.equal(liveOrders.length, 1);
});

test("a run held by another instance is skipped; a lease that ran out is taken over", async () => {
  const order = await makeOrder("pending_payment", ago(3 * HOUR));
  await JobLock.create({ _id: "expire-orders", lockedUntil: new Date(Date.now() + 60_000), owner: "other-instance" });
  assert.equal((await expireNow()).ran, false);
  assert.equal(await statusOf(order), "pending_payment");

  await JobLock.updateOne({ _id: "expire-orders" }, { $set: { lockedUntil: new Date(Date.now() - 1) } });
  assert.equal((await expireNow()).ran, true);
  assert.equal(await statusOf(order), "expired");

  const lock = await JobLock.findById("expire-orders");
  assert.ok(lock.lockedUntil.getTime() <= Date.now(), "released after the run");
  assert.equal(lock.lastSummary.expired, 1);
});

test("a failed run records the error and frees the lock", async () => {
  const realFind = Subscription.find;
  Subscription.find = () => { throw new Error("database is down"); };
  try {
    await assert.rejects(subscriptionsAt(NOW), /database is down/);
  } finally {
    Subscription.find = realFind;
  }
  const lock = await JobLock.findById("subscriptions");
  assert.equal(lock.lastError, "database is down");
  assert.equal((await subscriptionsAt(NOW)).ran, true);
});

test("each change is logged", async () => {
  const order = await makeOrder("pending_payment", ago(3 * HOUR));
  const lines = [];
  await runJob("expire-orders", { now: NOW, log: (line) => lines.push(line) });
  assert.ok(lines.some((line) => line.includes(String(order._id)) && line.includes("pending_payment -> expired")));
  assert.ok(lines.includes("1 order(s) expired"));
});

test("unknown job names are refused", async () => {
  await assert.rejects(runJob("nope"), /Unknown job "nope"/);
  const errors = [];
  const realError = console.error;
  console.error = (line) => errors.push(line);
  try {
    assert.equal(await jobScript.main("nope"), 1);
  } finally {
    console.error = realError;
  }
  assert.match(errors[0], /npm run job -- <expire-orders \| subscriptions>/);
});

test("jobs are not scheduled under tests", () => {
  assert.equal(scheduler.jobsDisabled(), true);
  assert.deepEqual(scheduler.start(), []);
  assert.equal(scheduler.jobsDisabled({}), false);
  assert.equal(scheduler.jobsDisabled({ JOBS_ENABLED: "false" }), true);
  assert.equal(scheduler.jobsDisabled({ NODE_ENV: "test" }), true);
});
