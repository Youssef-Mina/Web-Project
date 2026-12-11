// Subscription plans (src/models/Plan.js):
//   1. the unique plan-name index (names compare without regard to capitals, like the model's)
//   2. the three starting plans, SAMPLE values the admin can edit afterwards:
//        Starter 750 EGP, 10 tables, 1 manager - Growth 1,500 EGP, 25 tables, 5 managers - Pro 3,000 EGP, unlimited
//   3. every subscription without a plan is linked to Starter. Only the link and the plan's name change:
//      the price a restaurant pays today, its status and its period are NOT touched.
// Safe to run again: plans are inserted only if missing ($setOnInsert, never overwritten, so admin edits
// survive) and only subscriptions without a planId are linked.
const COLLATION = { locale: "en", strength: 2 };

const PLANS = [
  {
    name: "Starter", pricePiastresPerMonth: 75000, maxTables: 10, maxManagers: 1,
    features: ["QR menu and card payments", "Kitchen and waiter screens", "1 manager account"]
  },
  {
    name: "Growth", pricePiastresPerMonth: 150000, maxTables: 25, maxManagers: 5,
    features: ["Everything in Starter", "Arabic and English menu", "Sales reports", "5 manager accounts"]
  },
  {
    name: "Pro", pricePiastresPerMonth: 300000, maxTables: null, maxManagers: null,
    features: ["Everything in Growth", "Several branches", "Priority support"]
  }
];

module.exports = {
  PLANS,

  async up(db) {
    const plans = db.collection("plans");
    await plans.createIndex({ name: 1 }, { name: "name_1", unique: true, collation: COLLATION });

    let inserted = 0;
    for (const plan of PLANS) {
      const now = new Date();
      const result = await plans.updateOne(
        { name: plan.name },
        { $setOnInsert: { ...plan, createdAt: now, updatedAt: now, __v: 0 } },
        { upsert: true, collation: COLLATION }
      );
      inserted += result.upsertedCount;
    }

    const starter = await plans.findOne({ name: "Starter" }, { collation: COLLATION });
    const linked = await db.collection("subscriptions").updateMany(
      { planId: { $exists: false } },
      { $set: { planId: starter._id, plan: starter.name } }
    );
    console.log(`  subscription-plans: ${inserted} plan(s) added, ${linked.modifiedCount} subscription(s) linked to Starter`);
  },

  // Unlinks the subscriptions. The plans stay: the admin may have edited them, and deleting
  // them would lose that. (Each subscription keeps the plan name and price it has.)
  async down(db) {
    await db.collection("subscriptions").updateMany({}, { $unset: { planId: "" } });
  }
};
