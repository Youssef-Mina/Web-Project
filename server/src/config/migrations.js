// Settings for migrate-mongo (server/migrations). Used by npm run migrate:* (src/scripts/migrate.js),
// by the migrate-mongo CLI (server/migrate-mongo-config.js) and by the tests.
const path = require("path");
const { databaseName } = require("../services/demoEnv");

const MIGRATIONS_DIR = path.join(__dirname, "..", "..", "migrations");

// dbName overrides the database in the URI. Without either, the driver uses "test", like Mongoose.
function migrationConfig(mongoUri, dbName) {
  return {
    mongodb: {
      url: mongoUri,
      databaseName: dbName || databaseName(mongoUri) || undefined,
      options: {}
    },
    migrationsDir: MIGRATIONS_DIR, // absolute, so it works from any folder
    changelogCollectionName: "changelog", // one document per applied migration
    // migrate-mongo's own lock is off (lockTtl 0): it starts a createIndex without awaiting it, which
    // can fail when the connection closes. src/scripts/migrate.js takes its own lock instead.
    lockTtl: 0,
    migrationFileExtension: ".js",
    useFileHash: false,
    moduleSystem: "commonjs"
  };
}

module.exports = { migrationConfig, MIGRATIONS_DIR };
