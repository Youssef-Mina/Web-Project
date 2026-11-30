const mongoose = require("mongoose");

// One Paymob transaction callback, stored as received (M4.2 writes these).
// paymobTransactionId is unique, so the same callback delivered twice is stored once.
const paymentSchema = new mongoose.Schema(
  {
    restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
    paymobOrderId: { type: String, required: [true, "paymobOrderId is required"], trim: true },
    paymobTransactionId: { type: String, trim: true, unique: true, sparse: true },
    amountPiastres: {
      type: Number,
      required: [true, "amountPiastres is required"],
      min: [0, "amount cannot be negative"],
      validate: { validator: Number.isInteger, message: "amountPiastres must be a whole number" }
    },
    success: { type: Boolean, required: true, default: false },
    hmacValid: { type: Boolean, required: true, default: false },
    raw: { type: mongoose.Schema.Types.Mixed },
    receivedAt: { type: Date, required: true, default: Date.now }
  },
  { timestamps: true }
);

paymentSchema.index({ restaurantId: 1, orderId: 1 });

module.exports = mongoose.model("Payment", paymentSchema);
