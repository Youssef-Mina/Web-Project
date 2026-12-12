// ACCEPTANCE CHECKS ONLY (docs/acceptance.md). From the repo root, with the demo running:
//   npm run demo:repeat-callback -- <shortCode>             the same signed success callback, twice
//   npm run demo:repeat-callback -- <shortCode> --decline   one signed declined callback
// It sends a FAKE Paymob callback through the tunnel to the running demo. It refuses to run
// unless server/.env.demo names the demo database and holds Paymob TEST keys, and it never
// reads server/.env. Payments it creates have raw.simulated = true. No setting is printed.
const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");
const Order = require("../models/Order");
const Payment = require("../models/Payment");
const { demoEnvProblem, publicOrigin } = require("../services/demoEnv");
const { fakeTransaction, signedCallbackPath } = require("./fakeCallback");

const ENV_PATH = path.join(__dirname, "..", "..", ".env.demo");

// Throws unless these settings are the demo's, with test keys. Names only, never values.
function refuseUnlessDemoSafe(env) {
  const problem = demoEnvProblem(env);
  if (problem) throw new Error(`Refused: server/.env.demo: ${problem}`);
  // An allow-list: a key that isn't recognisably a test key is treated as live.
  if (!/^egy_sk_test_/.test(env.PAYMOB_SECRET_KEY || "")
    || !/^egy_pk_test_/.test(env.PAYMOB_PUBLIC_KEY || "")) {
    throw new Error("Refused: this only works with Paymob test keys (egy_sk_test_ and egy_pk_test_)");
  }
  if (!env.PAYMOB_HMAC_SECRET) throw new Error("Refused: PAYMOB_HMAC_SECRET is missing");
  if (!publicOrigin(env.PUBLIC_API_URL)) {
    throw new Error("Refused: PUBLIC_API_URL must be the https tunnel address (npm run demo:url)");
  }
}

async function post(url, body) {
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });
  } catch (err) {
    throw new Error(`Could not reach the demo (are the tunnel and npm run demo running?): ${err.message}`);
  }
  const text = await response.text();
  let reply;
  try {
    reply = JSON.parse(text);
  } catch {
    reply = text.slice(0, 200); // e.g. Cloudflare's HTML error page
  }
  return { status: response.status, body: reply };
}

// Needs an open connection to the same database as the server at baseUrl.
async function demoCallback(shortCode, { env, baseUrl, decline = false }) {
  refuseUnlessDemoSafe(env);
  const code = String(shortCode ?? "").trim().toUpperCase();
  if (!/^[A-Z2-9]{4}$/.test(code)) {
    throw new Error("Give the order's 4-character short code: npm run demo:repeat-callback -- A7K2");
  }

  // Short codes can repeat: take the newest order with this one.
  const order = await Order.findOne({ shortCode: code }).sort({ createdAt: -1 });
  if (!order) throw new Error(`No order with short code ${code}`);
  if (order.status !== "pending_payment") {
    throw new Error(`Order ${code} is ${order.status}, not pending_payment`);
  }
  // The callback is matched to the order by Paymob's order id, which /pay creates.
  if (!order.paymobOrderId) {
    throw new Error(`Order ${code} has no payment yet: tap "Pay by card" for it first`);
  }

  const body = fakeTransaction({
    id: Number(`9${Date.now()}`), // far above real Paymob transaction ids
    paymobOrderId: order.paymobOrderId,
    reference: order.paymentAttempts.at(-1)?.reference ?? String(order._id),
    amountPiastres: order.totalPiastres,
    success: !decline
  });
  body.simulated = true; // kept in Payment.raw, so these are easy to tell apart
  const url = `${baseUrl}${signedCallbackPath(body)}`;

  const replies = [await post(url, body)];
  const first = await Order.findById(order._id);
  if (!decline) replies.push(await post(url, body)); // byte for byte the same

  const after = await Order.findById(order._id);
  const result = {
    shortCode: code,
    orderId: String(order._id),
    transactionId: body.obj.id,
    replies,
    status: after.status,
    storedPayments: await Payment.countDocuments({ paymobTransactionId: String(body.obj.id) }),
    paidEntries: after.statusHistory.filter((entry) => entry.status === "paid").length,
    paidAtUnchanged: String(first.paidAt) === String(after.paidAt)
  };

  const allAccepted = replies.every((reply) => reply.status === 200);
  result.passed = decline
    ? allAccepted && result.status === "payment_failed" && result.paidEntries === 0
    : allAccepted
      && !replies[0].body.duplicate && replies[1].body.duplicate === true
      && result.status === "paid" && result.storedPayments === 1
      && result.paidEntries === 1 && result.paidAtUnchanged;
  return result;
}

function report(result) {
  console.log(`SIMULATED callback for order ${result.shortCode} (transaction ${result.transactionId})`);
  result.replies.forEach((reply, i) => {
    console.log(`  delivery ${i + 1}: HTTP ${reply.status} ${JSON.stringify(reply.body)}`);
  });
  console.log(`  order status: ${result.status}`);
  console.log(`  payments stored for this transaction: ${result.storedPayments}`);
  console.log(`  "paid" entries in the order history: ${result.paidEntries}`);
  if (result.replies.length > 1) {
    console.log(`  paid time unchanged by delivery 2: ${result.paidAtUnchanged ? "yes" : "NO"}`);
  }
  console.log(result.passed ? "PASS" : "FAIL");
}

async function main() {
  const args = process.argv.slice(2);
  const decline = args.includes("--decline");
  const code = args.find((arg) => arg !== "--decline");

  if (!fs.existsSync(ENV_PATH)) throw new Error("server/.env.demo is missing (see docs/demo-day.md)");
  const env = dotenv.parse(fs.readFileSync(ENV_PATH, "utf8"));
  refuseUnlessDemoSafe(env); // before connecting to any database
  Object.assign(process.env, env); // the file wins: signing uses the demo's HMAC secret

  await mongoose.connect(env.MONGO_URI);
  try {
    const result = await demoCallback(code, { env, baseUrl: publicOrigin(env.PUBLIC_API_URL), decline });
    report(result);
    if (!result.passed) process.exitCode = 1;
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

module.exports = { demoCallback, refuseUnlessDemoSafe };
