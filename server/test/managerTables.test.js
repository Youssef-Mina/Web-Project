// npm test — /api/v1/manager/tables: manager only, scoped to req.user's restaurant.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PUBLIC_BASE_URL = "http://guest.example.test/";

const app = require("../src/app");
const { qrPng } = require("../src/services/qr");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo;
let nile, grillTable;
let manager;

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

async function loginAs(email) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return agent;
}

async function newTable(number) {
  const res = await manager.post("/api/v1/manager/tables").send({ number });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.table;
}

// Collects a binary response body as a Buffer
const binary = (req) => req.buffer(true).parse((res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
});

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  const grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  grillTable = await Table.create({ restaurantId: grill._id, number: "7" });

  await makeUser("manager@nile.test", "manager", nile._id);
  await makeUser("kitchen@nile.test", "kitchen", nile._id);
  await makeUser("waiter@nile.test", "waiter", nile._id);
  manager = await loginAs("manager@nile.test");
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("create, list, rename, deactivate a table (body restaurantId ignored)", async () => {
  const created = await manager
    .post("/api/v1/manager/tables")
    .send({ number: " 12A ", restaurantId: String(grillTable.restaurantId) });
  assert.equal(created.status, 201);
  const table = created.body.table;
  assert.equal(table.number, "12A");
  assert.equal(table.active, true);
  assert.equal(table.restaurantId, String(nile._id));
  assert.match(table.qrToken, /^[A-Za-z0-9_-]{16,64}$/);

  const list = await manager.get("/api/v1/manager/tables");
  assert.equal(list.status, 200);
  assert.ok(list.body.tables.some((t) => t._id === table._id));
  assert.ok(list.body.tables.every((t) => t.restaurantId === String(nile._id)));

  const renamed = await manager.patch(`/api/v1/manager/tables/${table._id}`).send({ number: "Terrace 1" });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.table.number, "Terrace 1");
  assert.equal(renamed.body.table.qrToken, table.qrToken, "renaming keeps the printed QR working");

  const off = await manager.patch(`/api/v1/manager/tables/${table._id}`).send({ active: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.table.active, false);
  const menu = await request(app).get(`/api/v1/public/tables/${table.qrToken}`);
  assert.equal(menu.status, 404, "inactive table's QR stops working");
});

test("duplicate table number in the same restaurant -> 409 (create and rename)", async () => {
  await newTable("20");
  const dup = await manager.post("/api/v1/manager/tables").send({ number: "20" });
  assert.equal(dup.status, 409);
  assert.equal(typeof dup.body.error, "string");

  const other = await newTable("21");
  const rename = await manager.patch(`/api/v1/manager/tables/${other._id}`).send({ number: "20" });
  assert.equal(rename.status, 409);
  assert.equal((await Table.findById(other._id)).number, "21");

  // Cairo Grill has a table 7; Nile Café can have one too
  const seven = await manager.post("/api/v1/manager/tables").send({ number: "7" });
  assert.equal(seven.status, 201);
});

test("the duplicate message names the table the same way the screens do", async () => {
  for (const [number, message] of [["70", "Table 70 already exists"], ["Roof 1", "Roof 1 already exists"]]) {
    await newTable(number);
    const dup = await manager.post("/api/v1/manager/tables").send({ number });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error, message);
  }
});

test("bad input -> 400", async () => {
  for (const body of [{}, { number: "" }, { number: "   " }, { number: 7 }, { number: "x".repeat(11) }, { number: "8", active: "yes" }]) {
    const res = await manager.post("/api/v1/manager/tables").send(body);
    assert.equal(res.status, 400, `accepted ${JSON.stringify(body)}`);
  }
  const table = await newTable("30");
  const empty = await manager.patch(`/api/v1/manager/tables/${table._id}`).send({});
  assert.equal(empty.status, 400);
});

test("rotate-token: new token works, old QR gives 404 on the public menu", async () => {
  const table = await newTable("40");
  const oldToken = table.qrToken;
  assert.equal((await request(app).get(`/api/v1/public/tables/${oldToken}`)).status, 200);

  const res = await manager.post(`/api/v1/manager/tables/${table._id}/rotate-token`);
  assert.equal(res.status, 200);
  const newToken = res.body.table.qrToken;
  assert.notEqual(newToken, oldToken);

  assert.equal((await request(app).get(`/api/v1/public/tables/${oldToken}`)).status, 404);
  const fresh = await request(app).get(`/api/v1/public/tables/${newToken}`);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.body.table.number, "40");
});

test("qr.png is a PNG of PUBLIC_BASE_URL/t/<current token>, not cached", async () => {
  const table = await newTable("50");
  const res = await binary(manager.get(`/api/v1/manager/tables/${table._id}/qr.png`));
  assert.equal(res.status, 200);
  assert.equal(res.headers["content-type"], "image/png");
  assert.match(res.headers["cache-control"], /no-store/);
  assert.deepEqual(res.body, await qrPng(`http://guest.example.test/t/${table.qrToken}`));

  const rotated = await manager.post(`/api/v1/manager/tables/${table._id}/rotate-token`);
  const after = await binary(manager.get(`/api/v1/manager/tables/${table._id}/qr.png`));
  assert.deepEqual(after.body, await qrPng(`http://guest.example.test/t/${rotated.body.table.qrToken}`));
});

test("another restaurant's table -> 404 everywhere, untouched", async () => {
  const id = grillTable._id;
  const before = (await Table.findById(id)).qrToken;
  assert.equal((await manager.patch(`/api/v1/manager/tables/${id}`).send({ number: "99" })).status, 404);
  assert.equal((await manager.post(`/api/v1/manager/tables/${id}/rotate-token`)).status, 404);
  assert.equal((await manager.get(`/api/v1/manager/tables/${id}/qr.png`)).status, 404);
  assert.equal((await manager.patch("/api/v1/manager/tables/not-an-id").send({ number: "1" })).status, 404);

  const saved = await Table.findById(id);
  assert.equal(saved.number, "7");
  assert.equal(saved.qrToken, before);

  const list = await manager.get("/api/v1/manager/tables");
  assert.ok(!list.body.tables.some((t) => t._id === String(id)));
});

test("kitchen and waiter -> 403; no cookie -> 401", async () => {
  const table = await newTable("60");
  const calls = [
    (a) => a.get("/api/v1/manager/tables"),
    (a) => a.post("/api/v1/manager/tables").send({ number: "61" }),
    (a) => a.patch(`/api/v1/manager/tables/${table._id}`).send({ number: "62" }),
    (a) => a.post(`/api/v1/manager/tables/${table._id}/rotate-token`),
    (a) => a.get(`/api/v1/manager/tables/${table._id}/qr.png`)
  ];
  for (const email of ["kitchen@nile.test", "waiter@nile.test"]) {
    const agent = await loginAs(email);
    for (const call of calls) {
      assert.equal((await call(agent)).status, 403, email);
    }
  }
  for (const call of calls) {
    assert.equal((await call(request(app))).status, 401);
  }
  const saved = await Table.findById(table._id);
  assert.equal(saved.number, "60");
  assert.equal(saved.qrToken, table.qrToken);
});
