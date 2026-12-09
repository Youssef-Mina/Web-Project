// npm run seed-history                about 60 days of past orders for the restaurants already
//                                     in the database, so the admin dashboard has something to show
// npm run seed-history -- --remove    deletes them again (only orders marked seeded: true)
// Development and demo databases only: refuses when NODE_ENV=production, unless the database
// is the demo one (qr_ordering_demo, whose settings say production too, see docs/demo-day.md).
const { envName } = require("../config/loadEnv");

const crypto = require("crypto");
const mongoose = require("mongoose");
const Restaurant = require("../models/Restaurant");
const Table = require("../models/Table");
const MenuItem = require("../models/MenuItem");
const Order = require("../models/Order");
const { addDays, cairoDayStart } = require("../services/analytics");
const { DEMO_DATABASE, databaseName } = require("../services/demoEnv");

const DAYS = 60;
const MINUTE_MS = 60 * 1000;
const BATCH = 500;

// -> why this database must not be seeded, or null
function refuseReason(env) {
  if (!env.MONGO_URI) return `MONGO_URI is missing in ${envName}`;
  if (env.NODE_ENV === "production" && databaseName(env.MONGO_URI) !== DEMO_DATABASE) {
    return `Refusing: NODE_ENV=production and the database is not ${DEMO_DATABASE}. `
      + "seed-history is for development and demo databases only.";
  }
  return null;
}

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}
const pick = (random, list) => list[Math.floor(random() * list.length)];

// Busier at lunch (13-15) and dinner (19-22). Up to 22:59, so an order never spills into the next day.
const HOURS = [10, 11, 12, 13, 13, 14, 14, 15, 16, 17, 18, 19, 19, 20, 20, 20, 21, 21, 22];

// Mostly served; a few declined payments and refunds so the status chart looks real.
function pickStatus(random) {
  const r = random();
  if (r < 0.05) return "payment_failed";
  if (r < 0.07) return "refunded";
  return "served";
}

function orderLines(random, items) {
  const count = Math.min(items.length, randomInt(random, 1, 4));
  const chosen = [...items].sort(() => random() - 0.5).slice(0, count);
  return chosen.map((item) => {
    const qty = random() < 0.7 ? 1 : randomInt(random, 2, 3);
    return {
      menuItemId: item._id,
      name: item.name,
      unitPricePiastres: item.pricePiastres,
      qty,
      lineTotalPiastres: item.pricePiastres * qty
    };
  });
}

// The status history a real order would have: placed, then paid and through the kitchen,
// or declined. A refunded order was paid first.
function history(status, placedAt, random) {
  const later = (from, min, max) => new Date(from.getTime() + randomInt(random, min, max) * MINUTE_MS);
  const steps = [{ status: "pending_payment", at: placedAt }];
  if (status === "payment_failed") {
    steps.push({ status, at: later(placedAt, 1, 4) });
    return { steps };
  }
  const paidAt = later(placedAt, 1, 4);
  const preparing = later(paidAt, 1, 5);
  const ready = later(preparing, 8, 25);
  const served = later(ready, 1, 8);
  steps.push(
    { status: "paid", at: paidAt },
    { status: "preparing", at: preparing },
    { status: "ready", at: ready },
    { status: "served", at: served }
  );
  if (status === "refunded") steps.push({ status, at: later(served, 10, 120) });
  return { steps, paidAt };
}

// Builds and validates the orders, then inserts them as they are: Order.create would
// replace createdAt with the current time.
async function seedHistory({ now = new Date(), days = DAYS, random = Math.random } = {}) {
  if (await Order.exists({ seeded: true })) {
    throw new Error("This database already has seeded history. Run: npm run seed-history -- --remove");
  }

  const today = Order.orderDay(now);
  const restaurants = await Restaurant.find({ status: "active" }).sort({ name: 1 });
  const report = [];
  let total = 0;

  for (const restaurant of restaurants) {
    const [tables, items] = await Promise.all([
      Table.find({ restaurantId: restaurant._id, active: true }),
      MenuItem.find({ restaurantId: restaurant._id, active: { $ne: false } })
    ]);
    if (!tables.length || !items.length) {
      report.push(`${restaurant.name}: skipped (no tables or no menu items)`);
      continue;
    }

    const docs = [];
    for (let back = days; back >= 1; back--) {
      const day = addDays(today, -back);
      const dayStart = cairoDayStart(day).getTime();
      const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); // 4 Thu, 5 Fri, 6 Sat
      const busy = [4, 5, 6].includes(weekday) ? 1.5 : 1;
      const growth = 0.8 + 0.4 * ((days - back) / days); // a bit busier lately
      const count = Math.round(randomInt(random, 4, 10) * busy * growth);
      const codes = new Set();

      for (let i = 0; i < count; i++) {
        const placedAt = new Date(dayStart + pick(random, HOURS) * 60 * MINUTE_MS + randomInt(random, 0, 59) * MINUTE_MS);
        const table = pick(random, tables);
        const items_ = orderLines(random, items);
        const status = pickStatus(random);
        const { steps, paidAt } = history(status, placedAt, random);

        let shortCode;
        do shortCode = Order.newShortCode(); while (codes.has(shortCode));
        codes.add(shortCode);

        const order = new Order({
          restaurantId: restaurant._id,
          tableId: table._id,
          tableNumber: table.number,
          shortCode,
          items: items_,
          totalPiastres: items_.reduce((sum, line) => sum + line.lineTotalPiastres, 0),
          status,
          clientRequestId: `seeded-${crypto.randomUUID()}`,
          paidAt,
          statusHistory: steps,
          seeded: true,
          createdAt: placedAt,
          updatedAt: steps[steps.length - 1].at
        });
        await order.validate(); // also sets order.day from createdAt
        docs.push(order.toObject());
      }
    }

    for (let i = 0; i < docs.length; i += BATCH) {
      await Order.collection.insertMany(docs.slice(i, i + BATCH));
    }
    total += docs.length;
    report.push(`${restaurant.name}: ${docs.length} orders`);
  }

  return { total, report, from: addDays(today, -days), to: addDays(today, -1) };
}

async function removeHistory() {
  const { deletedCount } = await Order.deleteMany({ seeded: true });
  return deletedCount;
}

async function main() {
  const problem = refuseReason(process.env);
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(process.env.MONGO_URI);

  if (process.argv.includes("--remove")) {
    console.log(`Removed ${await removeHistory()} seeded orders.`);
    return;
  }

  const { total, report, from, to } = await seedHistory();
  report.forEach((line) => console.log(line));
  console.log(`\nCreated ${total} past orders (${from} to ${to}, Cairo days), all marked seeded: true.`);
  console.log("Remove them with: npm run seed-history -- --remove");
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error("seed-history failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

module.exports = { refuseReason, seedHistory, removeHistory, DAYS };
