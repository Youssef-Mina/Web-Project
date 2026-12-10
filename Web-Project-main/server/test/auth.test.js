// npm test  (node:test, no database needed)
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const User = require("../src/models/User");

let server;
let base;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const staff = (extra = {}) => {
  const u = new User({
    name: "Test Waiter",
    email: "  Waiter@Example.TEST ",
    role: "waiter",
    restaurantId: new mongoose.Types.ObjectId(),
    ...extra
  });
  u.password = "long-enough-1";
  return u;
};

test("User lowercases email and validates a normal staff account", async () => {
  const u = staff();
  await u.validate();
  assert.equal(u.email, "waiter@example.test");
});

test("User JSON never contains passwordHash", () => {
  const u = staff();
  u.passwordHash = "$2b$12$abcdefghijklmnopqrstuv";
  const json = JSON.parse(JSON.stringify(u));
  assert.equal(json.passwordHash, undefined);
  assert.equal(json.email, "waiter@example.test");
});

test("staff without restaurantId is rejected", async () => {
  await assert.rejects(staff({ restaurantId: null }).validate(), /restaurantId is required/);
});

test("platform_admin with a restaurantId is rejected", async () => {
  await assert.rejects(staff({ role: "platform_admin" }).validate(), /must not belong/);
});

test("short password is rejected", async () => {
  const u = staff();
  u.password = "short";
  await assert.rejects(u.validate(), /password must be/);
});

test("GET /api/v1/auth/me without a cookie -> 401", async () => {
  const res = await fetch(`${base}/api/v1/auth/me`);
  assert.equal(res.status, 401);
  assert.ok((await res.json()).error);
});

test("GET /api/v1/auth/me with a forged cookie -> 401", async () => {
  const res = await fetch(`${base}/api/v1/auth/me`, { headers: { cookie: "token=not.a.jwt" } });
  assert.equal(res.status, 401);
});

test("POST /api/v1/auth/login without fields -> 400", async () => {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(res.status, 400);
});

test("POST /api/v1/auth/login is rate-limited after 10 failed attempts -> 429", async () => {
  const tryLogin = () => fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  // One failed attempt was already made by the 400 test above
  for (let i = 0; i < 9; i++) await tryLogin();
  const res = await tryLogin();
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /Too many login attempts/);
});

test("POST /api/v1/auth/logout clears the cookie", async () => {
  const res = await fetch(`${base}/api/v1/auth/logout`, { method: "POST" });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie"), /token=;.*HttpOnly.*SameSite=Lax/i);
});
