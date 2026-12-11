// Paymob calls these, not the browser app. CLAUDE.md rule 5: an order becomes paid
// only here, from a callback whose HMAC we verified. The browser redirect never marks anything paid.
const express = require("express");
const Order = require("../models/Order");
const Payment = require("../models/Payment");
const paymob = require("../services/paymob");
const { callbackLimiter } = require("../middleware/rateLimits");
const live = require("../services/live");

const router = express.Router();

// Paymob's callback is a few KB; give it more room than the app's 20kb default.
// Parsed after the rate limit, so a flood is refused before we read its body.
const callbackBody = express.json({ limit: "256kb" });

// The order a Paymob order id belongs to. Paymob's order id is inside the HMAC;
// merchant_order_id is not, so it is only used as a cross-check.
function findOrderByPaymobId(paymobOrderId) {
  return Order.findOne({
    $or: [{ "paymentAttempts.paymobOrderId": paymobOrderId }, { paymobOrderId }]
  });
}

function referenceMatches(order, merchantOrderId) {
  if (merchantOrderId == null) return true;
  const ref = String(merchantOrderId);
  return ref === String(order._id) || ref.startsWith(`${order._id}-`);
}

// POST /api/v1/payments/paymob/callback?hmac=...
// body { type: "TRANSACTION", obj: { ... } }
router.post("/paymob/callback", callbackLimiter, callbackBody, async (req, res, next) => {
  try {
    const { type, obj } = req.body ?? {};

    // 1. Authentic? Anything else is rejected before we touch the database.
    if (!paymob.verifyCallback(obj, req.query.hmac)) {
      return res.status(401).json({ error: "Invalid HMAC" });
    }
    if (type !== "TRANSACTION") {
      return res.status(200).json({ received: true, ignored: "not a transaction callback" });
    }

    const paymobOrderId = String(obj.order?.id ?? "");
    const order = paymobOrderId ? await findOrderByPaymobId(paymobOrderId) : null;
    if (!order || !referenceMatches(order, obj.order?.merchant_order_id)) {
      console.warn(`Paymob callback for unknown order ${paymobOrderId} (transaction ${obj.id})`);
      return res.status(200).json({ received: true, ignored: "unknown order" });
    }

    // 2. Store it once. The same transaction delivered again changes nothing.
    try {
      await Payment.create({
        restaurantId: order.restaurantId,
        orderId: order._id,
        paymobOrderId,
        paymobTransactionId: String(obj.id),
        amountPiastres: Number(obj.amount_cents),
        success: obj.success === true,
        hmacValid: true,
        raw: req.body,
        receivedAt: new Date()
      });
    } catch (err) {
      if (err.code === 11000) return res.status(200).json({ received: true, duplicate: true });
      throw err;
    }

    // 3. Money must match what we priced, or nothing changes.
    if (obj.amount_cents !== order.totalPiastres || obj.currency !== "EGP") {
      console.error(`Paymob amount mismatch on order ${order._id}: got ${obj.amount_cents} ${obj.currency},`
        + ` expected ${order.totalPiastres} EGP (transaction ${obj.id})`);
      return res.status(200).json({ received: true, ignored: "amount mismatch" });
    }

    // Still processing (e.g. waiting on 3-D Secure): wait for the final callback.
    if (obj.pending === true) {
      return res.status(200).json({ received: true });
    }

    // 4. One atomic update per outcome.
    const now = new Date();
    if (obj.success === true) {
      // payment_failed is included: after a decline the guest can try again on the same
      // checkout page, and that success must still count. "paid" is not, so this runs once.
      const paid = await Order.findOneAndUpdate(
        { _id: order._id, status: { $in: ["pending_payment", "payment_failed"] } },
        { $set: { status: "paid", paidAt: now }, $push: { statusHistory: { status: "paid", at: now } } },
        { new: true }
      );
      if (paid) {
        live.orderUpdated(paid);
      } else {
        // Real money was taken but can't pay for this order: it expired (the expire-orders job)
        // or is already paid. Never lose it: the stored payment is flagged for a refund.
        const current = await Order.findById(order._id).select("status");
        const refundReason = current?.status === "expired" ? "order_expired" : "order_already_paid";
        await Payment.updateOne(
          { paymobTransactionId: String(obj.id) },
          { $set: { needsRefund: true, refundReason } }
        );
        console.error(`Paymob success for order ${order._id} that is ${current?.status}:`
          + ` transaction ${obj.id} flagged for refund (${refundReason})`);
      }
    } else {
      // Only the current attempt can fail the order: a late decline for an older
      // attempt must not undo a retry that is in progress.
      const failed = await Order.findOneAndUpdate(
        { _id: order._id, status: "pending_payment", paymobOrderId },
        { $set: { status: "payment_failed" }, $push: { statusHistory: { status: "payment_failed", at: now } } },
        { new: true }
      );
      if (failed) live.orderUpdated(failed);
    }

    res.status(200).json({ received: true });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/payments/paymob/return?...&hmac=...
// Where Paymob sends the guest after checkout. It only redirects to the tracking page;
// it never changes an order. The tracking token is only handed out if the HMAC is valid.
router.get("/paymob/return", async (req, res, next) => {
  try {
    const base = (process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
    const paymobOrderId = String(req.query.order_id ?? req.query.order ?? "");

    let order = null;
    if (paymobOrderId && paymob.verifyRedirect(req.query, req.query.hmac)) {
      order = await findOrderByPaymobId(paymobOrderId);
    }
    if (!order) {
      return res.redirect(302, `${base}/`);
    }
    res.redirect(302, `${base}/orders/${order._id}?t=${encodeURIComponent(order.trackingToken)}`);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
