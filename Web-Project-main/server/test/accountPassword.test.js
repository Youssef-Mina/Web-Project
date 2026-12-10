// npm test — PUT /api/v1/auth/me/password: any logged-in staff member changes their own password.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const Restaurant = require("../src/models/Restaurant");
const User = require("../src/models/User");

const OLD = "old-password-1";
const NEW = "new-password-2";
let mongo;
let nile;

async function makeUser(email, role) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId: role === "platform_admin" ? null : nile._id });
  user.password = OLD;
  return user.save();
}

async function loginAs(email, password = OLD) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return { agent, cookie: res.headers["set-cookie"][0].split(";")[0] };
}

const changePassword = (agent, body) => agent.put("/api/v1/auth/me/password").send(body);
const meWith = (cookie) => request(app).get("/api/v1/auth/me").set("Cookie", cookie);

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await User.init();
  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("without a session -> 401", async () => {
  const res = await request(app).put("/api/v1/auth/me/password").send({ currentPassword: OLD, newPassword: NEW });
  assert.equal(res.status, 401);
});

test("bad input -> 400 and the password is unchanged", async () => {
  await makeUser("checks@nile.test", "waiter");
  const { agent, cookie } = await loginAs("checks@nile.test");

  const cases = [
    [{}, /required/],
    [{ currentPassword: OLD, newPassword: 12345678 }, /required/],
    [{ currentPassword: OLD, newPassword: "short-7" }, /8-72/],
    [{ currentPassword: OLD, newPassword: "x".repeat(73) }, /8-72/],
    [{ currentPassword: "wrong-password", newPassword: NEW }, /Current password is wrong/],
    [{ currentPassword: OLD, newPassword: OLD }, /different/]
  ];
  for (const [body, message] of cases) {
    const res = await changePassword(agent, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.match(res.body.error, message);
  }

  // Still logged in (a wrong current password is not a 401), old password still works
  assert.equal((await meWith(cookie)).status, 200);
  await loginAs("checks@nile.test", OLD);
});

for (const role of ["waiter", "kitchen", "manager", "platform_admin"]) {
  test(`${role}: changing the password keeps this session and ends the others`, async () => {
    const email = `${role}@account.test`;
    await makeUser(email, role);
    const other = await loginAs(email); // e.g. a forgotten tablet
    const { agent, cookie: oldCookie } = await loginAs(email);

    const res = await changePassword(agent, { currentPassword: OLD, newPassword: NEW });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.email, email);
    assert.equal(res.body.user.passwordHash, undefined);
    assert.ok(res.headers["set-cookie"]?.[0].startsWith("token="), "a fresh cookie is issued");

    assert.equal((await agent.get("/api/v1/auth/me")).status, 200, "this session continues");
    assert.equal((await meWith(oldCookie)).status, 401, "the cookie from before is dead");
    assert.equal((await other.agent.get("/api/v1/auth/me")).status, 401, "other sessions are logged out");

    const user = await User.findOne({ email });
    assert.equal(user.tokenVersion, 1);
    assert.equal((await request(app).post("/api/v1/auth/login").send({ email, password: OLD })).status, 401);
    await loginAs(email, NEW);
  });
}
