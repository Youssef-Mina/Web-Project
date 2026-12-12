// The laptop demo (docs/demo-day.md). Run from the repo root:
//   npm run demo                      build the client, then serve on port 3000
//   npm run demo:url -- https://...   put the tunnel address into server/.env.demo
//   npm run demo:create-admin         create the platform admin in the demo database
// Everything uses server/.env.demo, never server/.env. No setting's value is printed
// except the public address you typed.
const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const { demoEnvProblem, publicOrigin, setPublicUrls } = require("../services/demoEnv");

const ENV_FILE = ".env.demo";
const ENV_PATH = path.join(__dirname, "..", "..", ENV_FILE);
const PORT = "3000";

const SCRIPTS = { start: "../server", "create-admin": "./createAdmin" };

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readEnvFile() {
  try {
    return fs.readFileSync(ENV_PATH, "utf8");
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return fail(`server/${ENV_FILE} is missing (see docs/demo-day.md, "Once, before demo day")`);
  }
}

function setUrl(value) {
  const origin = publicOrigin(value);
  if (!origin) {
    fail("Give the tunnel address, for example:\n  npm run demo:url -- https://xxxx.trycloudflare.com");
  }
  fs.writeFileSync(ENV_PATH, setPublicUrls(readEnvFile(), origin));
  console.log(`server/${ENV_FILE}: PUBLIC_BASE_URL and PUBLIC_API_URL are now ${origin}`);
  console.log("If the demo server is running, stop it (Ctrl+C) and run: npm run demo");
}

function run(script) {
  const settings = dotenv.parse(readEnvFile());
  const problem = demoEnvProblem(settings);
  if (problem) fail(`server/${ENV_FILE}: ${problem}`);

  // The file wins over variables already set in this terminal.
  Object.assign(process.env, settings, { ENV_FILE, PORT });
  require(script);
}

const [command, argument] = process.argv.slice(2);
if (command === "url") setUrl(argument);
else if (Object.hasOwn(SCRIPTS, command)) run(SCRIPTS[command]);
else fail("Usage: node src/scripts/demo.js start | create-admin | url <https address>");
