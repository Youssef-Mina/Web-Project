// Guest routes: no login. Everything is looked up from the QR token,
// never from a restaurant id the browser sends.
const express = require("express");
const mongoose = require("mongoose");
const Restaurant = require("../models/Restaurant");
const Table = require("../models/Table");
const Category = require("../models/Category");
const MenuItem = require("../models/MenuItem");
const Order = require("../models/Order");
const { priceOrder, validateItems, PricingError } = require("../services/pricing");

const router = express.Router();

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NOTE = 200;
const NOT_ACTIVE = "This QR code isn't active. Please ask staff.";

// GET /api/public/tables/:qrToken
// -> { restaurant, table, menu: [ { id, name, items: [...] } ] }
router.get("/tables/:qrToken", async (req, res, next) => {
  try {
    const { qrToken } = req.params;

    // Bad shape -> 404 straight away, no database query
    if (!TOKEN_PATTERN.test(qrToken)) {
      return res.status(404).json({ error: NOT_ACTIVE });
    }

    const table = await Table.findOne({ qrToken, active: true })
      .populate("restaurantId", "name slug status currency");

    if (!table || !table.restaurantId) {
      return res.status(404).json({ error: NOT_ACTIVE });
    }

    const restaurant = table.restaurantId; // populated document

    const [categories, items] = await Promise.all([
      Category.find({ restaurantId: restaurant._id, active: true })
        .sort({ sortOrder: 1, name: 1 })
        .select("name"),
      MenuItem.find({ restaurantId: restaurant._id })
        .sort({ sortOrder: 1, name: 1 })
        .select("categoryId name description pricePiastres isAvailable")
    ]);

    // Group dishes under their category; hide empty categories
    const menu = categories
      .map((category) => ({
        id: category._id,
        name: category.name,
        items: items
          .filter((item) => item.categoryId.equals(category._id))
          .map((item) => ({
            id: item._id,
            name: item.name,
            description: item.description,
            pricePiastres: item.pricePiastres,
            isAvailable: item.isAvailable
          }))
      }))
      .filter((category) => category.items.length > 0);

    res.json({
      restaurant: {
        name: restaurant.name,
        slug: restaurant.slug,
        currency: restaurant.currency,
        orderingOpen: restaurant.status === "active"
      },
      table: { number: table.number },
      menu
    });
  } catch (err) {
    next(err); // hand the error to the central error handler
  }
});

function orderReply(order) {
  return {
    orderId: order._id,
    shortCode: order.shortCode,
    trackingToken: order.trackingToken,
    totalPiastres: order.totalPiastres,
    status: order.status
  };
}

// The same clientRequestId again (a double tap, a retry) returns the first order.
// Used from a different table it's a conflict, never another table's order.
function existingOrderReply(order, table, res) {
  if (!order.tableId.equals(table._id)) {
    return res.status(409).json({ error: "This order request was already used" });
  }
  return res.status(200).json(orderReply(order));
}

// POST /api/public/orders
// body { qrToken, items: [{ menuItemId, qty }], note, clientRequestId }
// -> 201 { orderId, shortCode, trackingToken, totalPiastres, status }
router.post("/orders", async (req, res, next) => {
  try {
    const { qrToken, items, note = "", clientRequestId } = req.body ?? {};

    if (typeof qrToken !== "string" || !TOKEN_PATTERN.test(qrToken)) {
      return res.status(400).json({ error: "qrToken is missing or invalid" });
    }
    if (typeof clientRequestId !== "string" || !UUID_PATTERN.test(clientRequestId)) {
      return res.status(400).json({ error: "clientRequestId must be a UUID" });
    }
    if (typeof note !== "string" || note.trim().length > MAX_NOTE) {
      return res.status(400).json({ error: `note must be text of at most ${MAX_NOTE} characters` });
    }
    validateItems(items);

    // Restaurant and table come from the QR token only
    const table = await Table.findOne({ qrToken, active: true }).populate("restaurantId", "status");
    if (!table || !table.restaurantId) {
      return res.status(404).json({ error: NOT_ACTIVE });
    }
    const restaurant = table.restaurantId;
    if (restaurant.status !== "active") {
      return res.status(403).json({ error: "This restaurant isn't taking orders right now." });
    }

    const existing = await Order.findOne({ clientRequestId });
    if (existing) return existingOrderReply(existing, table, res);

    const ids = items.map((item) => item.menuItemId).filter((id) => mongoose.isValidObjectId(id));
    const menuItems = await MenuItem.find({ restaurantId: restaurant._id, _id: { $in: ids } })
      .select("name pricePiastres isAvailable");

    const { lines, totalPiastres } = priceOrder(items, menuItems);

    try {
      const order = await Order.create({
        restaurantId: restaurant._id,
        tableId: table._id,
        tableNumber: table.number,
        items: lines,
        note: note.trim(),
        totalPiastres,
        clientRequestId,
        statusHistory: [{ status: "pending_payment" }]
      });
      return res.status(201).json(orderReply(order));
    } catch (err) {
      // Two identical submits raced past the findOne above: return the one that won.
      if (err.code === 11000 && err.keyPattern?.clientRequestId) {
        const winner = await Order.findOne({ clientRequestId });
        if (winner) return existingOrderReply(winner, table, res);
      }
      throw err;
    }
  } catch (err) {
    if (err instanceof PricingError) {
      const { status, message, code, items } = err;
      return res.status(status).json({ error: message, ...(code && { code }), ...(items && { items }) });
    }
    next(err);
  }
});

module.exports = router;
