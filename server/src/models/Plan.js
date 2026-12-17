// A subscription plan the platform sells (Starter, Growth, Pro...). Each restaurant's
// Subscription points at one (planId). The plan sets what the restaurant may have:
// maxTables / maxManagers (null = unlimited), enforced by services/planLimits.js.
// Money is integer piastres (CLAUDE.md rule 1). Plans are never deleted, so a subscription never points at nothing.
const mongoose = require("mongoose");

const wholeNumber = { validator: Number.isInteger, message: "{PATH} must be a whole number" };

const planSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "name is required"],
      trim: true,
      minlength: [2, "name must be at least 2 characters"],
      maxlength: [40, "name can be at most 40 characters"]
    },
    pricePiastresPerMonth: {
      type: Number,
      required: [true, "pricePiastresPerMonth is required"],
      min: [0, "pricePiastresPerMonth can't be negative"],
      validate: wholeNumber
    },
    // null = unlimited
    maxTables: { type: Number, default: null, min: [1, "maxTables must be at least 1"], validate: { validator: (v) => v === null || Number.isInteger(v), message: "maxTables must be a whole number" } },
    maxManagers: { type: Number, default: null, min: [1, "maxManagers must be at least 1"], validate: { validator: (v) => v === null || Number.isInteger(v), message: "maxManagers must be a whole number" } },
    // What the plan page lists: "Kitchen and waiter screens", ...
    features: {
      type: [{ type: String, trim: true, maxlength: 80 }],
      validate: { validator: (list) => list.length <= 10, message: "a plan can list at most 10 features" }
    }
  },
  { timestamps: true }
);

// One plan per name, whatever the capitals ("growth" = "Growth")
planSchema.index({ name: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

module.exports = mongoose.model("Plan", planSchema);
