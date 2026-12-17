// Loads exactly one settings file into process.env: server/.env, or the one named in
// ENV_FILE (the demo scripts set ENV_FILE=.env.demo). Require this before anything else.
const path = require("path");

const envFile = process.env.ENV_FILE || ".env";
require("dotenv").config({ path: path.join(__dirname, "..", "..", envFile) });

// How messages name the file, e.g. "server/.env.demo"
module.exports = { envName: `server/${envFile}` };
