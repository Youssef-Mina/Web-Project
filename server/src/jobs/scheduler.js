// Schedules the background jobs inside the API server (started from server.js only).
// node-cron fires them; runJob's MongoDB lock makes sure only one run happens at a time
// even when several server instances fire at the same moment.
const cron = require("node-cron");
const { runJob } = require("./index");

const TIME_ZONE = "Africa/Cairo";
const SCHEDULES = [
  { name: "expire-orders", cron: "0 * * * *" }, // every hour, on the hour
  { name: "subscriptions", cron: "0 2 * * *" } // every night at 02:00 Cairo time
];

// Off under "node --test" (it sets NODE_TEST_CONTEXT), with NODE_ENV=test, or JOBS_ENABLED=false.
function jobsDisabled(env = process.env) {
  return env.NODE_ENV === "test" || Boolean(env.NODE_TEST_CONTEXT) || env.JOBS_ENABLED === "false";
}

let tasks = [];

function start() {
  if (jobsDisabled()) {
    console.log("Background jobs are off");
    return tasks;
  }
  if (tasks.length) return tasks;
  tasks = SCHEDULES.map(({ name, cron: expression }) =>
    cron.schedule(
      expression,
      // Never let a failed run crash the server: log it, the next run tries again.
      () => runJob(name).catch((err) => console.error(`[job ${name}] failed:`, err.message)),
      { name, timezone: TIME_ZONE, noOverlap: true }
    )
  );
  console.log(`Background jobs scheduled (${TIME_ZONE}): ${SCHEDULES.map((s) => `${s.name} "${s.cron}"`).join(", ")}`);
  return tasks;
}

function stop() {
  for (const task of tasks) task.destroy();
  tasks = [];
}

module.exports = { start, stop, jobsDisabled, SCHEDULES, TIME_ZONE };
