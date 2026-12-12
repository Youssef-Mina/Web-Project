// A guest's rating of one served order: 1-5 stars and an optional comment. One per order
// (unique orderId), never edited. The guest proves it is their order with the trackingToken.
const mongoose = require("mongoose");

const ratingSchema = new mongoose.Schema(
  {
    restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: [true, "restaurantId is required"] },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: [true, "orderId is required"], unique: true },
    stars: {
      type: Number,
      required: [true, "stars is required"],
      min: [1, "stars must be 1 to 5"],
      max: [5, "stars must be 1 to 5"],
      validate: { validator: Number.isInteger, message: "stars must be a whole number" }
    },
    comment: { type: String, trim: true, maxlength: [300, "comment can be at most 300 characters"], default: "" }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Manager overview: today's ratings and the latest comments for one restaurant; admin: per restaurant by time.
ratingSchema.index({ restaurantId: 1, createdAt: -1 });

module.exports = mongoose.model("Rating", ratingSchema);
