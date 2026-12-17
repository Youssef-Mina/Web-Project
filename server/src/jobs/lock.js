// Run a job only if nobody else is running it: in this process, in another server instance,
// or from "npm run job". The lease lives in MongoDB (JobLock), taken with one atomic upsert.
const crypto = require("crypto");
const os = require("os");
const JobLock = require("../models/JobLock");

// Longer than any run should take. If a run crashes, the job is free again after this.
const LEASE_MS = 10 * 60 * 1000;

// -> true if this owner now holds the lease
async function acquire(name, owner, leaseMs = LEASE_MS) {
  const now = new Date();
  try {
    // Matches only a free lease. A held one doesn't match, so the upsert tries to insert
    // a second document with the same _id and fails with a duplicate key: not acquired.
    await JobLock.findOneAndUpdate(
      { _id: name, lockedUntil: { $lte: now } },
      { $set: { lockedUntil: new Date(now.getTime() + leaseMs), owner, lastStartedAt: now } },
      { upsert: true }
    );
    return true;
  } catch (err) {
    if (err.code === 11000) return false;
    throw err;
  }
}

// Only the owner can release, so a run that outlived its lease can't free someone else's.
function release(name, owner, outcome) {
  return JobLock.updateOne(
    { _id: name, owner },
    { $set: { lockedUntil: new Date(0), lastFinishedAt: new Date(), ...outcome } }
  );
}

// -> { ran: true, result } or { ran: false } when another run holds the lease
async function withLock(name, work, { leaseMs } = {}) {
  const owner = `${os.hostname()}:${process.pid}:${crypto.randomUUID()}`;
  if (!(await acquire(name, owner, leaseMs))) return { ran: false };
  try {
    const result = await work();
    await release(name, owner, { lastSummary: result, lastError: null });
    return { ran: true, result };
  } catch (err) {
    await release(name, owner, { lastError: err.message }).catch(() => {});
    throw err;
  }
}

module.exports = { withLock, LEASE_MS };
