// Restaurant staff routes. Every query is limited to req.user's restaurant through scoped(req);
// a restaurantId in params, query or body is ignored (CLAUDE.md rule 3).
const express = require("express");
const mongoose = require("mongoose");
const Order = require("../models/Order");
const { auth, requireRole, scoped } = require("../middleware/auth");
const live = require("../services/live");

const router = express.Router();

router.use(auth, requireRole("manager", "kitchen", "waiter"));

// Guest secrets and internals staff never need
const HIDDEN_FIELDS = "-trackingToken -clientRequestId -__v";
const NOT_FOUND = "Order not found";

// GET /api/v1/staff/orders?status=paid,preparing -> { orders: [...] } newest first
router.get("/orders", async (req, res, next) => {
  try {
    const filter = {};
    const { status } = req.query;

    if (status !== undefined) {
      const wanted = typeof status === "string" ? status.split(",") : null;
      if (!wanted || !wanted.every((s) => Order.STATUSES.includes(s))) {
        return res.status(400).json({ error: "status must be one of: " + Order.STATUSES.join(", ") });
      }
      filter.status = { $in: wanted };
    }

    const orders = await Order.find({ ...filter, ...scoped(req) })
      .select(HIDDEN_FIELDS)
      .sort({ createdAt: -1 })
      .limit(100);

    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/staff/orders/:id -> { order }; another restaurant's order is a 404
router.get("/orders/:id", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: NOT_FOUND });
    }

    const order = await Order.findOne({ _id: req.params.id, ...scoped(req) }).select(HIDDEN_FIELDS);
    if (!order) {
      return res.status(404).json({ error: NOT_FOUND });
    }

    res.json({ order });
  } catch (err) {
    next(err);
  }
});

// Target status -> the one status it may come from, and who may make the move.
const TRANSITIONS = {
  preparing: { from: "paid", roles: ["kitchen", "manager"] },
  ready: { from: "preparing", roles: ["kitchen", "manager"] },
  served: { from: "ready", roles: ["waiter", "manager"] }
};

// PATCH /api/v1/staff/orders/:id/status {status} -> { order }
// One atomic findOneAndUpdate filtered on the expected current status, so when two staff
// tap at once only one matches; the other gets 409.
router.patch("/orders/:id/status", async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (typeof status !== "string" || !Order.STATUSES.includes(status)) {
      return res.status(400).json({ error: "status must be one of: " + Order.STATUSES.join(", ") });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: NOT_FOUND });
    }

    const move = TRANSITIONS[status];
    if (!move) {
      return res.status(409).json({ error: `Staff can't set an order to ${status}` });
    }
    if (!move.roles.includes(req.user.role)) {
      return res.status(403).json({ error: `A ${req.user.role} can't mark an order ${status}` });
    }

    const now = new Date();
    const order = await Order.findOneAndUpdate(
      { _id: req.params.id, status: move.from, ...scoped(req) },
      {
        $set: { status },
        $push: { statusHistory: { status, at: now, byUserId: req.user._id } }
      },
      { new: true }
    ).select(HIDDEN_FIELDS);

    if (order) {
      live.orderUpdated(order);
      return res.json({ order });
    }

    // No match: either not ours (404) or not in the expected status (409).
    const current = await Order.findOne({ _id: req.params.id, ...scoped(req) }).select("status");
    if (!current) {
      return res.status(404).json({ error: NOT_FOUND });
    }
    res.status(409).json({ error: `Order is ${current.status}; it can only become ${status} from ${move.from}` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
