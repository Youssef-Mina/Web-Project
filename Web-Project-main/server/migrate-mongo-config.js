// Config for the migrate-mongo CLI, e.g. a new migration file:  npx migrate-mongo create add-something
// To run migrations use npm run migrate:up / migrate:down / migrate:status (src/scripts/migrate.js).
require("./src/config/loadEnv");
const { migrationConfig } = require("./src/config/migrations");

module.exports = migrationConfig(process.env.MONGO_URI);
