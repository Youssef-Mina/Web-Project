// The test database for one test file: its own database on the run's shared in-memory MongoDB
// (started by test/support/globalSetup.js). Run a file on its own (node --test test/x.test.js)
// and it starts a private in-memory MongoDB instead.
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { LAUNCH_TIMEOUT_MS } = require("./globalSetup");

let ownServer = null;

// -> the server's URI (no database name in it)
async function testMongoUri() {
  if (process.env.TEST_MONGO_URI) return process.env.TEST_MONGO_URI;
  if (!ownServer) ownServer = await MongoMemoryServer.create({ instance: { launchTimeout: LAUNCH_TIMEOUT_MS } });
  return ownServer.getUri();
}

// A database name no other test file uses (letters, digits and _ only; well under 64 bytes)
function uniqueDbName(prefix = "test") {
  return `${prefix}_${process.pid}_${crypto.randomBytes(4).toString("hex")}`;
}

// Stops the private server, if this file started one
async function stopOwnServer() {
  if (ownServer) await ownServer.stop();
  ownServer = null;
}

// For before(): connect Mongoose to a fresh database of its own
async function connectTestDb() {
  await mongoose.connect(await testMongoUri(), { dbName: uniqueDbName() });
}

// For after(): drop that database and disconnect. Safe after a failed connectTestDb().
async function disconnectTestDb() {
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await stopOwnServer();
}

module.exports = { connectTestDb, disconnectTestDb, testMongoUri, uniqueDbName, stopOwnServer };
