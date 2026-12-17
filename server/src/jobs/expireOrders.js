// Hourly: orders left in pending_payment or payment_failed for over 2 hours become "expired".
// Only those two statuses are ever matched, so paid (and later) orders are never touched.
// If Paymob still reports a success for an expired order, the callback stores the payment
// and flags it for a refund (src/routes/payments.js).
const Order = require("../models/Order");
const live = require("../services/live");

const EXPIRE_AFTER_MS = 2 * 60 * 60 * 1000;
const UNPAID = ["pending_payment", "payment_failed"];

// -> { expired, orders: [{ orderId, restaurantId, shortCode }] }
async function expireOrders({ now = new Date(), log = console.log } = {}) {
  // updatedAt, not createdAt: a retry after payment_failed or a new checkout attempt
  // updates the order, so this only catches orders nobody has done anything with for 2 hours.
  const cutoff = new Date(now.getTime() - EXPIRE_AFTER_MS);
  const stale = { status: { $in: UNPAID }, updatedAt: { $lt: cutoff } };

  const candidates = await Order.find(stale).select("_id status").lean();
  const orders = [];
  for (const { _id, status: from } of candidates) {
    // One atomic update per order, still filtered on its unpaid status: if a Paymob success
    // marked it paid since the find above, this matches nothing and the order stays paid.
    const order = await Order.findOneAndUpdate(
      { _id, status: from, updatedAt: { $lt: cutoff } },
      {
        $set: { status: "expired", expiredAt: now, updatedAt: now },
        $push: { statusHistory: { status: "expired", at: now } }
      },
      { new: true, timestamps: false }
    );
    if (!order) continue;
    live.orderUpdated(order);
    orders.push({ orderId: String(order._id), restaurantId: String(order.restaurantId), shortCode: order.shortCode, from });
    log(`order ${order._id} (${order.shortCode}, restaurant ${order.restaurantId}): ${from} -> expired`);
  }
  log(`${orders.length} order(s) expired`);
  return { expired: orders.length, orders };
}

module.exports = { expireOrders, EXPIRE_AFTER_MS };
