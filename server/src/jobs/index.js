// The background jobs, by name. Scheduled by jobs/scheduler.js (inside the API server) and run
// by hand with "npm run job -- <name>" (scripts/job.js). Both go through runJob, so a job never
// runs twice at once, whichever instance or terminal started it.
const { withLock } = require("./lock");
const { expireOrders } = require("./expireOrders");
const { checkSubscriptions } = require("./subscriptions");

const JOBS = {
  "expire-orders": expireOrders,
  subscriptions: checkSubscriptions
};

// -> { ran: true, result } or { ran: false } (another run holds the lock). Throws if the job fails.
// now: the clock the job uses (tests pass a fixed one).
async function runJob(name, { now, log } = {}) {
  const job = JOBS[name];
  if (!job) throw new Error(`Unknown job "${name}". Jobs: ${Object.keys(JOBS).join(", ")}`);
  const prefixed = log || ((message) => console.log(`[job ${name}] ${message}`));
  const outcome = await withLock(name, () => job({ now: now || new Date(), log: prefixed }));
  if (!outcome.ran) prefixed("skipped: another run is in progress");
  return outcome;
}

module.exports = { JOBS, runJob };
