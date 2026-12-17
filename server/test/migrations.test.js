// npm test — database migrations (server/migrations) on an in-memory MongoDB holding "old" data:
// up applies all of them, a second up changes nothing, status lists them, down undoes the last one,
// and after up every index the models declare exists.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { MongoClient, ObjectId } = require("mongodb");
const { testMongoUri, uniqueDbName, stopOwnServer } = require("./support/db");

const { migrate } = require("../src/scripts/migrate");
const { migrationConfig, MIGRATIONS_DIR } = require("../src/config/migrations");

const DB = uniqueDbName("migration_test");
const FILES = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".js")).sort();
const DAY_MS = 24 * 60 * 60 * 1000;

let client;
let db;
let config;
const ids = {};

before(async () => {
  const uri = await testMongoUri();
  config = migrationConfig(uri, DB);
  client = await MongoClient.connect(uri);
  db = client.db(DB);
  await seedOldData();
});

after(async () => {
  if (client) {
    await client.db(DB).dropDatabase();
    await client.close();
  }
  await stopOwnServer();
});

// Data shaped like a database from before these fields and indexes existed
async function seedOldData() {
  ids.withSub = new ObjectId();
  ids.withoutSub = new ObjectId();
  await db.collection("restaurants").insertMany([
    { _id: ids.withSub, name: "Nile Café", slug: "nile-cafe", status: "active" },
    { _id: ids.withoutSub, name: "Cairo Grill", slug: "cairo-grill", status: "active" }
  ]);
  ids.paidPeriodEnd = new Date("2027-01-31T00:00:00Z");
  await db.collection("subscriptions").insertOne({
    restaurantId: ids.withSub, plan: "pro", pricePiastresPerMonth: 50000, status: "active", currentPeriodEnd: ids.paidPeriodEnd
  });

  ids.category = new ObjectId();
  await db.collection("categories").insertOne({ _id: ids.category, restaurantId: ids.withSub, name: "Drinks" });
  ids.oldDish = new ObjectId();
  ids.hiddenDish = new ObjectId();
  await db.collection("menuitems").insertMany([
    { _id: ids.oldDish, restaurantId: ids.withSub, categoryId: ids.category, name: "Tea", pricePiastres: 1500 },
    { _id: ids.hiddenDish, restaurantId: ids.withSub, categoryId: ids.category, name: "Old juice", pricePiastres: 2000, active: false }
  ]);

  const order = (shortCode, createdAt, extra = {}) => ({
    _id: new ObjectId(), restaurantId: ids.withSub, shortCode, status: "served", totalPiastres: 1500,
    trackingToken: new ObjectId().toHexString(), clientRequestId: new ObjectId().toHexString(),
    createdAt, updatedAt: createdAt, ...extra
  });
  // 23:30 UTC on 10 March is 01:30 on 11 March in Cairo (UTC+2)
  ids.lateNight = order("AB12", new Date("2026-03-10T23:30:00Z"));
  // Same restaurant, same Cairo day, same short code: only the first can get the day
  ids.clashFirst = order("CD34", new Date("2026-04-01T08:00:00Z"));
  ids.clashSecond = order("CD34", new Date("2026-04-01T09:00:00Z"));
  ids.hasDay = order("EF56", new Date("2026-05-01T08:00:00Z"), { day: "2026-05-01" });
  await db.collection("orders").insertMany([ids.lateNight, ids.clashFirst, ids.clashSecond, ids.hasDay]);
}

async function indexNames(collection) {
  return (await db.collection(collection).indexes()).map((i) => i.name);
}

async function snapshot() {
  const strip = (docs) => docs.map(({ _id, ...rest }) => ({ _id: String(_id), ...rest }));
  return {
    subscriptions: strip(await db.collection("subscriptions").find().sort({ _id: 1 }).toArray()),
    menuitems: strip(await db.collection("menuitems").find().sort({ _id: 1 }).toArray()),
    categories: strip(await db.collection("categories").find().sort({ _id: 1 }).toArray()),
    orders: strip(await db.collection("orders").find().sort({ _id: 1 }).toArray()),
    plans: strip(await db.collection("plans").find().sort({ _id: 1 }).toArray())
  };
}

test("before: every migration is PENDING", async () => {
  const { status } = await migrate("status", config);
  assert.deepEqual(status.map((s) => s.fileName), FILES);
  assert.ok(status.every((s) => s.appliedAt === "PENDING"));
  assert.equal(FILES.length, 7);
});

test("up applies all of them, oldest first", async () => {
  const result = await migrate("up", config);
  assert.equal(result.database, DB);
  assert.deepEqual(result.applied, FILES);

  // indexes
  assert.ok((await indexNames("orders")).includes("status_1_paidAt_1"));
  assert.ok((await indexNames("orders")).includes("restaurantId_1_day_1_shortCode_1"));
  const ratingIndexes = await db.collection("ratings").indexes();
  assert.equal(ratingIndexes.find((i) => i.name === "orderId_1").unique, true); // one rating per order
  assert.ok(ratingIndexes.some((i) => i.name === "restaurantId_1_createdAt_-1"));
  assert.ok((await indexNames("payments")).includes("receivedAt_-1"));
  const subIndex = (await db.collection("subscriptions").indexes()).find((i) => i.name === "restaurantId_1");
  assert.equal(subIndex.unique, true);

  // subscriptions: a trial for the restaurant without one; the paid one untouched
  const subs = await db.collection("subscriptions").find().toArray();
  assert.equal(subs.length, 2);
  const trial = subs.find((s) => String(s.restaurantId) === String(ids.withoutSub));
  assert.equal(trial.status, "trial");
  assert.equal(trial.plan, "Starter"); // the plans migration links every subscription to Starter
  assert.equal(trial.pricePiastresPerMonth, 0);
  const trialDays = (trial.currentPeriodEnd - trial.createdAt) / DAY_MS;
  assert.equal(trialDays, 14);
  const paid = subs.find((s) => String(s.restaurantId) === String(ids.withSub));
  assert.equal(paid.status, "active");
  assert.equal(paid.plan, "Starter");
  assert.equal(paid.pricePiastresPerMonth, 50000, "what a restaurant pays today is not touched");
  assert.deepEqual(paid.currentPeriodEnd, ids.paidPeriodEnd);

  // plans: the three sample plans exist once, every subscription is linked to Starter
  const plans = await db.collection("plans").find().sort({ pricePiastresPerMonth: 1 }).toArray();
  assert.deepEqual(plans.map((p) => [p.name, p.pricePiastresPerMonth, p.maxTables, p.maxManagers]),
    [["Starter", 75000, 10, 1], ["Growth", 150000, 25, 5], ["Pro", 300000, null, null]]);
  assert.ok(subs.every((s) => String(s.planId) === String(plans[0]._id)));

  // active default: missing -> true, false stays false
  assert.equal((await db.collection("menuitems").findOne({ _id: ids.oldDish })).active, true);
  assert.equal((await db.collection("menuitems").findOne({ _id: ids.hiddenDish })).active, false);
  assert.equal((await db.collection("categories").findOne({ _id: ids.category })).active, true);

  // order days (Cairo), updatedAt untouched, the clash left without a day
  const order = (o) => db.collection("orders").findOne({ _id: o._id });
  assert.equal((await order(ids.lateNight)).day, "2026-03-11");
  assert.deepEqual((await order(ids.lateNight)).updatedAt, ids.lateNight.updatedAt);
  assert.equal((await order(ids.clashFirst)).day, "2026-04-01");
  assert.equal((await order(ids.clashSecond)).day, undefined);
  assert.equal((await order(ids.hasDay)).day, "2026-05-01");
});

test("a second up does nothing, and each migration's up() run again directly changes nothing", async () => {
  const before = await snapshot();
  const indexesBefore = await indexNames("orders");

  const result = await migrate("up", config);
  assert.deepEqual(result.applied, []);

  for (const file of FILES) {
    await require(`${MIGRATIONS_DIR}/${file}`).up(db);
  }
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await indexNames("orders"), indexesBefore);
});

test("status lists every migration as applied", async () => {
  const { status } = await migrate("status", config);
  assert.deepEqual(status.map((s) => s.fileName), FILES);
  assert.ok(status.every((s) => !Number.isNaN(Date.parse(s.appliedAt)))); // an ISO time, not "PENDING"
});

test("down undoes the last migration only; up applies it again", async () => {
  const { reverted } = await migrate("down", config);
  assert.deepEqual(reverted, [FILES.at(-1)]);
  const { status } = await migrate("status", config);
  assert.deepEqual(status.map((s) => s.appliedAt === "PENDING"), FILES.map((_, i) => i === FILES.length - 1));

  assert.deepEqual((await migrate("up", config)).applied, [FILES.at(-1)]);
});

test("down to the start drops the performance indexes but keeps the unique ones; up restores them", async () => {
  for (let i = 0; i < FILES.length; i++) await migrate("down", config);
  const { status } = await migrate("status", config);
  assert.ok(status.every((s) => s.appliedAt === "PENDING"));

  const orderIndexes = await indexNames("orders");
  assert.ok(!orderIndexes.includes("status_1_paidAt_1"));
  assert.ok(!orderIndexes.includes("restaurantId_1_status_1_paidAt_1"));
  assert.ok(orderIndexes.includes("trackingToken_1"));
  assert.ok(orderIndexes.includes("restaurantId_1_day_1_shortCode_1"));
  assert.ok((await indexNames("subscriptions")).includes("restaurantId_1"));

  assert.deepEqual((await migrate("up", config)).applied, FILES);
  assert.ok((await indexNames("orders")).includes("status_1_paidAt_1"));
});

test("after up, every index the Mongoose models declare exists (add a migration for new ones)", async () => {
  const models = {
    categories: require("../src/models/Category"),
    menuitems: require("../src/models/MenuItem"),
    tables: require("../src/models/Table"),
    restaurants: require("../src/models/Restaurant"),
    users: require("../src/models/User"),
    orders: require("../src/models/Order"),
    payments: require("../src/models/Payment"),
    subscriptions: require("../src/models/Subscription"),
    ratings: require("../src/models/Rating"),
    plans: require("../src/models/Plan")
  };
  for (const [collection, Model] of Object.entries(models)) {
    assert.equal(Model.collection.collectionName, collection);
    const existing = (await db.collection(collection).indexes()).map((i) => JSON.stringify(i.key));
    for (const [keys] of Model.schema.indexes()) {
      assert.ok(existing.includes(JSON.stringify(keys)), `${collection} is missing ${JSON.stringify(keys)}`);
    }
  }
});

test("a held lock refuses a second run; a lapsed one (crashed run) is taken over and cleared", async () => {
  const locks = db.collection("migration_lock");
  await locks.insertOne({ _id: "migrate", lockedUntil: new Date(Date.now() + 60_000) });
  await assert.rejects(migrate("up", config), /another migration run holds the lock/);

  await locks.updateOne({ _id: "migrate" }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
  assert.deepEqual((await migrate("up", config)).applied, []);
  assert.equal(await locks.countDocuments(), 0);
});
