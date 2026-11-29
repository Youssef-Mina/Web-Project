// Restaurant staff routes. Every query is limited to req.user's restaurant through scoped(req);
// a restaurantId in params, query or body is ignored (CLAUDE.md rule 3).
const express = require("express");
const mongoose = require("mongoose");
const Order = require("../models/Order");
const { auth, requireRole, scoped } = require("../middleware/auth");

const router = express.Router();

router.use(auth, requireRole("manager", "kitchen", "waiter"));

// Guest secrets and internals staff never need
const HIDDEN_FIELDS = "-trackingToken -clientRequestId -__v";
const NOT_FOUND = "Order not found";

// GET /api/staff/orders?status=paid -> { orders: [...] } newest first
router.get("/orders", async (req, res, next) => {
  try {
    const filter = {};
    const { status } = req.query;

    if (status !== undefined) {
      if (typeof status !== "string" || !Order.STATUSES.includes(status)) {
        return res.status(400).json({ error: "status must be one of: " + Order.STATUSES.join(", ") });
      }
      filter.status = status;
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

// GET /api/staff/orders/:id -> { order }; another restaurant's order is a 404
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

module.exports = router;
