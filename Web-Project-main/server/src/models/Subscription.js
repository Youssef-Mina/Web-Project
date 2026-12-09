// A restaurant's subscription to the platform: exactly one per restaurant.
// This is the platform's own payment stream, separate from meal payments (CLAUDE.md rule 7).
// Only "suspended" stops ordering; trial, active and past_due keep the restaurant open.
// The nightly subscriptions job (src/jobs/subscriptions.js) moves trial/active -> past_due
// after currentPeriodEnd, and past_due -> suspended after 7 days.
const mongoose = require("mongoose");

const STATUSES = ["trial", "active", "past_due", "suspended"];
const TRIAL_DAYS = 14;

const subscriptionSchema = new mongoose.Schema(
  {
    restaurantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      required: [true, "restaurantId is required"],
      unique: true
    },
    plan: {
      type: String,
      required: [true, "plan is required"],
      trim: true,
      minlength: 2,
      maxlength: 40,
      default: "starter"
    },
    // Integer piastres (CLAUDE.md rule 1)
    pricePiastresPerMonth: {
      type: Number,
      required: [true, "pricePiastresPerMonth is required"],
      min: [0, "pricePiastresPerMonth can't be negative"],
      validate: { validator: Number.isInteger, message: "pricePiastresPerMonth must be whole piastres" },
      default: 0
    },
    status: {
      type: String,
      enum: { values: STATUSES, message: "status must be one of: " + STATUSES.join(", ") },
      default: "trial"
    },
    currentPeriodEnd: {
      type: Date,
      required: [true, "currentPeriodEnd is required"]
    },
    // When the status became past_due; only set while it is past_due.
    pastDueSince: { type: Date }
  },
  { timestamps: true }
);

// Admin edits go through save(): keep pastDueSince in step with the status.
subscriptionSchema.pre("save", function (next) {
  if (this.isModified("status")) {
    if (this.status !== "past_due") this.pastDueSince = undefined;
    else if (!this.pastDueSince) this.pastDueSince = new Date();
  }
  next();
});

subscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });

// Every new restaurant starts here
subscriptionSchema.statics.startTrial = function (restaurantId) {
  return this.create({
    restaurantId,
    status: "trial",
    currentPeriodEnd: new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000)
  });
};

const Subscription = mongoose.model("Subscription", subscriptionSchema);
Subscription.STATUSES = STATUSES;
Subscription.TRIAL_DAYS = TRIAL_DAYS;

module.exports = Subscription;
