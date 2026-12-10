// Every restaurant needs exactly one subscription. A restaurant made before subscriptions existed gets
// a 14-day trial, the same as a new restaurant (Subscription.startTrial). Existing subscriptions are
// never touched. Same job as "npm run backfill-subscriptions", now recorded as a migration.
// Safe to run again: an upsert that only inserts ($setOnInsert), keyed on the unique restaurantId.
const TRIAL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

module.exports = {
  async up(db) {
    const covered = await db.collection("subscriptions").distinct("restaurantId");
    const missing = await db.collection("restaurants")
      .find({ _id: { $nin: covered } }, { projection: { _id: 1 } })
      .toArray();

    let created = 0;
    for (const { _id: restaurantId } of missing) {
      const now = new Date();
      try {
        const result = await db.collection("subscriptions").updateOne(
          { restaurantId },
          {
            $setOnInsert: {
              restaurantId,
              plan: "starter",
              pricePiastresPerMonth: 0,
              status: "trial",
              currentPeriodEnd: new Date(now.getTime() + TRIAL_DAYS * DAY_MS),
              createdAt: now,
              updatedAt: now,
              __v: 0
            }
          },
          { upsert: true }
        );
        created += result.upsertedCount;
      } catch (err) {
        if (err.code !== 11000) throw err; // the app made one at the same moment: keep that one
      }
    }
    console.log(`  backfill-subscriptions: ${created} trial(s) created`);
  },

  // Not undone: by now a trial may have been edited, paid or suspended by the admin, and a
  // restaurant without a subscription is exactly the state this migration fixes.
  async down() {}
};
