// DEV ONLY: npm run simulate-paid -- <shortCode>
// Sends our own callback route a correctly signed success callback for a pending order,
// so paid orders can be made without Paymob. The server must be running (npm run dev).
const path = require("path");
const mongoose = require("mongoose");
const Order = require("../models/Order");
const { fakeTransaction, signedCallbackPath } = require("./fakeCallback");

function refuseOutsideDevelopment() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("simulate-paid is disabled when NODE_ENV=production");
  }
  if (/_live_/.test(process.env.PAYMOB_SECRET_KEY || "")) {
    throw new Error("simulate-paid is disabled with live Paymob keys");
  }
}

// Needs an open mongoose connection. -> { orderId, shortCode, status, transactionId }
async function simulatePaid(shortCode, { baseUrl }) {
  refuseOutsideDevelopment();
  const code = String(shortCode ?? "").trim().toUpperCase();
  if (!/^[A-Z2-9]{4}$/.test(code)) {
    throw new Error("Give the order's 4-character short code: npm run simulate-paid -- A7K2");
  }

  // Short codes can repeat: take the newest pending order with this one.
  const order = await Order.findOne({ shortCode: code, status: "pending_payment" }).sort({ createdAt: -1 });
  if (!order) {
    const other = await Order.findOne({ shortCode: code }).sort({ createdAt: -1 });
    throw new Error(other
      ? `Order ${code} is ${other.status}, not pending_payment`
      : `No order with short code ${code}`);
  }
  // The callback is matched to the order by Paymob's order id, which /pay creates.
  if (!order.paymobOrderId) {
    throw new Error(`Order ${code} has no payment yet: tap "Pay by card" for it first`);
  }

  const body = fakeTransaction({
    id: Number(`9${Date.now()}`), // far above real Paymob transaction ids
    paymobOrderId: order.paymobOrderId,
    reference: order.paymentAttempts.at(-1)?.reference ?? String(order._id),
    amountPiastres: order.totalPiastres
  });
  body.simulated = true; // kept in Payment.raw, so these are easy to tell apart

  let response;
  try {
    response = await fetch(`${baseUrl}${signedCallbackPath(body)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
  } catch (err) {
    throw new Error(`Could not reach ${baseUrl} (is npm run dev running?): ${err.message}`);
  }
  if (!response.ok) {
    throw new Error(`Callback refused with HTTP ${response.status}: ${await response.text()}`);
  }

  const after = await Order.findById(order._id);
  if (after.status !== "paid") {
    throw new Error(`Callback accepted but order ${code} is ${after.status}:`
      + " is the server using the same database and .env?");
  }
  return { orderId: String(order._id), shortCode: code, status: after.status, transactionId: body.obj.id };
}

async function main() {
  require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });
  refuseOutsideDevelopment(); // before connecting to any database
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const result = await simulatePaid(process.argv[2], {
      baseUrl: `http://localhost:${process.env.PORT || 3000}`
    });
    console.log(`SIMULATED: order ${result.shortCode} (${result.orderId}) is now ${result.status}`
      + ` (transaction ${result.transactionId})`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}

module.exports = { simulatePaid };
