const crypto = require("crypto");
const mongoose = require("mongoose");

// "expired": never paid; the expire-orders job closed it after 2 hours in pending_payment or
// payment_failed (src/jobs/expireOrders.js).
const STATUSES = ["pending_payment", "payment_failed", "paid", "preparing", "ready", "served", "refunded", "expired"];

// No 0/O or 1/I, so staff and guests can read the code out loud without mix-ups.
const SHORT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newShortCode() {
  let code = "";
  for (let i = 0; i < 4; i++) code += SHORT_CODE_ALPHABET[crypto.randomInt(SHORT_CODE_ALPHABET.length)];
  return code;
}

// Short codes are unique per restaurant per day, and the day is Cairo's calendar day.
const DAY_TIME_ZONE = "Africa/Cairo";
const MAX_SHORT_CODE_TRIES = 5;
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: DAY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

// -> "YYYY-MM-DD"
function orderDay(date = new Date()) {
  const part = Object.fromEntries(dayFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}

function newTrackingToken() {
  return crypto.randomBytes(24).toString("base64url");
}

const wholePiastres = {
  validator: Number.isInteger,
  message: "{PATH} must be a whole number of piastres"
};

const orderItemSchema = new mongoose.Schema(
  {
    menuItemId: { type: mongoose.Schema.Types.ObjectId, ref: "MenuItem", required: true },
    // Name and price are copied at order time, so later menu edits don't change old orders.
    name: { type: String, required: [true, "item name is required"], trim: true },
    unitPricePiastres: { type: Number, required: true, min: 0, validate: wholePiastres },
    qty: { type: Number, required: true, min: 1, max: 20, validate: wholePiastres },
    lineTotalPiastres: { type: Number, required: true, min: 0, validate: wholePiastres }
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true },
    tableId: { type: mongoose.Schema.Types.ObjectId, ref: "Table", required: true },
    tableNumber: { type: String, required: [true, "table number is required"], trim: true },
    shortCode: { type: String, required: true, default: newShortCode, match: /^[A-Z2-9]{4}$/ },
    // Cairo day the order was placed (set on create below). Orders from before M7 have none.
    day: { type: String, trim: true, match: [/^\d{4}-\d{2}-\d{2}$/, "day must be YYYY-MM-DD"] },
    items: {
      type: [orderItemSchema],
      validate: {
        validator: (items) => items.length >= 1 && items.length <= 30,
        message: "an order has 1 to 30 lines"
      }
    },
    note: { type: String, trim: true, maxlength: 200, default: "" },
    totalPiastres: { type: Number, required: true, min: 0, validate: wholePiastres },
    status: { type: String, enum: STATUSES, default: "pending_payment" },
    trackingToken: { type: String, required: true, unique: true, default: newTrackingToken },
    clientRequestId: { type: String, required: true, unique: true },
    // One entry per Paymob intention (POST /api/v1/public/orders/:id/pay). Paymob accepts each
    // reference once, so a retry after payment_failed gets "<orderId>-<n+1>".
    // Callbacks are matched back to the order by paymobOrderId (it is covered by the HMAC).
    paymentAttempts: [
      {
        _id: false,
        reference: { type: String, required: true, trim: true },
        paymobOrderId: { type: String, required: true, trim: true },
        createdAt: { type: Date, default: Date.now }
      }
    ],
    // The current attempt. A repeated "Pay" while pending_payment reuses it.
    paymobOrderId: { type: String, trim: true },
    // Hidden by default: it opens this order's checkout.
    paymobClientSecret: { type: String, select: false },
    paidAt: { type: Date },
    expiredAt: { type: Date },
    statusHistory: [
      {
        _id: false,
        status: { type: String, enum: STATUSES, required: true },
        at: { type: Date, default: Date.now },
        // Staff member who made the change; absent for guest/Paymob-driven changes.
        byUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
      }
    ],
    // Made-up history from "npm run seed-history" (dev/demo only); "-- --remove" deletes these.
    seeded: { type: Boolean }
  },
  { timestamps: true }
);

// Set here rather than as a schema default, so loading an old order never gives it a day.
orderSchema.pre("validate", function (next) {
  if (this.isNew && !this.day) this.day = orderDay(this.createdAt || new Date());
  next();
});

// Create an order with a short code nobody else at this restaurant has today.
// A clash is rare (32^4 codes), so a few fresh tries are plenty.
orderSchema.statics.createWithUniqueShortCode = async function (fields) {
  for (let attempt = 1; attempt <= MAX_SHORT_CODE_TRIES; attempt++) {
    try {
      return await this.create({ ...fields, shortCode: this.newShortCode() });
    } catch (err) {
      if (!(err.code === 11000 && err.keyPattern?.shortCode)) throw err;
    }
  }
  throw new Error(`No free order short code after ${MAX_SHORT_CODE_TRIES} tries`); // -> 500
};

orderSchema.index({ restaurantId: 1, status: 1, createdAt: -1 });
// Partial: older orders without a day are left out of the rule.
orderSchema.index(
  { restaurantId: 1, day: 1, shortCode: 1 },
  { unique: true, partialFilterExpression: { day: { $type: "string" } } }
);
orderSchema.index({ "paymentAttempts.paymobOrderId": 1 });
orderSchema.index({ paymobOrderId: 1 }, { sparse: true });
// The expire-orders job: unpaid orders by when they last changed.
orderSchema.index({ status: 1, updatedAt: 1 });
// Admin analytics (services/analytics.js): sales by status + paid time, orders placed by time.
orderSchema.index({ status: 1, paidAt: 1 });
orderSchema.index({ createdAt: 1 });
// Order lists (services/orderList.js). Sorts end with _id so pages stay stable; the same
// index serves "oldest" by scanning backwards.
orderSchema.index({ restaurantId: 1, createdAt: -1, _id: -1 }); // manager / one restaurant: newest, oldest
orderSchema.index({ restaurantId: 1, totalPiastres: -1, createdAt: -1, _id: -1 }); // ... sort=total
orderSchema.index({ restaurantId: 1, status: 1, paidAt: 1 }); // manager analytics (services/managerAnalytics.js)
orderSchema.index({ createdAt: -1, _id: -1 }); // admin, every restaurant: newest, oldest

const Order = mongoose.model("Order", orderSchema);
Order.STATUSES = STATUSES;
Order.orderDay = orderDay;
Order.newShortCode = newShortCode; // a property, so tests can force a clash

module.exports = Order;
