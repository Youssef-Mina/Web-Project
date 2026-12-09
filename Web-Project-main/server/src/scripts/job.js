// Run one background job now, by hand:
//   npm run job -- expire-orders
//   npm run job -- subscriptions
// Uses the same lock as the scheduled runs, so it won't run while the server is running it.
// Live updates are not sent from here (no socket server in this process); open pages catch up
// on their next refetch.
require("../config/loadEnv");
const mongoose = require("mongoose");
const { JOBS, runJob } = require("../jobs");

async function main(name) {
  if (!JOBS[name]) {
    console.error(`Give a job name: npm run job -- <${Object.keys(JOBS).join(" | ")}>`);
    return 1;
  }
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is not set (see server/.env.example)");
    return 1;
  }
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const { ran } = await runJob(name);
    return ran ? 0 : 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main(process.argv[2])
    .then((code) => { process.exitCode = code; })
    .catch((err) => {
      console.error(`Job failed: ${err.message}`);
      process.exitCode = 1;
    });
}

module.exports = { main };
