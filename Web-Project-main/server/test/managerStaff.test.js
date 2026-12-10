// npm test — /api/v1/manager/staff: a manager runs their own kitchen and waiter accounts.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const Restaurant = require("../src/models/Restaurant");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo;
let nile, me, otherManager, grillWaiter;
let manager;
let n = 0;

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

function login(email, password = PASSWORD) {
  return request(app).post("/api/v1/auth/login").send({ email, password });
}

async function loginAs(email) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return agent;
}

async function newStaff(role = "waiter") {
  n += 1;
  const res = await manager.post("/api/v1/manager/staff").send({
    name: `Staff ${n}`, email: `staff${n}@nile.test`, password: PASSWORD, role
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.user;
}

function assertNoSecrets(user) {
  assert.equal(user.passwordHash, undefined);
  assert.equal(user.password, undefined);
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  const grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });

  me = await makeUser("manager@nile.test", "manager", nile._id);
  otherManager = await makeUser("manager2@nile.test", "manager", nile._id);
  await makeUser("kitchen@nile.test", "kitchen", nile._id);
  grillWaiter = await makeUser("waiter@grill.test", "waiter", grill._id);
  manager = await loginAs("manager@nile.test");
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("create kitchen and waiter accounts; they can log in; no password hash returned", async () => {
  const res = await manager.post("/api/v1/manager/staff").send({
    name: "Mona", email: "Mona@Nile.test", password: "kitchen-pass-1", role: "kitchen",
    restaurantId: String(grillWaiter.restaurantId)
  });
  assert.equal(res.status, 201);
  const user = res.body.user;
  assert.equal(user.name, "Mona");
  assert.equal(user.email, "mona@nile.test");
  assert.equal(user.role, "kitchen");
  assert.equal(user.active, true);
  assert.equal(user.restaurantId, String(nile._id), "body restaurantId ignored");
  assertNoSecrets(user);

  assert.equal((await login("mona@nile.test", "kitchen-pass-1")).status, 200);

  const waiter = await newStaff("waiter");
  assert.equal(waiter.role, "waiter");
});

test("list: this restaurant's staff only, never a password hash", async () => {
  await newStaff();
  const res = await manager.get("/api/v1/manager/staff");
  assert.equal(res.status, 200);
  assert.ok(res.body.users.length >= 3);
  assert.ok(res.body.users.every((u) => u.restaurantId === String(nile._id)));
  assert.ok(!res.body.users.some((u) => u._id === String(grillWaiter._id)));
  res.body.users.forEach(assertNoSecrets);
  assert.doesNotMatch(res.text, /passwordHash|\$2[aby]\$/);
});

test("manager can't create a manager or platform_admin -> 403, nothing saved", async () => {
  for (const role of ["manager", "platform_admin"]) {
    const res = await manager.post("/api/v1/manager/staff").send({
      name: "Boss", email: `boss-${role}@nile.test`, password: PASSWORD, role
    });
    assert.equal(res.status, 403, role);
    assert.equal(await User.countDocuments({ email: `boss-${role}@nile.test` }), 0);
  }
});

test("create: bad input -> 400, duplicate email -> 409", async () => {
  const good = { name: "Sara", email: "sara@nile.test", password: PASSWORD, role: "waiter" };
  const cases = [
    { ...good, name: "" },
    { ...good, name: 5 },
    { ...good, email: "not-an-email" },
    { ...good, email: undefined },
    { ...good, password: "short" },
    { ...good, password: undefined },
    { ...good, password: 12345678 },
    { ...good, role: "chef" },
    { ...good, role: undefined }
  ];
  for (const body of cases) {
    const res = await manager.post("/api/v1/manager/staff").send(body);
    assert.equal(res.status, 400, `accepted ${JSON.stringify(body)}`);
  }

  assert.equal((await manager.post("/api/v1/manager/staff").send(good)).status, 201);
  const dup = await manager.post("/api/v1/manager/staff").send({ ...good, email: "SARA@nile.test" });
  assert.equal(dup.status, 409);
});

test("reset a password: the old one stops working, the new one works", async () => {
  const staff = await newStaff();
  const res = await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({ password: "brand-new-pass" });
  assert.equal(res.status, 200);
  assertNoSecrets(res.body.user);
  assert.equal((await login(staff.email)).status, 401);
  assert.equal((await login(staff.email, "brand-new-pass")).status, 200);

  const short = await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({ password: "short" });
  assert.equal(short.status, 400);
});

test("deactivate: login and existing session stop working; reactivate works", async () => {
  const staff = await newStaff("kitchen");
  const session = await loginAs(staff.email);
  assert.equal((await session.get("/api/v1/staff/orders")).status, 200);

  const off = await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({ active: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.user.active, false);
  assert.equal((await session.get("/api/v1/staff/orders")).status, 401);
  assert.equal((await login(staff.email)).status, 401);

  const on = await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({ active: true });
  assert.equal(on.body.user.active, true);
  assert.equal((await login(staff.email)).status, 200);
});

test("switch kitchen <-> waiter and rename; never to manager or platform_admin", async () => {
  const staff = await newStaff("waiter");
  const res = await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({ role: "kitchen", name: "New name" });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.role, "kitchen");
  assert.equal(res.body.user.name, "New name");

  for (const role of ["manager", "platform_admin"]) {
    const up = await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({ role });
    assert.equal(up.status, 403, role);
  }
  assert.equal((await User.findById(staff._id)).role, "kitchen");

  assert.equal((await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({ role: "chef" })).status, 400);
  assert.equal((await manager.patch(`/api/v1/manager/staff/${staff._id}`).send({})).status, 400);
});

test("can't deactivate yourself or change another manager -> 403", async () => {
  const self = await manager.patch(`/api/v1/manager/staff/${me._id}`).send({ active: false });
  assert.equal(self.status, 403);
  assert.equal((await User.findById(me._id)).active, true);

  for (const body of [{ active: false }, { password: "taken-over-pass" }, { role: "waiter" }]) {
    const res = await manager.patch(`/api/v1/manager/staff/${otherManager._id}`).send(body);
    assert.equal(res.status, 403, JSON.stringify(body));
  }
  const saved = await User.findById(otherManager._id);
  assert.equal(saved.active, true);
  assert.equal(saved.role, "manager");
  assert.equal((await login("manager2@nile.test")).status, 200);
});

test("another restaurant's user -> 404, untouched; bad id -> 404", async () => {
  for (const body of [{ active: false }, { password: "taken-over-pass" }, { name: "Hacked" }]) {
    const res = await manager.patch(`/api/v1/manager/staff/${grillWaiter._id}`).send(body);
    assert.equal(res.status, 404, JSON.stringify(body));
  }
  const saved = await User.findById(grillWaiter._id);
  assert.equal(saved.active, true);
  assert.equal(saved.name, "Test waiter");
  assert.equal((await login("waiter@grill.test")).status, 200);

  assert.equal((await manager.patch("/api/v1/manager/staff/not-an-id").send({ name: "X" })).status, 404);
});

test("kitchen and waiter -> 403; no cookie -> 401", async () => {
  const staff = await newStaff("waiter");
  const calls = [
    (a) => a.get("/api/v1/manager/staff"),
    (a) => a.post("/api/v1/manager/staff").send({ name: "Xx", email: "x@nile.test", password: PASSWORD, role: "waiter" }),
    (a) => a.patch(`/api/v1/manager/staff/${staff._id}`).send({ active: false })
  ];
  const kitchen = await loginAs("kitchen@nile.test");
  const waiter = await loginAs(staff.email);
  for (const agent of [kitchen, waiter]) {
    for (const call of calls) {
      assert.equal((await call(agent)).status, 403);
    }
  }
  for (const call of calls) {
    assert.equal((await call(request(app))).status, 401);
  }
  assert.equal(await User.countDocuments({ email: "x@nile.test" }), 0);
  assert.equal((await User.findById(staff._id)).active, true);
});
