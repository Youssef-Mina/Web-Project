// npm test starts ONE in-memory MongoDB for the whole run (node --test --test-global-setup).
// Each test file then uses its own database on it (test/support/db.js), so files run in
// parallel without sharing data. Before this, every file started its own mongod; with ~30
// starting at once on a busy machine, some missed the 10 s start timeout and every test in
// that file failed.
const { MongoMemoryServer } = require("mongodb-memory-server");

// A cold start (Windows Defender scanning the binary, a slow disk) can take well over 10 s.
const LAUNCH_TIMEOUT_MS = 60_000;

let server;

async function globalSetup() {
  server = await MongoMemoryServer.create({ instance: { launchTimeout: LAUNCH_TIMEOUT_MS } });
  // Inherited by the test files, which run in child processes started after this
  process.env.TEST_MONGO_URI = server.getUri();
}

async function globalTeardown() {
  if (server) await server.stop();
}

module.exports = { globalSetup, globalTeardown, LAUNCH_TIMEOUT_MS };
