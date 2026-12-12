// npm test — M7.2b: non-GET /api requests from a foreign browser Origin are refused (CSRF defence).
// No database needed: POST /api/v1/auth/logout touches no data.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PUBLIC_BASE_URL = "https://menu.example.test/";
process.env.PUBLIC_API_URL = "https://api.example.test";
delete process.env.PAYMOB_HMAC_SECRET;

const app = require("../src/app");

const logout = (origin) => {
  const req = request(app).post("/api/v1/auth/logout");
  return origin ? req.set("Origin", origin) : req;
};

test("a write from a foreign origin -> 403 with the usual error shape", async () => {
  const res = await logout("https://evil.example");
  assert.equal(res.status, 403);
  assert.deepEqual(res.body, { error: "Request from an unknown origin" });
});

test("Origin: null (sandboxed page, privacy redirect) -> 403", async () => {
  assert.equal((await logout("null")).status, 403);
});

test("every write method is checked, even on routes that don't exist", async () => {
  for (const method of ["put", "patch", "delete"]) {
    const res = await request(app)[method]("/api/v1/staff/orders/x/status").set("Origin", "https://evil.example");
    assert.equal(res.status, 403, method);
  }
});

test("PUBLIC_BASE_URL and PUBLIC_API_URL origins are allowed", async () => {
  assert.equal((await logout("https://menu.example.test")).status, 200);
  assert.equal((await logout("https://api.example.test")).status, 200);
});

test("look-alike origins are refused", async () => {
  for (const origin of ["http://menu.example.test", "https://menu.example.test.evil.example", "https://menu.example.test:8443"]) {
    assert.equal((await logout(origin)).status, 403, origin);
  }
});

test("no Origin header (server-to-server, curl) is allowed", async () => {
  assert.equal((await logout()).status, 200);
});

test("the page's own origin is allowed (laptop on localhost while PUBLIC_BASE_URL is the LAN address)", async () => {
  const res = await request(app).post("/api/v1/auth/logout")
    .set("Host", "localhost:3000").set("Origin", "http://localhost:3000");
  assert.equal(res.status, 200);
});

test("the Angular dev server is allowed only outside production", async () => {
  assert.equal((await logout("http://localhost:4200")).status, 200);
  process.env.NODE_ENV = "production";
  try {
    assert.equal((await logout("http://localhost:4200")).status, 403);
  } finally {
    delete process.env.NODE_ENV;
  }
});

test("GET requests are not blocked by Origin", async () => {
  const res = await request(app).get("/api/v1/health").set("Origin", "https://evil.example");
  assert.equal(res.status, 200);
});

test("Paymob callback: no Origin reaches the HMAC check; a browser from elsewhere is refused", async () => {
  const paymob = await request(app).post("/api/v1/payments/paymob/callback").query({ hmac: "bad" }).send({ obj: {} });
  assert.equal(paymob.status, 401); // got past the origin check to the HMAC check

  const browser = await request(app).post("/api/v1/payments/paymob/callback")
    .set("Origin", "https://evil.example").query({ hmac: "bad" }).send({ obj: {} });
  assert.equal(browser.status, 403);
});
