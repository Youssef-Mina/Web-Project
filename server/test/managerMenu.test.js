// npm test  (node:test + supertest + mongodb-memory-server: a throwaway MongoDB, never Atlas)
// /api/v1/manager/categories and /api/v1/manager/menu-items: manager only, scoped to req.user's restaurant.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const Restaurant = require("../src/models/Restaurant");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo;
let nile, grill, grillCategory, grillItem;
let manager; // logged-in agent for Nile Café's manager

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

async function newCategory(name = "Drinks") {
  const res = await manager.post("/api/v1/manager/categories").send({ name });
  assert.equal(res.status, 201);
  return res.body.category;
}

async function newItem(categoryId, extra = {}) {
  const res = await manager
    .post("/api/v1/manager/menu-items")
    .send({ name: "Tea", categoryId, priceEgp: 20, ...extra });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.menuItem;
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  grillCategory = await Category.create({ restaurantId: grill._id, name: "Grill" });
  grillItem = await MenuItem.create({
    restaurantId: grill._id, categoryId: grillCategory._id, name: "Kofta", pricePiastres: 15000
  });

  await makeUser("manager@nile.test", "manager", nile._id);
  await makeUser("kitchen@nile.test", "kitchen", nile._id);
  await makeUser("waiter@nile.test", "waiter", nile._id);
  manager = await loginAs("manager@nile.test");
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

// ---- categories ----

test("category: create, list, edit, deactivate (no delete)", async () => {
  const created = await manager
    .post("/api/v1/manager/categories")
    .send({ name: "  Hot drinks ", sortOrder: 2, restaurantId: String(grill._id) });
  assert.equal(created.status, 201);
  const cat = created.body.category;
  assert.equal(cat.name, "Hot drinks");
  assert.equal(cat.sortOrder, 2);
  assert.equal(cat.active, true);
  assert.equal(cat.restaurantId, String(nile._id)); // body restaurantId ignored

  const list = await manager.get("/api/v1/manager/categories");
  assert.equal(list.status, 200);
  assert.ok(list.body.categories.some((c) => c._id === cat._id));
  assert.ok(list.body.categories.every((c) => c.restaurantId === String(nile._id)));

  const edited = await manager
    .patch(`/api/v1/manager/categories/${cat._id}`)
    .send({ name: "Hot", sortOrder: 5 });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.category.name, "Hot");
  assert.equal(edited.body.category.sortOrder, 5);

  const off = await manager.patch(`/api/v1/manager/categories/${cat._id}`).send({ active: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.category.active, false);
  assert.ok(await Category.findById(cat._id), "still in the database");

  // inactive categories still show to the manager so they can be turned back on
  const after = await manager.get("/api/v1/manager/categories");
  assert.ok(after.body.categories.some((c) => c._id === cat._id && c.active === false));
});

test("category: bad input -> 400", async () => {
  const cases = [
    {},
    { name: "" },
    { name: "   " },
    { name: 42 },
    { name: "x".repeat(51) },
    { name: "Ok", sortOrder: 1.5 },
    { name: "Ok", sortOrder: -1 },
    { name: "Ok", active: "no" }
  ];
  for (const body of cases) {
    const res = await manager.post("/api/v1/manager/categories").send(body);
    assert.equal(res.status, 400, `accepted ${JSON.stringify(body)}`);
    assert.equal(typeof res.body.error, "string");
  }

  const cat = await newCategory();
  const empty = await manager.patch(`/api/v1/manager/categories/${cat._id}`).send({});
  assert.equal(empty.status, 400);
  const badName = await manager.patch(`/api/v1/manager/categories/${cat._id}`).send({ name: "" });
  assert.equal(badName.status, 400);
});

test("category: another restaurant's -> 404 and untouched; bad id -> 404", async () => {
  const res = await manager.patch(`/api/v1/manager/categories/${grillCategory._id}`).send({ name: "Hacked" });
  assert.equal(res.status, 404);
  assert.equal((await Category.findById(grillCategory._id)).name, "Grill");

  const list = await manager.get("/api/v1/manager/categories");
  assert.ok(!list.body.categories.some((c) => c._id === String(grillCategory._id)));

  const bad = await manager.patch("/api/v1/manager/categories/not-an-id").send({ name: "X" });
  assert.equal(bad.status, 404);
});

// ---- menu items ----

test("menu item: create converts priceEgp to integer piastres, ignores browser pricePiastres", async () => {
  const cat = await newCategory();
  const res = await manager.post("/api/v1/manager/menu-items").send({
    name: "Mint tea",
    description: "Fresh mint",
    categoryId: cat._id,
    priceEgp: 70.5,
    pricePiastres: 1,
    sortOrder: 3,
    restaurantId: String(grill._id)
  });
  assert.equal(res.status, 201);
  const item = res.body.menuItem;
  assert.equal(item.pricePiastres, 7050);
  assert.equal(item.name, "Mint tea");
  assert.equal(item.description, "Fresh mint");
  assert.equal(item.sortOrder, 3);
  assert.equal(item.isAvailable, true);
  assert.equal(item.restaurantId, String(nile._id));
  assert.equal((await MenuItem.findById(item._id)).pricePiastres, 7050);
});

test("menu item: bad price -> 400 (negative, >2 decimals, absurd, string)", async () => {
  const cat = await newCategory();
  for (const priceEgp of [-5, 70.505, 1e9, "70.50", null]) {
    const res = await manager
      .post("/api/v1/manager/menu-items")
      .send({ name: "Tea", categoryId: cat._id, priceEgp });
    assert.equal(res.status, 400, `accepted ${JSON.stringify(priceEgp)}`);
  }
  const missing = await manager.post("/api/v1/manager/menu-items").send({ name: "Tea", categoryId: cat._id });
  assert.equal(missing.status, 400);
});

test("menu item: other bad input -> 400", async () => {
  const cat = await newCategory();
  const cases = [
    { categoryId: cat._id, priceEgp: 10 },
    { name: "", categoryId: cat._id, priceEgp: 10 },
    { name: "Tea", priceEgp: 10 },
    { name: "Tea", categoryId: cat._id, priceEgp: 10, description: 5 },
    { name: "Tea", categoryId: cat._id, priceEgp: 10, description: "x".repeat(301) },
    { name: "Tea", categoryId: cat._id, priceEgp: 10, sortOrder: "first" }
  ];
  for (const body of cases) {
    const res = await manager.post("/api/v1/manager/menu-items").send(body);
    assert.equal(res.status, 400, `accepted ${JSON.stringify(body)}`);
  }
});

test("menu item: edit fields, price and category", async () => {
  const cat = await newCategory("Food");
  const other = await newCategory("Desserts");
  const item = await newItem(cat._id);

  const res = await manager.patch(`/api/v1/manager/menu-items/${item._id}`).send({
    name: "Green tea",
    description: "Pot for two",
    priceEgp: 32.25,
    categoryId: other._id,
    sortOrder: 9,
    isAvailable: false, // not editable here: use /availability
    pricePiastres: 1
  });
  assert.equal(res.status, 200);
  const updated = res.body.menuItem;
  assert.equal(updated.name, "Green tea");
  assert.equal(updated.description, "Pot for two");
  assert.equal(updated.pricePiastres, 3225);
  assert.equal(updated.categoryId, other._id);
  assert.equal(updated.sortOrder, 9);
  assert.equal(updated.isAvailable, true);

  const badPrice = await manager.patch(`/api/v1/manager/menu-items/${item._id}`).send({ priceEgp: -1 });
  assert.equal(badPrice.status, 400);
  assert.equal((await MenuItem.findById(item._id)).pricePiastres, 3225);

  const empty = await manager.patch(`/api/v1/manager/menu-items/${item._id}`).send({});
  assert.equal(empty.status, 400);
});

test("menu item: toggle availability", async () => {
  const cat = await newCategory();
  const item = await newItem(cat._id);

  const off = await manager.patch(`/api/v1/manager/menu-items/${item._id}/availability`).send({ isAvailable: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.menuItem.isAvailable, false);

  const on = await manager.patch(`/api/v1/manager/menu-items/${item._id}/availability`).send({ isAvailable: true });
  assert.equal(on.status, 200);
  assert.equal(on.body.menuItem.isAvailable, true);

  for (const isAvailable of ["false", 0, undefined]) {
    const bad = await manager.patch(`/api/v1/manager/menu-items/${item._id}/availability`).send({ isAvailable });
    assert.equal(bad.status, 400, `accepted ${JSON.stringify(isAvailable)}`);
  }
});

test("menu item: list is this restaurant's only, filterable by category", async () => {
  const cat = await newCategory("Listing");
  const item = await newItem(cat._id, { name: "Listed tea" });

  const all = await manager.get("/api/v1/manager/menu-items");
  assert.equal(all.status, 200);
  assert.ok(all.body.menuItems.some((m) => m._id === item._id));
  assert.ok(all.body.menuItems.every((m) => m.restaurantId === String(nile._id)));

  const one = await manager.get(`/api/v1/manager/menu-items?categoryId=${cat._id}`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.body.menuItems.map((m) => m._id), [item._id]);

  const foreign = await manager.get(`/api/v1/manager/menu-items?categoryId=${grillCategory._id}`);
  assert.equal(foreign.status, 404);
});

test("menu item: another restaurant's item or category -> 404, nothing changes", async () => {
  const edit = await manager.patch(`/api/v1/manager/menu-items/${grillItem._id}`).send({ priceEgp: 1 });
  assert.equal(edit.status, 404);
  const toggle = await manager
    .patch(`/api/v1/manager/menu-items/${grillItem._id}/availability`)
    .send({ isAvailable: false });
  assert.equal(toggle.status, 404);
  const saved = await MenuItem.findById(grillItem._id);
  assert.equal(saved.pricePiastres, 15000);
  assert.equal(saved.isAvailable, true);

  // creating in, or moving to, another restaurant's category
  const create = await manager
    .post("/api/v1/manager/menu-items")
    .send({ name: "Sneaky", categoryId: String(grillCategory._id), priceEgp: 10 });
  assert.equal(create.status, 404);
  assert.equal(await MenuItem.countDocuments({ name: "Sneaky" }), 0);

  const cat = await newCategory();
  const mine = await newItem(cat._id);
  const move = await manager
    .patch(`/api/v1/manager/menu-items/${mine._id}`)
    .send({ categoryId: String(grillCategory._id) });
  assert.equal(move.status, 404);
  assert.equal(String((await MenuItem.findById(mine._id)).categoryId), cat._id);

  const badId = await manager.patch("/api/v1/manager/menu-items/not-an-id/availability").send({ isAvailable: false });
  assert.equal(badId.status, 404);
});

test("menu item: hide with active:false (separate from sold out), show again", async () => {
  const cat = await newCategory();
  const item = await newItem(cat._id);
  assert.equal(item.active, true);

  const hidden = await manager.patch(`/api/v1/manager/menu-items/${item._id}`).send({ active: false });
  assert.equal(hidden.status, 200);
  assert.equal(hidden.body.menuItem.active, false);
  assert.equal(hidden.body.menuItem.isAvailable, true, "hiding doesn't touch sold out");

  // still listed for the manager, so it can be shown again
  const list = await manager.get("/api/v1/manager/menu-items");
  assert.ok(list.body.menuItems.some((m) => m._id === item._id && m.active === false));

  const shown = await manager.patch(`/api/v1/manager/menu-items/${item._id}`).send({ active: true });
  assert.equal(shown.body.menuItem.active, true);

  const bad = await manager.patch(`/api/v1/manager/menu-items/${item._id}`).send({ active: "no" });
  assert.equal(bad.status, 400);
});

// ---- access ----

test("kitchen and waiter -> 403 on every manager route; no cookie -> 401", async () => {
  const cat = await newCategory();
  const item = await newItem(cat._id);
  const calls = [
    (a) => a.get("/api/v1/manager/categories"),
    (a) => a.post("/api/v1/manager/categories").send({ name: "X" }),
    (a) => a.patch(`/api/v1/manager/categories/${cat._id}`).send({ name: "X" }),
    (a) => a.get("/api/v1/manager/menu-items"),
    (a) => a.post("/api/v1/manager/menu-items").send({ name: "X", categoryId: cat._id, priceEgp: 1 }),
    (a) => a.patch(`/api/v1/manager/menu-items/${item._id}`).send({ name: "X" }),
    (a) => a.patch(`/api/v1/manager/menu-items/${item._id}/availability`).send({ isAvailable: false })
  ];

  for (const email of ["kitchen@nile.test", "waiter@nile.test"]) {
    const agent = await loginAs(email);
    for (const call of calls) {
      const res = await call(agent);
      assert.equal(res.status, 403, `${email}: ${res.req.method} ${res.req.path}`);
    }
  }
  for (const call of calls) {
    assert.equal((await call(request(app))).status, 401);
  }

  const saved = await MenuItem.findById(item._id);
  assert.equal(saved.name, "Tea");
  assert.equal(saved.isAvailable, true);
  assert.equal(await Category.countDocuments({ name: "X" }), 0);
});
