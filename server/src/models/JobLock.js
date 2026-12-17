// One document per background job (src/jobs): a lease that only one run holds at a time,
// across every server instance and manual run that shares this database,
// plus what the last run did.
const mongoose = require("mongoose");

const jobLockSchema = new mongoose.Schema(
  {
    _id: { type: String, required: [true, "job name is required"], trim: true },
    // Held while lockedUntil is in the future. A run that crashes frees it when the lease ends.
    lockedUntil: { type: Date, required: true },
    owner: { type: String, trim: true },
    lastStartedAt: { type: Date },
    lastFinishedAt: { type: Date },
    lastSummary: { type: mongoose.Schema.Types.Mixed },
    lastError: { type: String, trim: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model("JobLock", jobLockSchema);
