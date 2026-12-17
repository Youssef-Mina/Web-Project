// Guest routes: no login. Everything is looked up from the QR token,
// never from a restaurant id the browser sends.
const express = require("express");
const mongoose = require("mongoose");
const Restaurant = require("../models/Restaurant");
const Table = require("../models/Table");
const Category = require("../models/Category");
const MenuItem = require("../models/MenuItem");
const Order = require("../models/Order");
const Rating = require("../models/Rating");
const {
  priceOrder, validateItems, unavailableMessage, PricingError
} = require("../services/pricing");
const { loadOrderableItems, NOT_HIDDEN } = require("../services/menuAvailability");
const paymob = require("../services/paymob");
const { isOrderingOpen, CLOSED_MESSAGE } = require("../services/ordering");
const { guestWriteLimiter, orderLimiter, payLimiter, ratingLimiter } = require("../middleware/rateLimits");

const router = express.Router();

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NOTE = 200;
const NOT_ACTIVE = "This QR code isn't active. Please ask staff.";

// GET /api/v1/public/tables/:qrToken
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

    const [categories, items, orderingOpen] = await Promise.all([
      Category.find({ restaurantId: restaurant._id, active: true })
        .sort({ sortOrder: 1, name: 1 })
        .select("name"),
      // Hidden items are left out; sold-out ones stay (the app greys them)
      MenuItem.find({ restaurantId: restaurant._id, ...NOT_HIDDEN })
        .sort({ sortOrder: 1, name: 1 })
        .select("categoryId name description pricePiastres isAvailable imageUrl"),
      isOrderingOpen(restaurant)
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
            isAvailable: item.isAvailable,
            imageUrl: item.imageUrl || ""
          }))
      }))
      .filter((category) => category.items.length > 0);

    res.json({
      restaurant: {
        name: restaurant.name,
        slug: restaurant.slug,
        currency: restaurant.currency,
        orderingOpen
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

// POST /api/v1/public/orders
// body { qrToken, items: [{ menuItemId, qty }], note, clientRequestId }
// -> 201 { orderId, shortCode, trackingToken, totalPiastres, status }
router.post("/orders", guestWriteLimiter, orderLimiter, async (req, res, next) => {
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
    if (!(await isOrderingOpen(restaurant))) {
      return res.status(403).json({ error: CLOSED_MESSAGE });
    }

    const existing = await Order.findOne({ clientRequestId });
    if (existing) return existingOrderReply(existing, table, res);

    const ids = items.map((item) => item.menuItemId).filter((id) => mongoose.isValidObjectId(id));
    // isAvailable is false if the item is sold out, hidden, or in a hidden category
    const menuItems = await loadOrderableItems(restaurant._id, ids);

    const { lines, totalPiastres } = priceOrder(items, menuItems);

    try {
      const order = await Order.createWithUniqueShortCode({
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

const ORDER_NOT_FOUND = "Order not found";
const LINK_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const LINK_LIFETIME_DAYS = 30;
const LINK_EXPIRED = `This link expired after ${LINK_LIFETIME_DAYS} days`;
// A guest may (re)start paying from these statuses. Never from paid or later.
const PAYABLE = ["pending_payment", "payment_failed"];
const EXPIRED_MESSAGE = "This order expired. Please order again.";

// GET /api/v1/public/orders/:id?t=<trackingToken>
// -> { orderId, shortCode, status, table: { number }, items, totalPiastres }
router.get("/orders/:id", async (req, res, next) => {
  try {
    const { id } = req.params;
    const { t } = req.query;
    // Missing, malformed or wrong token: all look like "no such order"
    if (typeof t !== "string" || !TOKEN_PATTERN.test(t) || !mongoose.isValidObjectId(id)) {
      return res.status(404).json({ error: ORDER_NOT_FOUND });
    }
    const order = await Order.findOne({ _id: id, trackingToken: t }).populate("restaurantId", "name");
    if (!order) {
      return res.status(404).json({ error: ORDER_NOT_FOUND });
    }
    // The link (tracking token) stops working 30 days after the order was placed
    if (Date.now() - order.createdAt.getTime() > LINK_LIFETIME_MS) {
      return res.status(404).json({ error: LINK_EXPIRED });
    }
    const rating = order.status === "served" ? await Rating.findOne({ orderId: order._id }).select("stars").lean() : null;
    res.json({
      orderId: order._id,
      shortCode: order.shortCode,
      status: order.status,
      rating: rating ? { stars: rating.stars } : null,
      restaurant: { name: order.restaurantId ? order.restaurantId.name : "" },
      placedAt: order.createdAt,
      paidAt: order.paidAt || null,
      table: { number: order.tableNumber },
      items: order.items.map((line) => ({
        name: line.name,
        qty: line.qty,
        unitPricePiastres: line.unitPricePiastres,
        lineTotalPiastres: line.lineTotalPiastres
      })),
      totalPiastres: order.totalPiastres
    });
  } catch (err) {
    next(err);
  }
});

const MAX_COMMENT = 300;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

// POST /api/v1/public/orders/:id/rating
// body { trackingToken, stars: 1-5, comment? (max 300) } -> 201 { rating: { stars } }
// Only a served order, only once (a second try is 409), never edited. The trackingToken proves it is
// the guest's order; the restaurant comes from the order, never from the body.
router.post("/orders/:id/rating", guestWriteLimiter, ratingLimiter, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { trackingToken, stars, comment = "" } = req.body ?? {};

    if (typeof trackingToken !== "string" || !TOKEN_PATTERN.test(trackingToken)) {
      return res.status(400).json({ error: "trackingToken is missing or invalid" });
    }
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({ error: "stars must be a whole number from 1 to 5" });
    }
    if (typeof comment !== "string" || comment.trim().length > MAX_COMMENT || CONTROL_CHARS.test(comment)) {
      return res.status(400).json({ error: `comment must be plain text of at most ${MAX_COMMENT} characters` });
    }
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ error: ORDER_NOT_FOUND });
    }

    const order = await Order.findOne({ _id: id, trackingToken }).select("restaurantId status createdAt");
    if (!order || Date.now() - order.createdAt.getTime() > LINK_LIFETIME_MS) {
      return res.status(404).json({ error: ORDER_NOT_FOUND });
    }
    if (order.status !== "served") {
      return res.status(409).json({ error: "You can rate an order once it has been served" });
    }

    try {
      const rating = await Rating.create({
        restaurantId: order.restaurantId,
        orderId: order._id,
        stars,
        comment: comment.trim()
      });
      return res.status(201).json({ rating: { stars: rating.stars } });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ error: "This order has already been rated" });
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// Lines of the order that are now gone, sold out, hidden, or in a hidden category.
async function unavailableLines(order) {
  const menuItems = await loadOrderableItems(order.restaurantId, order.items.map((line) => line.menuItemId));
  const available = new Set(menuItems.filter((item) => item.isAvailable).map((item) => String(item._id)));
  return order.items.filter((line) => !available.has(String(line.menuItemId)));
}

// POST /api/v1/public/orders/:id/pay
// body { trackingToken } -> 200 { checkoutUrl }
// Only starts a Paymob checkout. The order becomes paid only from a verified Paymob callback.
router.post("/orders/:id/pay", guestWriteLimiter, payLimiter, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { trackingToken } = req.body ?? {};

    if (typeof trackingToken !== "string" || !TOKEN_PATTERN.test(trackingToken)) {
      return res.status(400).json({ error: "trackingToken is missing or invalid" });
    }
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ error: ORDER_NOT_FOUND });
    }

    // A wrong token looks exactly like a missing order
    const order = await Order.findOne({ _id: id, trackingToken }).select("+paymobClientSecret");
    if (!order) {
      return res.status(404).json({ error: ORDER_NOT_FOUND });
    }
    if (order.status === "expired") {
      return res.status(409).json({ error: EXPIRED_MESSAGE });
    }
    if (!PAYABLE.includes(order.status)) {
      return res.status(409).json({ error: "This order is not waiting for payment" });
    }
    const restaurant = await Restaurant.findById(order.restaurantId).select("status");
    if (!(await isOrderingOpen(restaurant))) {
      return res.status(403).json({ error: CLOSED_MESSAGE });
    }

    const missing = await unavailableLines(order);
    if (missing.length) {
      return res.status(409).json({
        error: unavailableMessage(missing.map((line) => line.name)),
        code: "ITEMS_UNAVAILABLE",
        items: missing.map((line) => ({ id: String(line.menuItemId), name: line.name }))
      });
    }

    // Still waiting on the current attempt: a second "Pay" reuses it.
    if (order.status === "pending_payment" && order.paymobClientSecret) {
      return res.json({ checkoutUrl: paymob.checkoutUrlFor(order.paymobClientSecret) });
    }

    // New attempt (first one, or a retry after payment_failed) with its own reference.
    const attemptCount = order.paymentAttempts.length;
    const reference = paymob.attemptReference(order._id, attemptCount + 1);

    let payment;
    try {
      payment = await paymob.createPayment(order, reference); // amount = order.totalPiastres from the DB
    } catch (err) {
      // A double tap raced us: the other request created this attempt and saved it.
      const winner = await Order.findById(order._id).select("+paymobClientSecret");
      if (winner?.status === "pending_payment" && winner.paymobClientSecret
        && winner.paymentAttempts.length > attemptCount) {
        return res.json({ checkoutUrl: paymob.checkoutUrlFor(winner.paymobClientSecret) });
      }
      throw err;
    }

    // Saved only if nothing changed since we read the order (same status, same attempt count).
    const update = {
      $set: {
        status: "pending_payment",
        paymobOrderId: payment.paymobOrderId,
        paymobClientSecret: payment.clientSecret
      },
      $push: { paymentAttempts: { reference, paymobOrderId: payment.paymobOrderId } }
    };
    if (order.status === "payment_failed") update.$push.statusHistory = { status: "pending_payment" };

    const saved = await Order.findOneAndUpdate(
      { _id: order._id, status: order.status, paymentAttempts: { $size: attemptCount } },
      update,
      { new: true }
    );
    if (!saved) {
      return res.status(409).json({ error: "This order changed, please try again" });
    }

    res.json({ checkoutUrl: payment.checkoutUrl });
  } catch (err) {
    if (err instanceof paymob.PaymobError) {
      console.error(err.message, err.details ?? "");
      return res.status(500).json({ error: "Card payment is unavailable right now. Please try again." });
    }
    next(err);
  }
});

module.exports = router;
