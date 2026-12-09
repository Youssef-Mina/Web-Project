// npm test  (node:test + supertest + socket.io-client + mongodb-memory-server)
// Live updates over Socket.IO: who may connect, which room they end up in, what they receive.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const mongoose = require("mongoose");
const request = require("supertest");
const { io: connectClient } = require("socket.io-client");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_HMAC_SECRET = "TEST_HMAC_SECRET_0123456789ABCDEF";
process.env.PUBLIC_BASE_URL = "http://guest.example.test";

const app = require("../src/app");
const live = require("../src/services/live");
const paymob = require("../src/services/paymob");
const { fakeTransaction } = require("../src/scripts/fakeCallback");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Order = require("../src/models/Order");
const User = require("../src/models/User");
const Subscription = require("../src/models/Subscription");
const { expireOrders } = require("../src/jobs/expireOrders");
const { checkSubscriptions } = require("../src/jobs/subscriptions");

const PASSWORD = "test-pass-123";
// How long to wait before concluding an event did NOT arrive
const QUIET_MS = 300;

let mongo, server, baseUrl;
let nile, grill, nileTable, grillTable;
const sockets = [];
let orderCount = 0;

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

async function makeOrder(status, restaurant = nile, table = nileTable, extra = {}) {
  orderCount += 1;
  return Order.create({
    restaurantId: restaurant._id,
    tableId: table._id,
    tableNumber: table.number,
    items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "Tea", unitPricePiastres: 2000, qty: 1, lineTotalPiastres: 2000 }],
    totalPiastres: 2000,
    status,
    clientRequestId: `live-test-${orderCount}`,
    ...extra
  });
}

// -> { agent, cookie } for a staff member
async function loginAs(email) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login failed for ${email}`);
  const cookie = res.headers["set-cookie"].map((c) => c.split(";")[0]).join("; ");
  return { agent, cookie };
}

function socketTo(namespace, { cookie, auth, origin } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  const socket = connectClient(`${baseUrl}${namespace}`, {
    transports: ["websocket"],
    extraHeaders: headers,
    auth,
    reconnection: false,
    forceNew: true
  });
  sockets.push(socket);
  return socket;
}

// -> "connected" or the connect_error message
function outcome(socket) {
  return new Promise((resolve) => {
    socket.once("connect", () => resolve("connected"));
    socket.once("connect_error", (err) => resolve(err.message));
  });
}

async function connected(namespace, options) {
  const socket = socketTo(namespace, options);
  assert.equal(await outcome(socket), "connected");
  return socket;
}

// Every order:updated the socket receives, collected for later assertions
function collect(socket) {
  const events = [];
  socket.on("order:updated", (event) => events.push(event));
  return events;
}

function nextUpdate(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no order:updated arrived")), 2000);
    socket.once("order:updated", (event) => {
      clearTimeout(timer);
      resolve(event);
    });
  });
}

const quiet = () => new Promise((resolve) => setTimeout(resolve, QUIET_MS));
const setStatus = (agent, id, status) => agent.patch(`/api/v1/staff/orders/${id}/status`).send({ status });

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  nileTable = await Table.create({ restaurantId: nile._id, number: "7" });
  grillTable = await Table.create({ restaurantId: grill._id, number: "7" });

  await makeUser("kitchen@nile.test", "kitchen", nile._id);
  await makeUser("waiter@nile.test", "waiter", nile._id);
  await makeUser("kitchen@grill.test", "kitchen", grill._id);
  await makeUser("admin@platform.test", "platform_admin", null);

  server = http.createServer(app);
  live.attach(server);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;
});

after(async () => {
  for (const socket of sockets) socket.disconnect();
  await live.close();
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

test("staff socket without a session cookie is rejected", async () => {
  assert.equal(await outcome(socketTo("/staff")), "Please log in");
});

test("staff socket with a forged or garbage cookie is rejected", async () => {
  const forged = "token=eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiIxMjMifQ.bad-signature";
  assert.equal(await outcome(socketTo("/staff", { cookie: forged })), "Session expired. Please log in again");
  assert.equal(await outcome(socketTo("/staff", { cookie: "token=%%%" })), "Session expired. Please log in again");
});

test("a deactivated account's socket is rejected", async () => {
  await makeUser("gone@nile.test", "waiter", nile._id);
  const { cookie } = await loginAs("gone@nile.test");
  await User.updateOne({ email: "gone@nile.test" }, { $set: { active: false } });
  assert.equal(await outcome(socketTo("/staff", { cookie })), "Please log in");
});

test("platform admin (no restaurant) can't open a staff socket", async () => {
  const { cookie } = await loginAs("admin@platform.test");
  assert.equal(await outcome(socketTo("/staff", { cookie })), "You don't have access to this");
});

test("a handshake from a foreign Origin is refused", async () => {
  const { cookie } = await loginAs("kitchen@nile.test");
  const socket = socketTo("/staff", { cookie, origin: "http://evil.example.test" });
  assert.notEqual(await outcome(socket), "connected");
});

test("staff of restaurant B never receive restaurant A's events, even if they ask to join A's room", async () => {
  const nileKitchen = await loginAs("kitchen@nile.test");
  const grillKitchen = await loginAs("kitchen@grill.test");
  const nileSocket = await connected("/staff", { cookie: nileKitchen.cookie });
  const grillSocket = await connected("/staff", { cookie: grillKitchen.cookie });
  const grillEvents = collect(grillSocket);

  // Room names from the client are ignored: there is no join handler at all
  grillSocket.emit("join", `restaurant:${nile._id}`);
  grillSocket.emit("join", { room: `restaurant:${nile._id}` });

  const order = await makeOrder("paid");
  const arriving = nextUpdate(nileSocket);
  assert.equal((await setStatus(nileKitchen.agent, order._id, "preparing")).status, 200);

  const event = await arriving;
  assert.deepEqual(Object.keys(event).sort(), ["at", "orderId", "status"]);
  assert.equal(event.orderId, String(order._id));
  assert.equal(event.status, "preparing");

  await quiet();
  assert.deepEqual(grillEvents, []);
});

test("kitchen and waiter both get ready and served events for their restaurant", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const waiter = await loginAs("waiter@nile.test");
  const waiterSocket = await connected("/staff", { cookie: waiter.cookie });
  const order = await makeOrder("preparing");

  let arriving = nextUpdate(waiterSocket);
  await setStatus(kitchen.agent, order._id, "ready");
  assert.equal((await arriving).status, "ready");

  arriving = nextUpdate(waiterSocket);
  await setStatus(waiter.agent, order._id, "served");
  assert.equal((await arriving).status, "served");
});

test("a refused status change (409) emits nothing", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const socket = await connected("/staff", { cookie: kitchen.cookie });
  const events = collect(socket);
  const order = await makeOrder("served");

  assert.equal((await setStatus(kitchen.agent, order._id, "preparing")).status, 409);
  await quiet();
  assert.deepEqual(events, []);
});

test("guest socket with a wrong, missing or other order's token is rejected", async () => {
  const order = await makeOrder("paid");
  const other = await makeOrder("paid");
  const NOT_FOUND = "Order not found";

  assert.equal(await outcome(socketTo("/guest")), NOT_FOUND);
  assert.equal(await outcome(socketTo("/guest", { auth: { orderId: String(order._id) } })), NOT_FOUND);
  assert.equal(await outcome(socketTo("/guest", {
    auth: { orderId: String(order._id), trackingToken: "x".repeat(32) }
  })), NOT_FOUND);
  assert.equal(await outcome(socketTo("/guest", {
    auth: { orderId: String(order._id), trackingToken: other.trackingToken }
  })), NOT_FOUND);
  assert.equal(await outcome(socketTo("/guest", {
    auth: { orderId: "not-an-id", trackingToken: { $ne: "" } }
  })), NOT_FOUND);
});

test("guest with the right token gets their own order's updates only", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const order = await makeOrder("paid");
  const other = await makeOrder("paid");
  const guest = await connected("/guest", {
    auth: { orderId: String(order._id), trackingToken: order.trackingToken }
  });
  const events = collect(guest);

  await setStatus(kitchen.agent, other._id, "preparing");
  await setStatus(kitchen.agent, order._id, "preparing");
  await quiet();

  assert.equal(events.length, 1);
  assert.equal(events[0].orderId, String(order._id));
  assert.equal(events[0].status, "preparing");
});

test("a verified Paymob callback emits paid to the restaurant and the guest", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const order = await makeOrder("pending_payment", nile, nileTable, { paymobOrderId: "770001" });
  order.paymentAttempts.push({ reference: String(order._id), paymobOrderId: "770001" });
  await order.save();

  const staffSocket = await connected("/staff", { cookie: kitchen.cookie });
  const guest = await connected("/guest", {
    auth: { orderId: String(order._id), trackingToken: order.trackingToken }
  });
  const toStaff = nextUpdate(staffSocket);
  const toGuest = nextUpdate(guest);

  const body = fakeTransaction({ id: 880001, paymobOrderId: "770001", reference: String(order._id), amountPiastres: 2000 });
  const hmac = paymob.sign(paymob.callbackHmacString(body.obj));
  const res = await request(app).post("/api/v1/payments/paymob/callback").query({ hmac }).send(body);
  assert.equal(res.status, 200);

  assert.equal((await toStaff).status, "paid");
  assert.equal((await toGuest).status, "paid");
});

test("a declined Paymob callback emits payment_failed to the guest", async () => {
  const order = await makeOrder("pending_payment", nile, nileTable, { paymobOrderId: "770002" });
  order.paymentAttempts.push({ reference: String(order._id), paymobOrderId: "770002" });
  await order.save();

  const guest = await connected("/guest", {
    auth: { orderId: String(order._id), trackingToken: order.trackingToken }
  });
  const toGuest = nextUpdate(guest);

  const body = fakeTransaction({
    id: 880002, paymobOrderId: "770002", reference: String(order._id), amountPiastres: 2000, success: false
  });
  const hmac = paymob.sign(paymob.callbackHmacString(body.obj));
  await request(app).post("/api/v1/payments/paymob/callback").query({ hmac }).send(body);

  assert.equal((await toGuest).status, "payment_failed");
});

test("orderUpdated ignores statuses that aren't live events", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const socket = await connected("/staff", { cookie: kitchen.cookie });
  const events = collect(socket);
  const order = await makeOrder("pending_payment");

  live.orderUpdated(order);
  await quiet();
  assert.deepEqual(events, []);
});

test("the expire-orders job emits expired to the restaurant and the guest", async () => {
  const kitchen = await loginAs("kitchen@nile.test");
  const order = await makeOrder("pending_payment");
  // Last touched long ago; the job runs on a clock 3 hours later, so only this order is stale.
  const longAgo = new Date("2020-01-01T10:00:00Z");
  await Order.collection.updateOne({ _id: order._id }, { $set: { updatedAt: longAgo } });

  const staffSocket = await connected("/staff", { cookie: kitchen.cookie });
  const guest = await connected("/guest", {
    auth: { orderId: String(order._id), trackingToken: order.trackingToken }
  });
  const toStaff = nextUpdate(staffSocket);
  const toGuest = nextUpdate(guest);

  const { expired } = await expireOrders({ now: new Date("2020-01-01T13:00:00Z"), log: () => {} });
  assert.equal(expired, 1);
  const guestEvent = await toGuest;
  assert.equal(guestEvent.orderId, String(order._id));
  assert.equal(guestEvent.status, "expired");
  assert.equal((await toStaff).status, "expired");
});

test("the subscriptions job tells only that restaurant's staff", async () => {
  const nileKitchen = await loginAs("kitchen@nile.test");
  const grillKitchen = await loginAs("kitchen@grill.test");
  const nileSocket = await connected("/staff", { cookie: nileKitchen.cookie });
  const grillSocket = await connected("/staff", { cookie: grillKitchen.cookie });
  const grillEvents = [];
  grillSocket.on("subscription:updated", (event) => grillEvents.push(event));

  const now = new Date("2020-02-01T00:00:00Z");
  await Subscription.create({ restaurantId: nile._id, status: "active", currentPeriodEnd: new Date("2020-01-31T00:00:00Z") });
  await Subscription.create({ restaurantId: grill._id, status: "active", currentPeriodEnd: new Date("2020-03-01T00:00:00Z") });

  const arriving = new Promise((resolve) => nileSocket.once("subscription:updated", resolve));
  await checkSubscriptions({ now, log: () => {} });

  const event = await arriving;
  assert.deepEqual(Object.keys(event).sort(), ["at", "status"]);
  assert.equal(event.status, "past_due");
  await quiet();
  assert.deepEqual(grillEvents, []);
});
