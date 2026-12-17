// npm test — M7.2 security pass. No database needed: every request here is refused
// before a query runs (bad token, bad HMAC), and that still counts toward the limits.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PUBLIC_BASE_URL = "https://menu.example.test";
delete process.env.PAYMOB_HMAC_SECRET;

const app = require("../src/app");
const errorHandler = require("../src/middleware/errorHandler");
const { checkEnv, REQUIRED } = require("../src/config/env");

const GOOD_ENV = {
  MONGO_URI: "mongodb://localhost/x",
  JWT_SECRET: "x".repeat(32),
  PUBLIC_BASE_URL: "https://menu.example.test",
  PUBLIC_API_URL: "https://api.example.test",
  PAYMOB_SECRET_KEY: "sk",
  PAYMOB_PUBLIC_KEY: "pk",
  PAYMOB_HMAC_SECRET: "hmac",
  PAYMOB_CARD_INTEGRATION_ID: "123"
};

test("helmet headers and a CSP that only allows our own scripts", async () => {
  const res = await request(app).get("/api/v1/health");
  const csp = res.headers["content-security-policy"];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /font-src 'self' https:\/\/fonts\.gstatic\.com/);
  assert.match(csp, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /form-action 'self' https:\/\/accept\.paymob\.com https:\/\/eg\.checkout\.paymob\.com/);
  assert.doesNotMatch(csp, /upgrade-insecure-requests/); // not in development (LAN demo is http)
  assert.equal(res.headers["x-content-type-options"], "nosniff");
  assert.equal(res.headers["x-powered-by"], undefined);
});

test("CORS: our own origin is allowed with credentials, any other origin gets no CORS headers", async () => {
  const own = await request(app).get("/api/v1/health").set("Origin", "https://menu.example.test");
  assert.equal(own.headers["access-control-allow-origin"], "https://menu.example.test");
  assert.equal(own.headers["access-control-allow-credentials"], "true");

  const evil = await request(app).get("/api/v1/health").set("Origin", "https://evil.example");
  assert.equal(evil.headers["access-control-allow-origin"], undefined);

  const preflight = await request(app).options("/api/v1/public/orders")
    .set("Origin", "https://evil.example").set("Access-Control-Request-Method", "POST");
  assert.equal(preflight.headers["access-control-allow-origin"], undefined);
});

test("JSON bodies over 20kb -> 413 with a clean message", async () => {
  const res = await request(app).post("/api/v1/auth/login")
    .set("Content-Type", "application/json")
    .send(JSON.stringify({ email: "a@b.c", password: "x".repeat(25 * 1024) }));
  assert.equal(res.status, 413);
  assert.deepEqual(res.body, { error: "Request body is too large" });
});

test("server errors never include the message or stack trace", () => {
  const original = console.error;
  console.error = () => {};
  try {
    let sent;
    const res = {
      headersSent: false,
      status(code) { this.code = code; return this; },
      json(body) { sent = body; return this; }
    };
    errorHandler(new Error("secret internal detail at /srv/app.js:12"), {}, res, () => {});
    assert.equal(res.code, 500);
    assert.deepEqual(sent, { error: "Server error" });
  } finally {
    console.error = original;
  }
});

test("POST /api/v1/public/orders: 20 per address and table per 15 minutes, then 429", async () => {
  const body = { qrToken: "a".repeat(5) }; // invalid -> 400, still counted
  for (let i = 0; i < 20; i++) {
    assert.equal((await request(app).post("/api/v1/public/orders").send(body)).status, 400);
  }
  const blocked = await request(app).post("/api/v1/public/orders").send(body);
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Too many requests/);

  // Another table from the same address is still fine
  const other = await request(app).post("/api/v1/public/orders").send({ qrToken: "b".repeat(5) });
  assert.equal(other.status, 400);
});

test("POST /api/v1/public/orders/:id/pay: 10 per address and order, then 429", async () => {
  const url = "/api/v1/public/orders/aaaaaaaaaaaaaaaaaaaaaaaa/pay";
  for (let i = 0; i < 10; i++) {
    assert.equal((await request(app).post(url).send({})).status, 400);
  }
  assert.equal((await request(app).post(url).send({})).status, 429);
});

test("Paymob callback: 60 rejected calls per address, then 429", async () => {
  for (let i = 0; i < 60; i++) {
    const res = await request(app).post("/api/v1/payments/paymob/callback").query({ hmac: "bad" }).send({ obj: {} });
    assert.equal(res.status, 401);
  }
  const blocked = await request(app).post("/api/v1/payments/paymob/callback").query({ hmac: "bad" }).send({ obj: {} });
  assert.equal(blocked.status, 429);
});

test("checkEnv: a complete .env passes", () => {
  assert.deepEqual(checkEnv(GOOD_ENV), []);
});

test("checkEnv lists every missing variable by name, never by value", () => {
  const problems = checkEnv({});
  assert.equal(problems.length, 1);
  for (const name of REQUIRED) assert.match(problems[0], new RegExp(name));

  const partial = checkEnv({ ...GOOD_ENV, PAYMOB_HMAC_SECRET: "  ", JWT_SECRET: "short" });
  assert.ok(partial.includes("Missing: PAYMOB_HMAC_SECRET"));
  assert.ok(partial.includes("JWT_SECRET must be at least 32 characters"));
  assert.ok(!partial.join(" ").includes("short"));
});

test("checkEnv in production requires https URLs", () => {
  const problems = checkEnv({ ...GOOD_ENV, NODE_ENV: "production", PUBLIC_BASE_URL: "http://192.168.1.10:3000" });
  assert.deepEqual(problems, ["PUBLIC_BASE_URL must use https in production"]);
});
