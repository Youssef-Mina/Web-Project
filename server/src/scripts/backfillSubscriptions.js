// npm run backfill-subscriptions
// Gives every restaurant that has no subscription a 14-day trial (same as a new restaurant).
// Changes nothing else: existing subscriptions, restaurants and users are left alone.
// Safe to run again: restaurants that already have one are skipped.
// In production it refuses unless you pass --yes:  npm run backfill-subscriptions -- --yes
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const mongoose = require("mongoose");
const Restaurant = require("../models/Restaurant");
const Subscription = require("../models/Subscription");

async function main() {
  if (process.env.NODE_ENV === "production" && !process.argv.includes("--yes")) {
    console.error("Refusing to run: NODE_ENV=production. Pass --yes to backfill subscriptions in production.");
    process.exitCode = 1;
    return;
  }
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is missing in server/.env");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(process.env.MONGO_URI);
  // The unique index on restaurantId must exist, so a parallel run can't make a second one
  await Subscription.init();

  const covered = await Subscription.distinct("restaurantId");
  const missing = await Restaurant.find({ _id: { $nin: covered } }).select("name slug").sort({ name: 1 });

  let created = 0;
  for (const restaurant of missing) {
    try {
      const sub = await Subscription.startTrial(restaurant._id);
      created += 1;
      console.log(`Created trial for ${restaurant.name} (${restaurant.slug}): ends ${sub.currentPeriodEnd.toISOString()}`);
    } catch (err) {
      if (err.code !== 11000) throw err;
      console.log(`Skipped ${restaurant.name} (${restaurant.slug}): it got a subscription meanwhile`);
    }
  }

  const total = await Restaurant.countDocuments();
  console.log(`\nDone. Created ${created} trial subscription(s); ${total - created} of ${total} restaurant(s) already had one.`);
}

main()
  .catch((err) => {
    console.error("backfill-subscriptions failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
