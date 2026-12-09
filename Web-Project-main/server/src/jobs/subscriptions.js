// Nightly at 02:00 Cairo:
//   1. past_due for over 7 days       -> suspended (guests can no longer order, services/ordering.js)
//   2. trial/active past currentPeriodEnd -> past_due (still open; the 7 days start now)
// Each change is one atomic update filtered on the status it moves from, so an admin edit
// made meanwhile wins. Staff of the restaurant get a live "subscription:updated".
const Subscription = require("../models/Subscription");
const live = require("../services/live");

const DAY_MS = 24 * 60 * 60 * 1000;
const SUSPEND_AFTER_DAYS = 7;
// The job runs once a night, so "over 7 days" is decided a whole night at a time: the run
// exactly 7 nights later (7 days, give or take milliseconds or a DST hour) leaves it past_due,
// and the 8th night suspends it. Half a day keeps that from depending on how late a run starts.
const NIGHT_SLACK_MS = DAY_MS / 2;

async function move(filter, update, from, now, log) {
  const ids = await Subscription.find(filter).select("_id").lean();
  const moved = [];
  for (const { _id } of ids) {
    const sub = await Subscription.findOneAndUpdate(
      { _id, ...filter },
      { ...update, $set: { ...update.$set, updatedAt: now } },
      { new: true, timestamps: false }
    );
    if (!sub) continue;
    live.subscriptionUpdated(sub);
    moved.push({ subscriptionId: String(sub._id), restaurantId: String(sub.restaurantId) });
    log(`subscription ${sub._id} (restaurant ${sub.restaurantId}): ${from} -> ${sub.status}`);
  }
  return moved;
}

// -> { suspended: [...], pastDue: [...], pastDueClockStarted }
async function checkSubscriptions({ now = new Date(), log = console.log } = {}) {
  const suspendBefore = new Date(now.getTime() - SUSPEND_AFTER_DAYS * DAY_MS - NIGHT_SLACK_MS);

  // 1. Suspend first, so nothing that becomes past_due tonight is looked at twice.
  const suspended = await move(
    { status: "past_due", pastDueSince: { $lte: suspendBefore } },
    { $set: { status: "suspended" }, $unset: { pastDueSince: 1 } },
    "past_due", now, log
  );

  // past_due from before pastDueSince existed: its 7 days start tonight rather than never.
  const { modifiedCount: pastDueClockStarted } = await Subscription.updateMany(
    { status: "past_due", pastDueSince: null },
    { $set: { pastDueSince: now } }
  );
  if (pastDueClockStarted) log(`${pastDueClockStarted} past_due subscription(s) had no start date: set to now`);

  // 2. Period over and not renewed.
  const pastDue = await move(
    { status: { $in: ["trial", "active"] }, currentPeriodEnd: { $lt: now } },
    { $set: { status: "past_due", pastDueSince: now } },
    "trial/active", now, log
  );

  log(`${pastDue.length} subscription(s) now past_due, ${suspended.length} suspended`);
  return { pastDue, suspended, pastDueClockStarted };
}

module.exports = { checkSubscriptions, SUSPEND_AFTER_DAYS };
