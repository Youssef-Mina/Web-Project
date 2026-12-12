// npm test — /api/v1/admin: restaurants, first manager, subscriptions, and session revocation.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_PUBLIC_KEY = "egy_pk_test_fake";

const app = require("../src/app");
const paymob = require("../src/services/paymob");
const Restaurant = require("../src/models/Restaurant");
const Subscription = require("../src/models/Subscription");
const Plan = require("../src/models/Plan");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");
const Payment = require("../src/models/Payment");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo;
let admin, manager;
let nile, nileTable, tea;
let n = 0;

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

async function loginAs(email, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return agent;
}

const menu = () => request(app).get(`/api/v1/public/tables/${nileTable.qrToken}`);
const placeOrder = () => request(app).post("/api/v1/public/orders").send({
  qrToken: nileTable.qrToken,
  items: [{ menuItemId: String(tea._id), qty: 1 }],
  clientRequestId: crypto.randomUUID()
});

async function pendingOrder() {
  n += 1;
  return Order.create({
    restaurantId: nile._id,
    tableId: nileTable._id,
    tableNumber: nileTable.number,
    items: [{ menuItemId: tea._id, name: "Tea", unitPricePiastres: 1500, qty: 1, lineTotalPiastres: 1500 }],
    totalPiastres: 1500,
    clientRequestId: `admin-test-${n}`
  });
}
const pay = (order) => request(app).post(`/api/v1/public/orders/${order._id}/pay`).send({ trackingToken: order.trackingToken });

async function assertOrderingOpen(open) {
  const m = await menu();
  assert.equal(m.status, 200, "menu is still shown");
  assert.equal(m.body.restaurant.orderingOpen, open);
  assert.equal((await placeOrder()).status, open ? 201 : 403);
  assert.equal((await pay(await pendingOrder())).status, open ? 200 : 403);
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Promise.all([Restaurant.init(), Subscription.init(), User.init()]); // unique indexes ready

  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  await Subscription.startTrial(nile._id);
  nileTable = await Table.create({ restaurantId: nile._id, number: "7" });
  const drinks = await Category.create({ restaurantId: nile._id, name: "Drinks" });
  tea = await MenuItem.create({ restaurantId: nile._id, categoryId: drinks._id, name: "Tea", pricePiastres: 1500 });

  await makeUser("admin@platform.test", "platform_admin", null);
  await makeUser("manager@nile.test", "manager", nile._id);
  admin = await loginAs("admin@platform.test");
  manager = await loginAs("manager@nile.test");

  let calls = 0;
  paymob.createPayment = async () => {
    calls += 1;
    const clientSecret = `egy_csk_test_${calls}`;
    return { paymobOrderId: `pm-${calls}`, clientSecret, checkoutUrl: paymob.checkoutUrlFor(clientSecret) };
  };
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("manager -> 403 on every /api/v1/admin route; no cookie -> 401", async () => {
  const sub = await Subscription.findOne({ restaurantId: nile._id });
  const calls = [
    (a) => a.get("/api/v1/admin/restaurants"),
    (a) => a.post("/api/v1/admin/restaurants").send({ name: "Mine", slug: "mine" }),
    (a) => a.patch(`/api/v1/admin/restaurants/${nile._id}`).send({ status: "suspended" }),
    (a) => a.post(`/api/v1/admin/restaurants/${nile._id}/managers`).send({ name: "Me", email: "me@x.test", password: PASSWORD }),
    (a) => a.get(`/api/v1/admin/restaurants/${nile._id}/users`),
    (a) => a.patch(`/api/v1/admin/users/${nile._id}`).send({ active: false }),
    (a) => a.get("/api/v1/admin/subscriptions"),
    (a) => a.get("/api/v1/admin/payments/summary"),
    (a) => a.patch(`/api/v1/admin/payments/${nile._id}`).send({ needsRefund: false, refundNote: "x" }),
    (a) => a.get("/api/v1/admin/payments?needsRefund=true"),
    (a) => a.patch(`/api/v1/admin/subscriptions/${sub._id}`).send({ status: "active" })
  ];
  for (const call of calls) {
    assert.equal((await call(manager)).status, 403);
    assert.equal((await call(request(app))).status, 401);
  }
  assert.equal(await Restaurant.countDocuments({ slug: "mine" }), 0);
  assert.equal((await Restaurant.findById(nile._id)).status, "active");
});

test("create a restaurant: starts with a trial subscription; listed with it", async () => {
  const res = await admin.post("/api/v1/admin/restaurants").send({ name: "  Cairo Grill ", slug: "Cairo-Grill" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const r = res.body.restaurant;
  assert.equal(r.name, "Cairo Grill");
  assert.equal(r.slug, "cairo-grill");
  assert.equal(r.status, "active");
  assert.equal(r.subscription.status, "trial");
  assert.equal(r.subscription.pricePiastresPerMonth, 0);
  assert.ok(new Date(r.subscription.currentPeriodEnd) > new Date());
  assert.equal(await Subscription.countDocuments({ restaurantId: r._id }), 1);

  const list = await admin.get("/api/v1/admin/restaurants");
  assert.equal(list.status, 200);
  const listed = list.body.restaurants.find((x) => x._id === r._id);
  assert.equal(listed.subscription.status, "trial");

  const subs = await admin.get("/api/v1/admin/subscriptions");
  assert.equal(subs.status, 200);
  const sub = subs.body.subscriptions.find((s) => s.restaurantId === r._id);
  assert.equal(sub.restaurant.slug, "cairo-grill");
});

test("duplicate slug -> 409 on create and on rename; bad input -> 400", async () => {
  const dup = await admin.post("/api/v1/admin/restaurants").send({ name: "Another Nile", slug: "NILE-CAFE" });
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /slug/);
  assert.equal(await Subscription.countDocuments(), await Restaurant.countDocuments(), "no stray subscription");

  const other = await admin.post("/api/v1/admin/restaurants").send({ name: "Koshary Corner", slug: "koshary" });
  assert.equal(other.status, 201);
  const rename = await admin.patch(`/api/v1/admin/restaurants/${other.body.restaurant._id}`).send({ slug: "nile-cafe" });
  assert.equal(rename.status, 409);

  for (const body of [{ name: "", slug: "ok" }, { name: "Ok", slug: "bad slug!" }, { name: "Ok", slug: "ok", status: "closed" }, {}]) {
    assert.equal((await admin.post("/api/v1/admin/restaurants").send(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await admin.patch(`/api/v1/admin/restaurants/${nile._id}`).send({})).status, 400);
  assert.equal((await admin.patch("/api/v1/admin/restaurants/not-an-id").send({ name: "X y" })).status, 404);
});

test("suspended restaurant: menu shows orderingOpen:false, new orders and /pay -> 403", async () => {
  await assertOrderingOpen(true);

  const off = await admin.patch(`/api/v1/admin/restaurants/${nile._id}`).send({ status: "suspended" });
  assert.equal(off.status, 200);
  assert.equal(off.body.restaurant.status, "suspended");
  await assertOrderingOpen(false);

  const on = await admin.patch(`/api/v1/admin/restaurants/${nile._id}`).send({ status: "active" });
  assert.equal(on.status, 200);
  await assertOrderingOpen(true);
});

test("suspended subscription blocks ordering; past_due does not", async () => {
  const sub = await Subscription.findOne({ restaurantId: nile._id });

  const suspended = await admin.patch(`/api/v1/admin/subscriptions/${sub._id}`).send({ status: "suspended" });
  assert.equal(suspended.status, 200);
  assert.equal(suspended.body.subscription.status, "suspended");
  await assertOrderingOpen(false);

  const pro = await Plan.create({ name: "Pro", pricePiastresPerMonth: 150000 });
  const pastDue = await admin.patch(`/api/v1/admin/subscriptions/${sub._id}`).send({
    status: "past_due", planId: String(pro._id), pricePiastresPerMonth: 150000, currentPeriodEnd: "2027-01-31T00:00:00.000Z"
  });
  assert.equal(pastDue.status, 200);
  assert.equal(pastDue.body.subscription.plan, "Pro");
  assert.equal(pastDue.body.subscription.planId, String(pro._id));
  assert.equal(pastDue.body.subscription.pricePiastresPerMonth, 150000);
  assert.equal(pastDue.body.subscription.currentPeriodEnd, "2027-01-31T00:00:00.000Z");
  await assertOrderingOpen(true);
});

test("subscription PATCH: bad input -> 400, unknown id -> 404", async () => {
  const sub = await Subscription.findOne({ restaurantId: nile._id });
  const cases = [
    { status: "cancelled" }, { pricePiastresPerMonth: 99.5 }, { pricePiastresPerMonth: -1 },
    { pricePiastresPerMonth: "100" }, { currentPeriodEnd: "not a date" }, { plan: "" }, {}
  ];
  for (const body of cases) {
    assert.equal((await admin.patch(`/api/v1/admin/subscriptions/${sub._id}`).send(body)).status, 400, JSON.stringify(body));
  }
  const missing = new mongoose.Types.ObjectId();
  assert.equal((await admin.patch(`/api/v1/admin/subscriptions/${missing}`).send({ status: "active" })).status, 404);
});

test("first manager: created with a temporary password and can log in; duplicate email -> 409", async () => {
  const created = await admin.post("/api/v1/admin/restaurants").send({ name: "Alex Fish", slug: "alex-fish" });
  const id = created.body.restaurant._id;

  const res = await admin.post(`/api/v1/admin/restaurants/${id}/managers`).send({
    name: "Hany", email: "Hany@Alex.test", password: "temp-pass-123", role: "platform_admin"
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.user.role, "manager", "role from the body is ignored");
  assert.equal(res.body.user.restaurantId, id);
  assert.equal(res.body.user.passwordHash, undefined);

  const session = await loginAs("hany@alex.test", "temp-pass-123");
  assert.equal((await session.get("/api/v1/manager/staff")).status, 200);

  const dup = await admin.post(`/api/v1/admin/restaurants/${id}/managers`).send({
    name: "Hany 2", email: "hany@alex.test", password: "temp-pass-123"
  });
  assert.equal(dup.status, 409);
  assert.equal((await admin.post(`/api/v1/admin/restaurants/${id}/managers`).send({ name: "X y", email: "x@y.test", password: "short" })).status, 400);
  const missing = new mongoose.Types.ObjectId();
  assert.equal((await admin.post(`/api/v1/admin/restaurants/${missing}/managers`).send({ name: "X y", email: "x@y.test", password: PASSWORD })).status, 404);
});

test("admin password reset: the old cookie gets 401, the new password works", async () => {
  const user = await makeUser("reset@nile.test", "manager", nile._id);
  const oldSession = await loginAs("reset@nile.test");
  assert.equal((await oldSession.get("/api/v1/auth/me")).status, 200);

  const res = await admin.patch(`/api/v1/admin/users/${user._id}`).send({ password: "brand-new-pass" });
  assert.equal(res.status, 200);

  assert.equal((await oldSession.get("/api/v1/auth/me")).status, 401);
  assert.equal((await oldSession.get("/api/v1/manager/staff")).status, 401);
  const fresh = await loginAs("reset@nile.test", "brand-new-pass");
  assert.equal((await fresh.get("/api/v1/auth/me")).status, 200);
});

test("manager password reset of a waiter: the waiter's old cookie gets 401", async () => {
  const waiter = await makeUser("waiter-reset@nile.test", "waiter", nile._id);
  const oldSession = await loginAs("waiter-reset@nile.test");
  assert.equal((await oldSession.get("/api/v1/staff/orders")).status, 200);

  const res = await manager.patch(`/api/v1/manager/staff/${waiter._id}`).send({ password: "another-pass-1" });
  assert.equal(res.status, 200);
  assert.equal((await oldSession.get("/api/v1/staff/orders")).status, 401);
});

test("deactivate then reactivate: the old cookie stays dead; admin can't touch platform_admin", async () => {
  const user = await makeUser("off@nile.test", "kitchen", nile._id);
  const oldSession = await loginAs("off@nile.test");
  const before = (await User.findById(user._id)).tokenVersion;

  assert.equal((await admin.patch(`/api/v1/admin/users/${user._id}`).send({ active: false })).status, 200);
  assert.equal((await admin.patch(`/api/v1/admin/users/${user._id}`).send({ active: true })).status, 200);
  assert.equal((await User.findById(user._id)).tokenVersion, before + 1);
  assert.equal((await oldSession.get("/api/v1/staff/orders")).status, 401);
  const fresh = await loginAs("off@nile.test");
  assert.equal((await fresh.get("/api/v1/staff/orders")).status, 200);

  const self = await User.findOne({ role: "platform_admin" });
  assert.equal((await admin.patch(`/api/v1/admin/users/${self._id}`).send({ active: false })).status, 404);
  assert.equal((await admin.get("/api/v1/admin/restaurants")).status, 200, "admin still logged in");
});

test("a restaurant's users: only its own, no password hashes; unknown restaurant -> 404", async () => {
  const created = await admin.post("/api/v1/admin/restaurants").send({ name: "Giza Grill", slug: "giza-grill" });
  const id = created.body.restaurant._id;
  assert.deepEqual((await admin.get(`/api/v1/admin/restaurants/${id}/users`)).body, { users: [] });

  await makeUser("zaki@giza.test", "waiter", id);
  await makeUser("boss@giza.test", "manager", id);
  const res = await admin.get(`/api/v1/admin/restaurants/${id}/users`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.users.map((u) => u.email), ["boss@giza.test", "zaki@giza.test"]); // by name
  for (const user of res.body.users) {
    assert.equal(user.restaurantId, id);
    assert.deepEqual(Object.keys(user).sort(), ["_id", "active", "email", "name", "restaurantId", "role"]);
  }

  assert.equal((await admin.get(`/api/v1/admin/restaurants/${new mongoose.Types.ObjectId()}/users`)).status, 404);
  assert.equal((await admin.get("/api/v1/admin/restaurants/not-an-id/users")).status, 404);
});

test("refund summary counts payments that need a refund; payments lists them with order code, restaurant, amount, reason", async () => {
  assert.deepEqual((await admin.get("/api/v1/admin/payments/summary")).body, { needsRefund: 0 });

  const expired = await pendingOrder();
  const paid = await pendingOrder();
  const row = (order, fields) => Payment.create({
    restaurantId: nile._id, orderId: order._id, paymobOrderId: `pm-x-${order.shortCode}`,
    paymobTransactionId: `tx-${order.shortCode}`, amountPiastres: 1500, success: true, hmacValid: true, ...fields
  });
  await row(expired, { needsRefund: true, refundReason: "order_expired" });
  await row(paid, { receivedAt: new Date(Date.now() - 1000) });

  assert.deepEqual((await admin.get("/api/v1/admin/payments/summary")).body, { needsRefund: 1 });

  const flagged = await admin.get("/api/v1/admin/payments?needsRefund=true");
  assert.equal(flagged.status, 200);
  assert.equal(flagged.body.payments.length, 1);
  const [payment] = flagged.body.payments;
  assert.equal(payment.orderCode, expired.shortCode);
  assert.deepEqual(payment.restaurant, { _id: String(nile._id), name: "Nile Café" });
  assert.equal(payment.amountPiastres, 1500);
  assert.equal(payment.reason, "Order had expired");
  assert.equal(payment.needsRefund, true);

  const all = await admin.get("/api/v1/admin/payments");
  assert.equal(all.body.payments.length, 2);
  assert.equal(all.body.payments.filter((p) => p.needsRefund).length, 1);
  assert.equal((await admin.get("/api/v1/admin/payments?needsRefund=false")).status, 400);
});

test("mark refunded: needs a note, records who and when, works once, and the count goes down", async () => {
  const order = await pendingOrder();
  const flagged = await Payment.create({
    restaurantId: nile._id, orderId: order._id, paymobOrderId: "pm-refund", paymobTransactionId: "tx-refund",
    amountPiastres: 1500, success: true, hmacValid: true, needsRefund: true, refundReason: "order_already_paid"
  });
  const before = (await admin.get("/api/v1/admin/payments/summary")).body.needsRefund;
  const url = `/api/v1/admin/payments/${flagged._id}`;

  assert.equal((await admin.patch(url).send({ needsRefund: false })).status, 400); // no note
  assert.equal((await admin.patch(url).send({ needsRefund: false, refundNote: "  " })).status, 400);
  assert.equal((await admin.patch(url).send({ needsRefund: true, refundNote: "x" })).status, 400);
  assert.equal((await manager.patch(url).send({ needsRefund: false, refundNote: "x" })).status, 403);
  assert.equal((await Payment.findById(flagged._id)).needsRefund, true);

  const res = await admin.patch(url).send({ needsRefund: false, refundNote: "Refunded in Paymob, ref 123" });
  assert.equal(res.status, 200);
  assert.equal(res.body.payment.needsRefund, false);
  assert.equal(res.body.payment.refundNote, "Refunded in Paymob, ref 123");
  const saved = await Payment.findById(flagged._id);
  const adminUser = await User.findOne({ email: "admin@platform.test" });
  assert.equal(String(saved.refundedBy), String(adminUser._id));
  assert.ok(saved.refundedAt instanceof Date);
  assert.equal((await admin.get("/api/v1/admin/payments/summary")).body.needsRefund, before - 1);

  assert.equal((await admin.patch(url).send({ needsRefund: false, refundNote: "again" })).status, 409);
  assert.equal((await admin.patch(`/api/v1/admin/payments/${new mongoose.Types.ObjectId()}`).send({ needsRefund: false, refundNote: "x" })).status, 404);
  assert.equal((await admin.patch("/api/v1/admin/payments/not-an-id").send({ needsRefund: false, refundNote: "x" })).status, 404);
});
