// Database migrations (migrate-mongo, files in server/migrations):
//   npm run migrate:status   which migrations ran on this database, and which are PENDING
//   npm run migrate:up       runs every PENDING migration, oldest first
//   npm run migrate:down     undoes the LAST applied migration only
// Add  -- --demo  to use server/.env.demo (database qr_ordering_demo), e.g. npm run migrate:up -- --demo
// Every migration is safe to run again. Prints the database name only, never the connection string.
const ACTIONS = ["up", "down", "status"];

// While up or down runs, a second run (another terminal, a deploy) refuses to start.
// A crashed run's lock lapses after LOCK_MINUTES.
const LOCK_COLLECTION = "migration_lock";
const LOCK_ID = "migrate";
const LOCK_MINUTES = 10;

async function withLock(db, work) {
  const locks = db.collection(LOCK_COLLECTION);
  const now = new Date();
  try {
    // Takes a free or lapsed lock in one atomic step; a held one makes the upsert's insert clash (11000)
    await locks.updateOne(
      { _id: LOCK_ID, lockedUntil: { $lt: now } },
      { $set: { lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60 * 1000), startedAt: now } },
      { upsert: true }
    );
  } catch (err) {
    if (err.code !== 11000) throw err;
    throw new Error(`another migration run holds the lock (${LOCK_COLLECTION}); try again in a few minutes`);
  }
  try {
    return await work();
  } finally {
    await locks.deleteOne({ _id: LOCK_ID });
  }
}

// action: "up" | "down" | "status"; config: from src/config/migrations.js
async function migrate(action, config) {
  if (!ACTIONS.includes(action)) throw new Error(`Unknown action "${action}". Use: ${ACTIONS.join(", ")}`);
  // migrate-mongo is an ES module: load it with import()
  const { config: migrateConfig, database, up, down, status } = await import("migrate-mongo");
  migrateConfig.set(config);
  const { db, client } = await database.connect();
  try {
    if (action === "up") return { database: db.databaseName, applied: await withLock(db, () => up(db, client)) };
    if (action === "down") return { database: db.databaseName, reverted: await withLock(db, () => down(db, client)) };
    return { database: db.databaseName, status: await status(db) };
  } finally {
    await client.close();
  }
}

async function main() {
  const action = process.argv[2];
  const demo = process.argv.includes("--demo");
  if (demo) process.env.ENV_FILE = ".env.demo";
  const { envName } = require("../config/loadEnv");
  const { migrationConfig } = require("../config/migrations");
  const { databaseName, DEMO_DATABASE } = require("../services/demoEnv");

  if (!ACTIONS.includes(action)) {
    console.error(`Usage: node src/scripts/migrate.js <${ACTIONS.join("|")}> [--demo]`);
    process.exitCode = 1;
    return;
  }
  if (!process.env.MONGO_URI) {
    console.error(`MONGO_URI is missing in ${envName}`);
    process.exitCode = 1;
    return;
  }
  if (demo && databaseName(process.env.MONGO_URI) !== DEMO_DATABASE) {
    console.error(`--demo: MONGO_URI in ${envName} must name the database ${DEMO_DATABASE}`);
    process.exitCode = 1;
    return;
  }

  const result = await migrate(action, migrationConfig(process.env.MONGO_URI));
  console.log(`Database: ${result.database} (${envName})`);
  if (result.applied) {
    if (!result.applied.length) console.log("Nothing to do: every migration has already run.");
    for (const file of result.applied) console.log(`  applied   ${file}`);
  }
  if (result.reverted) {
    if (!result.reverted.length) console.log("Nothing to undo: no migration has run.");
    for (const file of result.reverted) console.log(`  undone    ${file}`);
  }
  if (result.status) {
    for (const { fileName, appliedAt } of result.status) {
      const when = appliedAt; // an ISO time or "PENDING"
      console.log(`  ${when.padEnd(24)}  ${fileName}`);
    }
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`migrate ${process.argv[2] || ""} failed: ${err.message}`);
    if (err.migrated?.length) console.error(`Applied before the failure: ${err.migrated.join(", ")}`);
    process.exitCode = 1;
  });
}

module.exports = { migrate, ACTIONS };
