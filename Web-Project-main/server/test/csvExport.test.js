// npm test — CSV export: same filters as the Orders page, manager isolation, formula injection,
// Excel BOM, EGP money, 10,000-row cap.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const { cell, egp, BOM } = require("../src/services/csv");
const Restaurant = require("../src/models/Restaurant");
const Subscription = require("../src/models/Subscription");
const Table = require("../src/models/Table");
const Order = require("../src/models/Order");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo, nile, grill, manager, admin, kitchen, n = 0;
const tables = new Map();

const loginAs = async (email) => {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200);
  return agent;
};
async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `Test ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}
async function makeOrder(restaurant, { code, status = "served", total = 7050, note = "", item = "Tea", createdAt = new Date() } = {}) {
  n += 1;
  return Order.create({
    restaurantId: restaurant._id, tableId: tables.get(String(restaurant._id))._id, tableNumber: "7",
    shortCode: code, items: [{ menuItemId: new mongoose.Types.ObjectId(), name: item, unitPricePiastres: total, qty: 1, lineTotalPiastres: total }],
    totalPiastres: total, status, note, clientRequestId: `csv-${n}`, paidAt: createdAt, createdAt
  });
}
// supertest gives text for text/csv
const csv = (res) => res.text;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  for (const r of [nile, grill]) tables.set(String(r._id), await Table.create({ restaurantId: r._id, number: "7" }));
  await Subscription.startTrial(nile._id);
  await makeUser("manager@nile.test", "manager", nile._id);
  await makeUser("kitchen@nile.test", "kitchen", nile._id);
  await makeUser("admin@x.test", "platform_admin");
  manager = await loginAs("manager@nile.test");
  kitchen = await loginAs("kitchen@nile.test");
  admin = await loginAs("admin@x.test");

  await makeOrder(nile, { code: "AAAA", total: 7050 });
  await makeOrder(nile, { code: "BBBB", status: "refunded", total: 100 });
  await makeOrder(nile, { code: "CCCC", note: '=HYPERLINK("http://evil.test","click")' });
  await makeOrder(nile, { code: "DDDD", note: "table by the window, please\nthanks" });
  await makeOrder(grill, { code: "ZZZZ", total: 99900 });
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("cell: formula starters get a quote prefix; commas, quotes and newlines are quoted", () => {
  for (const bad of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) {
    assert.ok(cell(bad).replace(/^"/, "").startsWith("'"), `${JSON.stringify(bad)} -> ${cell(bad)}`);
  }
  assert.equal(cell("=1+1"), "'=1+1");
  assert.equal(cell("plain"), "plain");
  assert.equal(cell("a,b"), '"a,b"');
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell("two\nlines"), '"two\nlines"');
  assert.equal(cell(null), "");
});

test("egp: whole piastres to EGP text, no floats", () => {
  assert.equal(egp(7050), "70.50");
  assert.equal(egp(100), "1.00");
  assert.equal(egp(5), "0.05");
  assert.equal(egp(0), "0.00");
});

test("manager export: CSV headers, BOM, plain-English columns, EGP money, only own restaurant", async () => {
  const res = await manager.get("/api/v1/manager/orders/export.csv");
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"], /^text\/csv; charset=utf-8/);
  assert.match(res.headers["content-disposition"], /^attachment; filename="orders-\d{4}-\d{2}-\d{2}\.csv"$/);
  const text = csv(res);
  assert.equal(text.codePointAt(0), 0xfeff, "starts with a BOM");
  const lines = text.slice(BOM.length).split("\r\n");
  assert.equal(lines[0], "Order code,Placed (Cairo time),Table,Status,Items,Note,Total (EGP),Paid (Cairo time)");
  assert.match(text, /AAAA,.*,7,Served,1x Tea,,70\.50,/);
  assert.match(text, /BBBB,.*,Refunded,.*,1\.00,/);
  assert.ok(!text.includes("ZZZZ"), "another restaurant's order never appears");
  assert.ok(!text.includes("Cairo Grill"));
});

test("manager isolation: ?restaurantId of another restaurant is ignored", async () => {
  const res = await manager.get("/api/v1/manager/orders/export.csv").query({ restaurantId: String(grill._id) });
  assert.equal(res.status, 200);
  assert.ok(!csv(res).includes("ZZZZ"));
  assert.ok(csv(res).includes("AAAA"));
});

test("only managers (and admins on their own route) can export", async () => {
  assert.equal((await kitchen.get("/api/v1/manager/orders/export.csv")).status, 403);
  assert.equal((await request(app).get("/api/v1/manager/orders/export.csv")).status, 401);
  assert.equal((await manager.get("/api/v1/admin/orders/export.csv")).status, 403);
  assert.equal((await manager.get("/api/v1/admin/restaurants/export.csv")).status, 403);
});

test("same filters as the page: status, search code and sort", async () => {
  const refunded = csv(await manager.get("/api/v1/manager/orders/export.csv").query({ status: "refunded" }));
  assert.ok(refunded.includes("BBBB") && !refunded.includes("AAAA"));
  const byCode = csv(await manager.get("/api/v1/manager/orders/export.csv").query({ q: "cc" }));
  assert.ok(byCode.includes("CCCC") && !byCode.includes("AAAA"));
  const byTotal = csv(await manager.get("/api/v1/manager/orders/export.csv").query({ minTotal: "50" }));
  assert.ok(byTotal.includes("AAAA") && !byTotal.includes("BBBB"));
  // page and limit come with the page's filters and are ignored: every match is in the file
  const paged = csv(await manager.get("/api/v1/manager/orders/export.csv").query({ page: "2", limit: "1" }));
  assert.ok(paged.includes("AAAA") && paged.includes("DDDD"));
});

test("bad filters are a 400 JSON error, not a broken file", async () => {
  const res = await manager.get("/api/v1/manager/orders/export.csv").query({ status: "nope" });
  assert.equal(res.status, 400);
  assert.ok(res.body.error);
  assert.equal((await manager.get("/api/v1/manager/orders/export.csv").query({ "status[$ne]": "x" })).status, 400);
  assert.equal((await manager.get("/api/v1/manager/orders/export.csv").query({ bogus: "1" })).status, 400);
});

test("formula injection: a guest note starting with = is written as text; quoted fields stay one cell", async () => {
  const text = csv(await manager.get("/api/v1/manager/orders/export.csv"));
  assert.ok(text.includes(`"'=HYPERLINK(""http://evil.test"",""click"")"`), text);
  assert.ok(!/,=HYPERLINK/.test(text) && !/,"=HYPERLINK/.test(text));
  assert.ok(text.includes('"table by the window, please\nthanks"'));
});

test("formula injection in a menu item name and restaurant name is neutralised too", async () => {
  await makeOrder(nile, { code: "EEEE", item: "+cmd|' /C calc'!A0" });
  const text = csv(await manager.get("/api/v1/manager/orders/export.csv"));
  assert.ok(text.includes(",1x +cmd|"), "an item name inside a longer cell starts with a digit, so it is not a formula");
  const evil = await Restaurant.create({ name: "=EVIL()", slug: "evil" });
  tables.set(String(evil._id), await Table.create({ restaurantId: evil._id, number: "7" }));
  await makeOrder(evil, { code: "FFFF" });
  const adminText = csv(await admin.get("/api/v1/admin/orders/export.csv"));
  assert.ok(adminText.includes("'=EVIL()"), "restaurant name cell is prefixed");
  assert.ok(!/(^|\r\n)=EVIL/.test(adminText));
});

test("admin export: every restaurant, a Restaurant column, optional restaurantId filter", async () => {
  const all = csv(await admin.get("/api/v1/admin/orders/export.csv"));
  assert.ok(all.slice(1).startsWith("Restaurant,Order code,"));
  assert.ok(all.includes("Nile Café,AAAA") && all.includes("Cairo Grill,ZZZZ"));
  const one = csv(await admin.get("/api/v1/admin/orders/export.csv").query({ restaurantId: String(grill._id) }));
  assert.ok(one.includes("ZZZZ") && !one.includes("AAAA"));
});

test("admin restaurants export: status filter and search", async () => {
  const all = csv(await admin.get("/api/v1/admin/restaurants/export.csv"));
  assert.ok(all.slice(1).startsWith("Restaurant,Slug,Status,Plan,Monthly price (EGP),Subscription,Next renewal"));
  assert.ok(all.includes("Nile Café,nile-cafe,Live,starter,0.00,trial,"));
  await Restaurant.updateOne({ _id: grill._id }, { status: "suspended" });
  const suspended = csv(await admin.get("/api/v1/admin/restaurants/export.csv").query({ status: "Suspended" }));
  assert.ok(suspended.includes("Cairo Grill") && !suspended.includes("Nile Café"));
  const search = csv(await admin.get("/api/v1/admin/restaurants/export.csv").query({ q: "nile" }));
  assert.ok(search.includes("Nile") && !search.includes("Cairo Grill"));
  assert.equal((await admin.get("/api/v1/admin/restaurants/export.csv").query({ status: "Paused" })).status, 400);
});

test("at most 10,000 rows; the header says when it was cut", async () => {
  const big = await Restaurant.create({ name: "Big", slug: "big" });
  const table = await Table.create({ restaurantId: big._id, number: "1" });
  await makeUser("manager@big.test", "manager", big._id);
  const bigManager = await loginAs("manager@big.test");
  const docs = [];
  for (let i = 0; i < 10005; i++) {
    docs.push({
      restaurantId: big._id, tableId: table._id, tableNumber: "1", shortCode: "AB" + "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[i % 32] + "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(i / 32) % 32], day: `2020-${String(1 + Math.floor(i / 1024)).padStart(2, "0")}-01`,
      items: [{ menuItemId: new mongoose.Types.ObjectId(), name: "T", unitPricePiastres: 100, qty: 1, lineTotalPiastres: 100 }],
      totalPiastres: 100, status: "served", trackingToken: `tok-${i}-${"x".repeat(20)}`, clientRequestId: `big-${i}`
    });
  }
  await Order.collection.insertMany(docs.map((d) => ({ ...d, createdAt: new Date(), updatedAt: new Date() })));
  const res = await bigManager.get("/api/v1/manager/orders/export.csv");
  assert.equal(res.status, 200);
  assert.equal(res.headers["x-export-truncated"], "true");
  assert.equal(csv(res).split("\r\n").filter(Boolean).length, 10001); // header + 10,000
  assert.equal((await manager.get("/api/v1/manager/orders/export.csv")).headers["x-export-truncated"], undefined);
});
