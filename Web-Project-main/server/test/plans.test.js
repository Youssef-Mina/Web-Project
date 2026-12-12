// npm test — subscription plans: admin CRUD, changing a restaurant's plan, and the server-side
// limits on tables and manager accounts.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const Restaurant = require("../src/models/Restaurant");
const Subscription = require("../src/models/Subscription");
const Plan = require("../src/models/Plan");
const Table = require("../src/models/Table");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
let mongo, nile, grill, manager, grillManager, admin, starter, growth, sub;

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

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Plan.init();
  starter = await Plan.create({ name: "Starter", pricePiastresPerMonth: 75000, maxTables: 2, maxManagers: 1, features: ["QR menu"] });
  growth = await Plan.create({ name: "Growth", pricePiastresPerMonth: 150000, maxTables: 3, maxManagers: 2 });
  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  sub = await Subscription.startTrial(nile._id); // joins Starter
  await Subscription.startTrial(grill._id);
  await makeUser("manager@nile.test", "manager", nile._id);
  await makeUser("manager@grill.test", "manager", grill._id);
  await makeUser("admin@x.test", "platform_admin");
  manager = await loginAs("manager@nile.test");
  grillManager = await loginAs("manager@grill.test");
  admin = await loginAs("admin@x.test");
});

after(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

test("a new restaurant's trial starts on the Starter plan", async () => {
  assert.equal(String(sub.planId), String(starter._id));
  assert.equal(sub.plan, "Starter");
  const res = await admin.post("/api/v1/admin/restaurants").send({ name: "New Place", slug: "new-place" });
  assert.equal(res.status, 201);
  assert.equal(res.body.restaurant.subscription.plan, "Starter");
  assert.equal(res.body.restaurant.subscription.planId, String(starter._id));
});

test("admin lists plans with how many restaurants are on each", async () => {
  const res = await admin.get("/api/v1/admin/plans");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.plans.map((p) => [p.name, p.restaurantCount]), [["Starter", 3], ["Growth", 0]]);
  assert.equal(res.body.plans[0].pricePiastresPerMonth, 75000);
  assert.deepEqual(res.body.plans[0].features, ["QR menu"]);
});

test("only the platform admin manages plans", async () => {
  assert.equal((await manager.get("/api/v1/admin/plans")).status, 403);
  assert.equal((await manager.post("/api/v1/admin/plans").send({ name: "Hack", pricePiastresPerMonth: 1 })).status, 403);
  assert.equal((await request(app).get("/api/v1/admin/plans")).status, 401);
});

test("create a plan: validation, unlimited as null, duplicate name (any capitals) is 409", async () => {
  const ok = await admin.post("/api/v1/admin/plans").send({
    name: "  Pro  ", pricePiastresPerMonth: 300000, maxTables: null, maxManagers: null, features: [" Priority support "]
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.plan.name, "Pro");
  assert.equal(ok.body.plan.maxTables, null);
  assert.deepEqual(ok.body.plan.features, ["Priority support"]);

  assert.equal((await admin.post("/api/v1/admin/plans").send({ name: "pro", pricePiastresPerMonth: 1 })).status, 409);
  const bad = [
    {}, { name: "X", pricePiastresPerMonth: 1 }, { name: "Okay", pricePiastresPerMonth: 12.5 }, { name: "Okay", pricePiastresPerMonth: -1 },
    { name: "Okay", pricePiastresPerMonth: "100" }, { name: "Okay", pricePiastresPerMonth: 100, maxTables: 0 },
    { name: "Okay", pricePiastresPerMonth: 100, maxTables: 2.5 }, { name: "Okay", pricePiastresPerMonth: 100, maxManagers: "5" },
    { name: "Okay", pricePiastresPerMonth: 100, features: "a" }, { name: "Okay", pricePiastresPerMonth: 100, features: [""] },
    { name: "Okay", pricePiastresPerMonth: 100, features: Array(11).fill("x") }, { name: { $ne: "" }, pricePiastresPerMonth: 100 }
  ];
  for (const body of bad) assert.equal((await admin.post("/api/v1/admin/plans").send(body)).status, 400, JSON.stringify(body));
});

test("edit a plan: price, limits, features; a rename shows on its subscriptions; 404 and 409", async () => {
  const extra = await Plan.create({ name: "Temp", pricePiastresPerMonth: 100 });
  const res = await admin.patch(`/api/v1/admin/plans/${extra._id}`).send({ name: "Temp2", pricePiastresPerMonth: 5000, maxTables: 7 });
  assert.equal(res.status, 200);
  assert.equal(res.body.plan.pricePiastresPerMonth, 5000);
  assert.equal(res.body.plan.maxTables, 7);

  // a rename is copied to the subscriptions on it, but their price is left alone
  const price = (await Subscription.findOne({ restaurantId: grill._id })).pricePiastresPerMonth;
  const renamed = await admin.patch(`/api/v1/admin/plans/${starter._id}`).send({ name: "Basic", pricePiastresPerMonth: 99900 });
  assert.equal(renamed.status, 200);
  const grillSub = await Subscription.findOne({ restaurantId: grill._id });
  assert.equal(grillSub.plan, "Basic");
  assert.equal(grillSub.pricePiastresPerMonth, price);
  await admin.patch(`/api/v1/admin/plans/${starter._id}`).send({ name: "Starter", pricePiastresPerMonth: 75000 });

  assert.equal((await admin.patch(`/api/v1/admin/plans/${starter._id}`).send({ name: "growth" })).status, 409);
  assert.equal((await admin.patch(`/api/v1/admin/plans/${starter._id}`).send({})).status, 400);
  assert.equal((await admin.patch(`/api/v1/admin/plans/${new mongoose.Types.ObjectId()}`).send({ name: "Zed" })).status, 404);
  assert.equal((await admin.patch("/api/v1/admin/plans/nope").send({ name: "Zed" })).status, 404);
  await Plan.deleteOne({ _id: extra._id });
});

test("tables: the plan's maximum is enforced with a clear 409; switching one off frees a place", async () => {
  const add = (number) => manager.post("/api/v1/manager/tables").send({ number });
  assert.equal((await add("1")).status, 201);
  const second = await add("2");
  assert.equal(second.status, 201);
  const third = await add("3");
  assert.equal(third.status, 409);
  assert.equal(third.body.code, "PLAN_LIMIT");
  assert.match(third.body.error, /Starter plan allows up to 2 active tables/);
  assert.equal(await Table.countDocuments({ restaurantId: nile._id }), 2);

  // another restaurant has its own count
  assert.equal((await grillManager.post("/api/v1/manager/tables").send({ number: "1" })).status, 201);

  // off frees a place; switching it back on at the limit is refused
  assert.equal((await manager.patch(`/api/v1/manager/tables/${second.body.table._id}`).send({ active: false })).status, 200);
  assert.equal((await add("3")).status, 201);
  const back = await manager.patch(`/api/v1/manager/tables/${second.body.table._id}`).send({ active: true });
  assert.equal(back.status, 409);
  // renaming a table that is already on is not blocked
  const first = await Table.findOne({ restaurantId: nile._id, number: "1" });
  assert.equal((await manager.patch(`/api/v1/manager/tables/${first._id}`).send({ number: "10" })).status, 200);
});

test("managers: the plan's maximum is enforced when the admin adds or re-activates one", async () => {
  // Nile's Starter plan allows 1 manager and it already has one
  const add = (email) => admin.post(`/api/v1/admin/restaurants/${nile._id}/managers`).send({ name: "Second", email, password: PASSWORD });
  const refused = await add("second@nile.test");
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "PLAN_LIMIT");
  assert.match(refused.body.error, /Starter plan allows 1 active manager account/);
  assert.equal(await User.countDocuments({ email: "second@nile.test" }), 0);

  // on Growth (2 managers) it fits; a third does not
  assert.equal((await admin.patch(`/api/v1/admin/subscriptions/${sub._id}`).send({ planId: String(growth._id) })).status, 200);
  assert.equal((await add("second@nile.test")).status, 201);
  assert.equal((await add("third@nile.test")).status, 409);

  // deactivating one frees a place; re-activating it at the limit is refused
  const second = await User.findOne({ email: "second@nile.test" });
  assert.equal((await admin.patch(`/api/v1/admin/users/${second._id}`).send({ active: false })).status, 200);
  assert.equal((await add("third@nile.test")).status, 201);
  assert.equal((await admin.patch(`/api/v1/admin/users/${second._id}`).send({ active: true })).status, 409);
});

test("unlimited (null) and no plan at all mean no limit", async () => {
  const pro = await Plan.findOne({ name: "Pro" });
  await Subscription.updateOne({ restaurantId: grill._id }, { planId: pro._id });
  for (const n of ["a", "b", "c", "d"]) assert.equal((await grillManager.post("/api/v1/manager/tables").send({ number: n })).status, 201);
  await Subscription.updateOne({ restaurantId: grill._id }, { $unset: { planId: 1 } });
  assert.equal((await grillManager.post("/api/v1/manager/tables").send({ number: "e" })).status, 201);
});

test("change a restaurant's plan: copies the name, takes the plan's price unless one is sent, refuses an unknown plan", async () => {
  const fresh = await Restaurant.create({ name: "Fresh", slug: "fresh" });
  const freshSub = await Subscription.create({ restaurantId: fresh._id, currentPeriodEnd: new Date(Date.now() + 1e9) });
  const patch = (body) => admin.patch(`/api/v1/admin/subscriptions/${freshSub._id}`).send(body);
  const res = await patch({ planId: String(starter._id) });
  assert.equal(res.status, 200);
  assert.equal(res.body.subscription.plan, "Starter");
  assert.equal(res.body.subscription.pricePiastresPerMonth, 75000);

  const custom = await patch({ planId: String(growth._id), pricePiastresPerMonth: 0 });
  assert.equal(custom.body.subscription.pricePiastresPerMonth, 0);
  assert.equal(custom.body.subscription.planId, String(growth._id));

  assert.equal((await patch({ planId: String(new mongoose.Types.ObjectId()) })).status, 404);
  assert.equal((await patch({ planId: { $ne: null } })).status, 404);
  assert.equal((await patch({ plan: "Hacked" })).status, 400);
});

test("moving to a plan the restaurant already outgrows is a 409 and changes nothing", async () => {
  // Nile now has 2 active tables and 2 managers: put a 1-table plan in front of it
  const tiny = await Plan.create({ name: "Tiny", pricePiastresPerMonth: 100, maxTables: 1, maxManagers: 1 });
  const res = await admin.patch(`/api/v1/admin/subscriptions/${sub._id}`).send({ planId: String(tiny._id) });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, "PLAN_LIMIT");
  assert.match(res.body.error, /Tiny plan allows 1 active tables/);
  assert.equal(String((await Subscription.findById(sub._id)).planId), String(growth._id));
});
