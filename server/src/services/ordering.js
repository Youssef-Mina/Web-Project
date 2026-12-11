// Can guests order (and pay) at this restaurant right now?
// No if the restaurant is suspended, or its platform subscription is suspended.
// A restaurant with no subscription record yet (older data) stays open.
const Subscription = require("../models/Subscription");

const CLOSED_MESSAGE = "This restaurant isn't taking orders right now.";

async function isOrderingOpen(restaurant) {
  if (!restaurant || restaurant.status !== "active") return false;
  const subscription = await Subscription.findOne({ restaurantId: restaurant._id }).select("status");
  return !subscription || subscription.status !== "suspended";
}

module.exports = { isOrderingOpen, CLOSED_MESSAGE };
