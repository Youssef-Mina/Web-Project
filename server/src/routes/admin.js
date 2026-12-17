// Platform admin routes: across all restaurants, platform_admin only.
// Restaurants (create, rename, suspend), their first manager, staff password resets /
// deactivation, and each restaurant's platform subscription.
const express = require("express");
const mongoose = require("mongoose");
const Restaurant = require("../models/Restaurant");
const Subscription = require("../models/Subscription"); // also used by populate() below
const User = require("../models/User");
const Order = require("../models/Order"); // used by populate() below
const Payment = require("../models/Payment");
const Plan = require("../models/Plan");
const { assertWithinPlan, overLimitMessage } = require("../services/planLimits");
const { auth, requireRole } = require("../middleware/auth");
const { InputError, cleanText, cleanBoolean } = require("../services/input");
const { listOrders } = require("../services/orderList");
const { exportOrders } = require("../services/orderExport");
const { sendCsv, egp, cairoDateTime } = require("../services/csv");
const { exportLimiter } = require("../middleware/rateLimits");
const analyticsRoutes = require("./adminAnalytics");

const router = express.Router();

router.use(auth, requireRole("platform_admin"));
router.use("/analytics", analyticsRoutes);

const RESTAURANT_STATUSES = ["active", "suspended"];
const SLUG_PATTERN = /^[a-z0-9-]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PRICE = 100000000; // 1,000,000 EGP a month is plenty

// ---- input checks --------------------------------------------------------------

function cleanSlug(value) {
  const slug = cleanText(value, "slug", 60).toLowerCase();
  if (!SLUG_PATTERN.test(slug)) throw new InputError("slug may contain only a-z, 0-9 and -");
  return slug;
}

function cleanChoice(value, field, choices) {
  if (!choices.includes(value)) throw new InputError(`${field} must be one of: ${choices.join(", ")}`);
  return value;
}

function cleanEmail(value) {
  const email = cleanText(value, "email", 120).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new InputError("email is not valid");
  return email;
}

function cleanPassword(value) {
  if (typeof value !== "string" || value.length < User.MIN_PASSWORD || value.length > User.MAX_PASSWORD) {
    throw new InputError(`password must be ${User.MIN_PASSWORD}-${User.MAX_PASSWORD} characters`);
  }
  return value;
}

function cleanPrice(value) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_PRICE) {
    throw new InputError("pricePiastresPerMonth must be a whole number of piastres, 0 or more");
  }
  return value;
}

function cleanDate(value, field) {
  const date = typeof value === "string" ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw new InputError(`${field} must be an ISO date`);
  return date;
}

function requireChanges(changes, fields) {
  if (Object.keys(changes).length === 0) throw new InputError(`Send at least one of: ${fields}`);
}

const slugTaken = (err) => err.code === 11000 && err.keyPattern?.slug;
const SLUG_TAKEN = "That slug is already used by another restaurant";

// ---- replies -------------------------------------------------------------------

const subscriptionReply = (s) => s && ({
  _id: s._id,
  restaurantId: s.restaurantId,
  planId: s.planId || null,
  plan: s.plan,
  pricePiastresPerMonth: s.pricePiastresPerMonth,
  status: s.status,
  currentPeriodEnd: s.currentPeriodEnd,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt
});

const restaurantReply = (r, subscription) => ({
  _id: r._id,
  name: r.name,
  slug: r.slug,
  status: r.status,
  currency: r.currency,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  subscription: subscriptionReply(subscription) || null
});

const userReply = (u) => ({
  _id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  active: u.active,
  restaurantId: u.restaurantId
});

async function findById(Model, id) {
  return mongoose.isValidObjectId(id) ? Model.findById(id) : null;
}

// ---- restaurants ---------------------------------------------------------------

// GET /api/v1/admin/restaurants -> { restaurants: [{ ..., subscription }] }
router.get("/restaurants", async (req, res, next) => {
  try {
    const [restaurants, subscriptions] = await Promise.all([
      Restaurant.find().sort({ name: 1 }),
      Subscription.find()
    ]);
    const byRestaurant = new Map(subscriptions.map((s) => [String(s.restaurantId), s]));
    res.json({ restaurants: restaurants.map((r) => restaurantReply(r, byRestaurant.get(String(r._id)))) });
  } catch (err) {
    next(err);
  }
});

// What the Restaurants page shows: the platform's suspension first, then the subscription.
function shownStatus(restaurant, subscription) {
  if (restaurant.status === "suspended" || subscription?.status === "suspended") return "Suspended";
  if (subscription?.status === "past_due") return "Past due";
  return "Live";
}

// GET /api/v1/admin/restaurants/export.csv?status=Live|Past due|Suspended&q=text
// -> CSV of the restaurants the page shows with the same status filter and search.
router.get("/restaurants/export.csv", exportLimiter, async (req, res, next) => {
  try {
    const { status, q, ...extra } = req.query;
    if (Object.keys(extra).length) throw new InputError(`Unknown query parameter: ${Object.keys(extra)[0]}`);
    if (status !== undefined && !["Live", "Past due", "Suspended"].includes(status)) {
      throw new InputError("status must be one of: Live, Past due, Suspended");
    }
    if (q !== undefined && (typeof q !== "string" || q.length > 80)) throw new InputError("q must be text of at most 80 characters");

    const [restaurants, subscriptions] = await Promise.all([Restaurant.find().sort({ name: 1 }), Subscription.find()]);
    const subs = new Map(subscriptions.map((s) => [String(s.restaurantId), s]));
    const term = (q ?? "").trim().toLowerCase();
    const rows = restaurants
      .filter((r) => (!status || shownStatus(r, subs.get(String(r._id))) === status)
        && (!term || r.name.toLowerCase().includes(term) || r.slug.includes(term)))
      .map((r) => {
        const s = subs.get(String(r._id));
        return [
          r.name, r.slug, shownStatus(r, s), s ? s.plan : "", s ? egp(s.pricePiastresPerMonth) : "",
          s ? s.status.replace("_", " ") : "", s ? cairoDateTime(s.currentPeriodEnd).slice(0, 10) : ""
        ];
      });
    await sendCsv(res, {
      filename: `restaurants-${new Date().toISOString().slice(0, 10)}.csv`,
      headers: ["Restaurant", "Slug", "Status", "Plan", "Monthly price (EGP)", "Subscription", "Next renewal"],
      rows
    });
  } catch (err) {
    if (res.headersSent) return res.destroy(err);
    next(err);
  }
});

// POST /api/v1/admin/restaurants { name, slug, status? } -> 201 { restaurant } with a trial subscription
router.post("/restaurants", async (req, res, next) => {
  try {
    const body = req.body || {};
    const fields = { name: cleanText(body.name, "name", 80), slug: cleanSlug(body.slug) };
    if (body.status !== undefined) fields.status = cleanChoice(body.status, "status", RESTAURANT_STATUSES);

    const restaurant = await Restaurant.create(fields);
    let subscription;
    try {
      subscription = await Subscription.startTrial(restaurant._id);
    } catch (err) {
      await Restaurant.deleteOne({ _id: restaurant._id }); // never leave a restaurant without one
      throw err;
    }
    res.status(201).json({ restaurant: restaurantReply(restaurant, subscription) });
  } catch (err) {
    if (slugTaken(err)) return res.status(409).json({ error: SLUG_TAKEN });
    next(err);
  }
});

// PATCH /api/v1/admin/restaurants/:id { name?, slug?, status? } -> { restaurant }
router.patch("/restaurants/:id", async (req, res, next) => {
  try {
    const body = req.body || {};
    const changes = {};
    if (body.name !== undefined) changes.name = cleanText(body.name, "name", 80);
    if (body.slug !== undefined) changes.slug = cleanSlug(body.slug);
    if (body.status !== undefined) changes.status = cleanChoice(body.status, "status", RESTAURANT_STATUSES);
    requireChanges(changes, "name, slug, status");

    const restaurant = await findById(Restaurant, req.params.id);
    if (!restaurant) return res.status(404).json({ error: "Restaurant not found" });

    Object.assign(restaurant, changes);
    await restaurant.save();
    const subscription = await Subscription.findOne({ restaurantId: restaurant._id });
    res.json({ restaurant: restaurantReply(restaurant, subscription) });
  } catch (err) {
    if (slugTaken(err)) return res.status(409).json({ error: SLUG_TAKEN });
    next(err);
  }
});

// POST /api/v1/admin/restaurants/:id/managers { name, email, password } -> 201 { user }
// The password is temporary: the admin hands it over and the manager changes it later.
router.post("/restaurants/:id/managers", async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = cleanText(body.name, "name", 80);
    const email = cleanEmail(body.email);
    const password = cleanPassword(body.password);

    const restaurant = await findById(Restaurant, req.params.id);
    if (!restaurant) return res.status(404).json({ error: "Restaurant not found" });

    await assertWithinPlan(restaurant._id, "managers"); // 409 when the plan's manager limit is reached

    const user = new User({ name, email, role: "manager", restaurantId: restaurant._id });
    user.password = password; // hashed in pre("save")
    await user.save();
    res.status(201).json({ user: userReply(user) });
  } catch (err) {
    if (err.code === 11000 && err.keyPattern?.email) {
      return res.status(409).json({ error: "That email is already used by another account" });
    }
    next(err);
  }
});

// GET /api/v1/admin/restaurants/:id/users -> { users }, so the admin can pick whom to reset
router.get("/restaurants/:id/users", async (req, res, next) => {
  try {
    const restaurant = await findById(Restaurant, req.params.id);
    if (!restaurant) return res.status(404).json({ error: "Restaurant not found" });

    const users = await User.find({ restaurantId: restaurant._id }).sort({ name: 1 });
    res.json({ users: users.map(userReply) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/admin/users/:id { password?, active? } -> { user }
// Restaurant staff only. Either change logs out every existing session (tokenVersion).
router.patch("/users/:id", async (req, res, next) => {
  try {
    const body = req.body || {};
    const changes = {};
    if (body.password !== undefined) changes.password = cleanPassword(body.password);
    if (body.active !== undefined) changes.active = cleanBoolean(body.active, "active");
    requireChanges(changes, "password, active");

    const user = await findById(User, req.params.id);
    if (!user || user.role === "platform_admin") return res.status(404).json({ error: "User not found" });

    // Switching a manager back on must fit the plan too
    if (changes.active === true && !user.active && user.role === "manager") {
      await assertWithinPlan(user.restaurantId, "managers");
    }
    if (changes.active !== undefined) user.active = changes.active;
    if (changes.password !== undefined) user.password = changes.password;
    await user.save();
    res.json({ user: userReply(user) });
  } catch (err) {
    next(err);
  }
});

// ---- payments and refunds ------------------------------------------------------

// GET /api/v1/admin/payments/summary -> { needsRefund: <number of payments flagged needsRefund> }
router.get("/payments/summary", async (req, res, next) => {
  try {
    res.json({ needsRefund: await Payment.countDocuments({ needsRefund: true }) });
  } catch (err) {
    next(err);
  }
});

const REFUND_REASONS = {
  order_expired: "Order had expired",
  order_already_paid: "Order was already paid"
};

const paymentReply = (p) => ({
  _id: p._id,
  orderCode: p.orderId?.shortCode ?? null,
  restaurant: p.restaurantId ? { _id: p.restaurantId._id, name: p.restaurantId.name } : null,
  amountPiastres: p.amountPiastres,
  needsRefund: p.needsRefund === true,
  reason: p.refundReason ? REFUND_REASONS[p.refundReason] : null,
  refundNote: p.refundNote ?? null,
  refundedAt: p.refundedAt ?? null,
  receivedAt: p.receivedAt
});

// GET /api/v1/admin/payments?needsRefund=true
//   -> { payments: [paymentReply] }
// Newest first, at most 200. Without needsRefund=true it lists successful payments too.
router.get("/payments", async (req, res, next) => {
  try {
    const { needsRefund } = req.query;
    if (needsRefund !== undefined && needsRefund !== "true") {
      return res.status(400).json({ error: "needsRefund can only be true" });
    }
    const payments = await Payment.find(needsRefund ? { needsRefund: true } : { success: true })
      .populate("orderId", "shortCode")
      .populate("restaurantId", "name")
      .sort({ receivedAt: -1 })
      .limit(200);
    res.json({ payments: payments.map(paymentReply) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/admin/payments/:id { needsRefund: false, refundNote } -> { payment }
// "Mark refunded", after refunding in Paymob. Records who and when. One atomic update on
// needsRefund: true, so it can only be done once (a second try is 409).
router.patch("/payments/:id", async (req, res, next) => {
  try {
    const body = req.body || {};
    if (body.needsRefund !== false) throw new InputError("needsRefund must be false");
    const refundNote = cleanText(body.refundNote, "refundNote", 200);

    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Payment not found" });
    const payment = await Payment.findOneAndUpdate(
      { _id: req.params.id, needsRefund: true },
      { $set: { needsRefund: false, refundNote, refundedAt: new Date(), refundedBy: req.user._id } },
      { new: true }
    ).populate("orderId", "shortCode").populate("restaurantId", "name");
    if (!payment) {
      const exists = await Payment.exists({ _id: req.params.id });
      return exists
        ? res.status(409).json({ error: "This payment doesn't need a refund" })
        : res.status(404).json({ error: "Payment not found" });
    }
    res.json({ payment: paymentReply(payment) });
  } catch (err) {
    next(err);
  }
});

// ---- orders --------------------------------------------------------------------

// GET /api/v1/admin/orders/export.csv?restaurantId&status&from&to&minTotal&maxTotal&q&sort -> CSV, max 10,000 rows
router.get("/orders/export.csv", exportLimiter, async (req, res, next) => {
  try {
    await exportOrders(res, req.query, { admin: true });
  } catch (err) {
    if (res.headersSent) return res.destroy(err);
    next(err);
  }
});

// GET /api/v1/admin/orders?page&limit&restaurantId&status&from&to&minTotal&maxTotal&q&sort
// -> { items, page, limit, total, pages } (checks: services/orderList.js)
router.get("/orders", async (req, res, next) => {
  try {
    res.json(await listOrders(req.query, { admin: true }));
  } catch (err) {
    next(err);
  }
});

// ---- subscriptions -------------------------------------------------------------

// GET /api/v1/admin/subscriptions -> { subscriptions: [{ ..., restaurant: { name, slug, status } }] }
router.get("/subscriptions", async (req, res, next) => {
  try {
    const subscriptions = await Subscription.find()
      .populate("restaurantId", "name slug status")
      .sort({ currentPeriodEnd: 1 });
    res.json({
      subscriptions: subscriptions.map((s) => {
        const r = s.restaurantId; // populated (null if the restaurant is gone)
        return {
          ...subscriptionReply(s),
          restaurantId: r ? r._id : null,
          restaurant: r ? { name: r.name, slug: r.slug, status: r.status } : null
        };
      })
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/admin/subscriptions/:id { planId?, pricePiastresPerMonth?, status?, currentPeriodEnd? }
// Changing planId also copies the plan's name; the price becomes the plan's unless one is sent too.
// A plan the restaurant already outgrows (more active tables or managers than it allows) is a 409.
router.patch("/subscriptions/:id", async (req, res, next) => {
  try {
    const body = req.body || {};
    if (body.plan !== undefined) throw new InputError("Change the plan with planId; its name comes from the plan");
    const changes = {};
    if (body.pricePiastresPerMonth !== undefined) changes.pricePiastresPerMonth = cleanPrice(body.pricePiastresPerMonth);
    if (body.status !== undefined) changes.status = cleanChoice(body.status, "status", Subscription.STATUSES);
    if (body.currentPeriodEnd !== undefined) changes.currentPeriodEnd = cleanDate(body.currentPeriodEnd, "currentPeriodEnd");
    requireChanges({ ...changes, ...(body.planId !== undefined && { planId: 1 }) }, "planId, pricePiastresPerMonth, status, currentPeriodEnd");

    const subscription = await findById(Subscription, req.params.id);
    if (!subscription) return res.status(404).json({ error: "Subscription not found" });

    if (body.planId !== undefined) {
      const plan = typeof body.planId === "string" ? await findById(Plan, body.planId) : null;
      if (!plan) return res.status(404).json({ error: "Plan not found" });
      if (String(subscription.planId) !== String(plan._id)) {
        const problem = await overLimitMessage(subscription.restaurantId, plan);
        if (problem) return res.status(409).json({ error: problem, code: "PLAN_LIMIT" });
        subscription.planId = plan._id;
        subscription.plan = plan.name;
        if (changes.pricePiastresPerMonth === undefined) changes.pricePiastresPerMonth = plan.pricePiastresPerMonth;
      }
    }

    Object.assign(subscription, changes);
    await subscription.save();
    res.json({ subscription: subscriptionReply(subscription) });
  } catch (err) {
    next(err);
  }
});

// ---- plans ---------------------------------------------------------------------

const MAX_TABLES_LIMIT = 1000;
const MAX_MANAGERS_LIMIT = 100;

// null = unlimited
function cleanLimit(value, field, max) {
  if (value === null) return null;
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new InputError(`${field} must be a whole number from 1 to ${max}, or null for unlimited`);
  }
  return value;
}

function cleanFeatures(value) {
  if (!Array.isArray(value) || value.length > 10) throw new InputError("features must be a list of at most 10 lines");
  return value.map((line) => {
    if (typeof line !== "string" || !line.trim() || line.trim().length > 80) {
      throw new InputError("each feature must be text of 1 to 80 characters");
    }
    return line.trim();
  });
}

function pickPlanFields(body) {
  const fields = {};
  if (body.name !== undefined) fields.name = cleanText(body.name, "name", 40);
  if (body.pricePiastresPerMonth !== undefined) fields.pricePiastresPerMonth = cleanPrice(body.pricePiastresPerMonth);
  if (body.maxTables !== undefined) fields.maxTables = cleanLimit(body.maxTables, "maxTables", MAX_TABLES_LIMIT);
  if (body.maxManagers !== undefined) fields.maxManagers = cleanLimit(body.maxManagers, "maxManagers", MAX_MANAGERS_LIMIT);
  if (body.features !== undefined) fields.features = cleanFeatures(body.features);
  return fields;
}

const planReply = (p, restaurantCount) => ({
  _id: p._id,
  name: p.name,
  pricePiastresPerMonth: p.pricePiastresPerMonth,
  maxTables: p.maxTables ?? null,
  maxManagers: p.maxManagers ?? null,
  features: p.features,
  restaurantCount,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt
});

const planNameTaken = (err) => err.code === 11000 && err.keyPattern?.name;
const PLAN_NAME_TAKEN = "A plan with that name already exists";

// GET /api/v1/admin/plans -> { plans: [{ ..., restaurantCount }] } cheapest first
router.get("/plans", async (req, res, next) => {
  try {
    const [plans, counts] = await Promise.all([
      Plan.find().sort({ pricePiastresPerMonth: 1, name: 1 }),
      Subscription.aggregate([{ $match: { planId: { $ne: null } } }, { $group: { _id: "$planId", n: { $sum: 1 } } }])
    ]);
    const byPlan = new Map(counts.map((c) => [String(c._id), c.n]));
    res.json({ plans: plans.map((p) => planReply(p, byPlan.get(String(p._id)) ?? 0)) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/admin/plans { name, pricePiastresPerMonth, maxTables?, maxManagers?, features? } -> 201 { plan }
router.post("/plans", async (req, res, next) => {
  try {
    const fields = pickPlanFields(req.body || {});
    if (fields.name === undefined) throw new InputError("name is required");
    if (fields.pricePiastresPerMonth === undefined) throw new InputError("pricePiastresPerMonth is required");
    const plan = await Plan.create(fields);
    res.status(201).json({ plan: planReply(plan, 0) });
  } catch (err) {
    if (planNameTaken(err)) return res.status(409).json({ error: PLAN_NAME_TAKEN });
    next(err);
  }
});

// PATCH /api/v1/admin/plans/:id { name?, pricePiastresPerMonth?, maxTables?, maxManagers?, features? } -> { plan }
// A new price applies to restaurants that move onto the plan from now on; what they pay today stays.
// A rename updates the plan name shown on its subscriptions. Lower limits don't switch anything off:
// they are checked the next time a restaurant adds a table or manager.
router.patch("/plans/:id", async (req, res, next) => {
  try {
    const fields = pickPlanFields(req.body || {});
    requireChanges(fields, "name, pricePiastresPerMonth, maxTables, maxManagers, features");

    const plan = await findById(Plan, req.params.id);
    if (!plan) return res.status(404).json({ error: "Plan not found" });
    Object.assign(plan, fields);
    await plan.save();
    if (fields.name !== undefined) await Subscription.updateMany({ planId: plan._id }, { $set: { plan: plan.name } });
    const restaurantCount = await Subscription.countDocuments({ planId: plan._id });
    res.json({ plan: planReply(plan, restaurantCount) });
  } catch (err) {
    if (planNameTaken(err)) return res.status(409).json({ error: PLAN_NAME_TAKEN });
    next(err);
  }
});

module.exports = router;
