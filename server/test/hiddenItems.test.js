// npm test — hidden (active:false) vs sold out (isAvailable:false), and hidden categories.
// Guest menu: hidden items and hidden categories' items are left out; sold-out items stay, greyed.
// Ordering and paying: any of the three -> 409 ITEMS_UNAVAILABLE.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.PAYMOB_PUBLIC_KEY = "egy_pk_test_fake";

const app = require("../src/app");
const paymob = require("../src/services/paymob");
const Restaurant = require("../src/models/Restaurant");
const Table = require("../src/models/Table");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Order = require("../src/models/Order");

let mongo;
let table, drinks, desserts, tea, coffee, cake;
let paymobCalls;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const restaurant = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  table = await Table.create({ restaurantId: restaurant._id, number: "7" });
  drinks = await Category.create({ restaurantId: restaurant._id, name: "Drinks", sortOrder: 1 });
  desserts = await Category.create({ restaurantId: restaurant._id, name: "Desserts", sortOrder: 2 });
  const item = (categoryId, name, pricePiastres) =>
    MenuItem.create({ restaurantId: restaurant._id, categoryId, name, pricePiastres });
  tea = await item(drinks._id, "Tea", 1500);
  coffee = await item(drinks._id, "Coffee", 2500);
  cake = await item(desserts._id, "Cake", 4000);
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  await MenuItem.updateMany({}, { active: true, isAvailable: true });
  await Category.updateMany({}, { active: true });
  paymobCalls = 0;
  paymob.createPayment = async () => {
    paymobCalls += 1;
    return { paymobOrderId: "pm-1", clientSecret: "egy_csk_test_1", checkoutUrl: paymob.checkoutUrlFor("egy_csk_test_1") };
  };
});

const getMenu = () => request(app).get(`/api/v1/public/tables/${table.qrToken}`);

function placeOrder(menuItems) {
  return request(app).post("/api/v1/public/orders").send({
    qrToken: table.qrToken,
    clientRequestId: crypto.randomUUID(),
    items: menuItems.map((m) => ({ menuItemId: String(m._id), qty: 1 }))
  });
}

async function orderedThenPay(menuItems, hide) {
  const placed = await placeOrder(menuItems);
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  await hide();
  return request(app)
    .post(`/api/v1/public/orders/${placed.body.orderId}/pay`)
    .send({ trackingToken: placed.body.trackingToken });
}

function assertUnavailable(res, expected) {
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.code, "ITEMS_UNAVAILABLE");
  assert.deepEqual(
    res.body.items.map((i) => i.id).sort(),
    expected.map((m) => String(m._id)).sort()
  );
}

// ---- guest menu ----

test("menu: hidden item is left out, sold-out item stays with isAvailable:false", async () => {
  await MenuItem.updateOne({ _id: tea._id }, { active: false });
  await MenuItem.updateOne({ _id: coffee._id }, { isAvailable: false });

  const res = await getMenu();
  assert.equal(res.status, 200);
  const drinksMenu = res.body.menu.find((c) => c.name === "Drinks");
  assert.deepEqual(drinksMenu.items.map((i) => [i.name, i.isAvailable]), [["Coffee", false]]);
  assert.equal(drinksMenu.items[0].active, undefined, "active is not sent to guests");
});

test("menu: items in a hidden category are left out, and so is the category", async () => {
  await Category.updateOne({ _id: desserts._id }, { active: false });
  const res = await getMenu();
  assert.deepEqual(res.body.menu.map((c) => c.name), ["Drinks"]);
});

test("menu: a category whose items are all hidden disappears", async () => {
  await MenuItem.updateMany({ categoryId: drinks._id }, { active: false });
  const res = await getMenu();
  assert.deepEqual(res.body.menu.map((c) => c.name), ["Desserts"]);
});

test("menu: items saved before the active field existed still show", async () => {
  await MenuItem.collection.updateOne({ _id: tea._id }, { $unset: { active: "" } });
  const res = await getMenu();
  const names = res.body.menu.flatMap((c) => c.items.map((i) => i.name));
  assert.ok(names.includes("Tea"));
});

// ---- placing an order ----

test("order: hidden item -> 409 ITEMS_UNAVAILABLE, no order saved", async () => {
  await MenuItem.updateOne({ _id: tea._id }, { active: false });
  const before = await Order.countDocuments();
  assertUnavailable(await placeOrder([tea, coffee]), [tea]);
  assert.equal(await Order.countDocuments(), before);
});

test("order: item in a hidden category -> 409 ITEMS_UNAVAILABLE", async () => {
  await Category.updateOne({ _id: desserts._id }, { active: false });
  assertUnavailable(await placeOrder([tea, cake]), [cake]);
});

test("order: sold-out item -> 409 ITEMS_UNAVAILABLE", async () => {
  await MenuItem.updateOne({ _id: coffee._id }, { isAvailable: false });
  assertUnavailable(await placeOrder([coffee]), [coffee]);
});

test("order: all visible and available -> 201", async () => {
  const res = await placeOrder([tea, cake]);
  assert.equal(res.status, 201);
  assert.equal(res.body.totalPiastres, 5500);
});

// ---- paying for an order placed earlier ----

test("pay: item hidden since ordering -> 409 ITEMS_UNAVAILABLE, Paymob not called", async () => {
  const res = await orderedThenPay([tea, coffee], () => MenuItem.updateOne({ _id: tea._id }, { active: false }));
  assertUnavailable(res, [tea]);
  assert.equal(paymobCalls, 0);
});

test("pay: category hidden since ordering -> 409 ITEMS_UNAVAILABLE, Paymob not called", async () => {
  const res = await orderedThenPay([tea, cake], () => Category.updateOne({ _id: desserts._id }, { active: false }));
  assertUnavailable(res, [cake]);
  assert.equal(paymobCalls, 0);
});

test("pay: sold out since ordering -> 409 ITEMS_UNAVAILABLE, Paymob not called", async () => {
  const res = await orderedThenPay([coffee], () => MenuItem.updateOne({ _id: coffee._id }, { isAvailable: false }));
  assertUnavailable(res, [coffee]);
  assert.equal(paymobCalls, 0);
});

test("pay: everything still available -> 200", async () => {
  const res = await orderedThenPay([tea, cake], async () => {});
  assert.equal(res.status, 200);
  assert.equal(paymobCalls, 1);
});
