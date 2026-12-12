// A restaurant's plan limits its tables and manager accounts. Checked on the server whenever one
// is added or switched back on: only ACTIVE tables / managers count, so switching one off frees a place.
// A restaurant with no plan (an old subscription before the plans migration) has no limits.
// The check and the insert are two steps, so two requests at the very same moment could pass
// together; at this scale that is acceptable, and the next add is refused.
const Subscription = require("../models/Subscription");
const Plan = require("../models/Plan");
const Table = require("../models/Table");
const User = require("../models/User");

class PlanLimitError extends Error {
  constructor(message) {
    super(message);
    this.status = 409;
    this.code = "PLAN_LIMIT";
  }
}

const KINDS = {
  tables: {
    field: "maxTables",
    count: (restaurantId) => Table.countDocuments({ restaurantId, active: true }),
    message: (plan, max) => `The ${plan.name} plan allows up to ${max} active ${max === 1 ? "table" : "tables"}. Switch a table off or ask the platform admin to change the plan.`
  },
  managers: {
    field: "maxManagers",
    count: (restaurantId) => User.countDocuments({ restaurantId, role: "manager", active: true }),
    message: (plan, max) => `The ${plan.name} plan allows ${max} active manager ${max === 1 ? "account" : "accounts"}. Deactivate a manager or change the restaurant's plan first.`
  }
};

// The plan of a restaurant's subscription, or null
async function planOf(restaurantId) {
  const subscription = await Subscription.findOne({ restaurantId }).select("planId").lean();
  return subscription?.planId ? Plan.findById(subscription.planId) : null;
}

// Throws PlanLimitError (409) if `adding` more tables/managers would pass the plan's maximum.
async function assertWithinPlan(restaurantId, kind, adding = 1) {
  const { field, count, message } = KINDS[kind];
  const plan = await planOf(restaurantId);
  const max = plan ? plan[field] : null;
  if (max === null || max === undefined) return;
  if ((await count(restaurantId)) + adding > max) throw new PlanLimitError(message(plan, max));
}

// For a plan change: the first limit the restaurant already passes, as a message, or "".
async function overLimitMessage(restaurantId, plan) {
  for (const [kind, { field, count }] of Object.entries(KINDS)) {
    const max = plan[field];
    if (max === null || max === undefined) continue;
    const used = await count(restaurantId);
    if (used > max) {
      return `The ${plan.name} plan allows ${max} active ${kind} but this restaurant has ${used}. Reduce them first.`;
    }
  }
  return "";
}

module.exports = { PlanLimitError, assertWithinPlan, overLimitMessage, planOf };
