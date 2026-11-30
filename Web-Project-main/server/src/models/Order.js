const crypto = require("crypto");
const mongoose = require("mongoose");

const STATUSES = ["pending_payment", "payment_failed", "paid", "preparing", "ready", "served", "refunded"];

// No 0/O or 1/I, so staff and guests can read the code out loud without mix-ups.
const SHORT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newShortCode() {
  let code = "";
  for (let i = 0; i < 4; i++) code += SHORT_CODE_ALPHABET[crypto.randomInt(SHORT_CODE_ALPHABET.length)];
  return code;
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
    // One entry per Paymob intention (POST /api/public/orders/:id/pay). Paymob accepts each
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
    statusHistory: [
      {
        _id: false,
        status: { type: String, enum: STATUSES, required: true },
        at: { type: Date, default: Date.now },
        // Staff member who made the change; absent for guest/Paymob-driven changes.
        byUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
      }
    ]
  },
  { timestamps: true }
);

orderSchema.index({ restaurantId: 1, status: 1, createdAt: -1 });
orderSchema.index({ "paymentAttempts.paymobOrderId": 1 });
orderSchema.index({ paymobOrderId: 1 }, { sparse: true });

const Order = mongoose.model("Order", orderSchema);
Order.STATUSES = STATUSES;

module.exports = Order;
