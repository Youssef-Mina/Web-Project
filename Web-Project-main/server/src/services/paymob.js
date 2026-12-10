// Paymob (Egypt) Intention API + Unified Checkout + callback HMAC. See docs/paymob.md for the sources.
// Keys come from server/.env only. Never log them or send them to the browser
// (the public key is the one exception: it is meant to be in the checkout URL).
const crypto = require("crypto");
const { tableLabel } = require("./tableLabel");

const INTENTION_URL = "https://accept.paymob.com/v1/intention/";
const CHECKOUT_URL = "https://eg.checkout.paymob.com/";
const TIMEOUT_MS = 15000;
const MAX_ITEM_NAME = 50;
const CALLBACK_PATH = "/api/v1/payments/paymob/callback";
const RETURN_PATH = "/api/v1/payments/paymob/return";

class PaymobError extends Error {
  constructor(message, details) {
    super(message);
    this.status = 500;
    this.details = details;
  }
}

function config() {
  const secretKey = process.env.PAYMOB_SECRET_KEY;
  const publicKey = process.env.PAYMOB_PUBLIC_KEY;
  const integrationId = Number(process.env.PAYMOB_CARD_INTEGRATION_ID);
  const apiUrl = publicApiUrl();
  if (!secretKey || !publicKey || !Number.isInteger(integrationId) || !apiUrl) {
    throw new PaymobError("Paymob is not configured: check PAYMOB_* and PUBLIC_API_URL in server/.env");
  }
  return { secretKey, publicKey, integrationId, apiUrl };
}

function publicApiUrl() {
  return (process.env.PUBLIC_API_URL || "").replace(/\/+$/, "");
}

// Guests don't log in, so there is no real billing data. Paymob's card checkout
// still expects these fields; "NA" is the placeholder Paymob uses itself.
// The email must look valid; example.com is reserved, so no real inbox gets receipts.
function guestBillingData(order) {
  return {
    first_name: "Guest",
    last_name: tableLabel(order.tableNumber),
    email: "guest@example.com",
    phone_number: "NA",
    apartment: "NA",
    floor: "NA",
    street: "NA",
    building: "NA",
    city: "NA",
    country: "EG",
    state: "NA",
    postal_code: "NA",
    shipping_method: "NA"
  };
}

// Paymob accepts each merchant reference once, so every payment attempt gets its own:
// "<orderId>-<attemptNumber>".
function attemptReference(orderId, attemptNumber) {
  return `${orderId}-${attemptNumber}`;
}

// The request Paymob gets for one of our orders. Amounts are piastres
// (Paymob calls them "cents"), straight from the order saved in the database.
function intentionBody(order, reference, integrationId, apiUrl) {
  if (!Number.isInteger(order.totalPiastres) || order.totalPiastres <= 0) {
    throw new PaymobError(`Order ${order._id} has no payable total`);
  }
  return {
    amount: order.totalPiastres,
    currency: "EGP",
    payment_methods: [integrationId],
    items: order.items.map((line) => ({
      name: line.name.slice(0, MAX_ITEM_NAME),
      amount: line.unitPricePiastres,
      quantity: line.qty,
      description: line.name
    })),
    billing_data: guestBillingData(order),
    special_reference: reference, // comes back as merchant_order_id in the callback
    notification_url: `${apiUrl}${CALLBACK_PATH}`,
    redirection_url: `${apiUrl}${RETURN_PATH}`
  };
}

// order: an Order document, reference: attemptReference(...)
// -> { paymobOrderId, clientSecret, checkoutUrl }
async function createPayment(order, reference) {
  const { secretKey, publicKey, integrationId, apiUrl } = config();

  let response;
  try {
    response = await fetch(INTENTION_URL, {
      method: "POST",
      headers: { Authorization: `Token ${secretKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(intentionBody(order, reference, integrationId, apiUrl)),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (err) {
    throw new PaymobError(`Paymob request failed: ${err.message}`);
  }

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }

  if (!response.ok || !data?.client_secret || !data?.intention_order_id) {
    throw new PaymobError(`Paymob intention failed with HTTP ${response.status}`, text.slice(0, 500));
  }

  return {
    paymobOrderId: String(data.intention_order_id),
    clientSecret: data.client_secret,
    checkoutUrl: checkoutUrlFor(data.client_secret, publicKey)
  };
}

// Unified Checkout page for an intention's client secret.
function checkoutUrlFor(clientSecret, publicKey = process.env.PAYMOB_PUBLIC_KEY) {
  if (!publicKey) throw new PaymobError("PAYMOB_PUBLIC_KEY is missing in server/.env");
  return `${CHECKOUT_URL}?publicKey=${encodeURIComponent(publicKey)}`
    + `&clientSecret=${encodeURIComponent(clientSecret)}`;
}

// ---- HMAC (docs/paymob.md section 4) ----

// The fields Paymob signs, in Paymob's order. [POST callback path, GET redirect query name]
const HMAC_FIELDS = [
  ["amount_cents", "amount_cents"],
  ["created_at", "created_at"],
  ["currency", "currency"],
  ["error_occured", "error_occured"],
  ["has_parent_transaction", "has_parent_transaction"],
  ["id", "id"],
  ["integration_id", "integration_id"],
  ["is_3d_secure", "is_3d_secure"],
  ["is_auth", "is_auth"],
  ["is_capture", "is_capture"],
  ["is_refunded", "is_refunded"],
  ["is_standalone_payment", "is_standalone_payment"],
  ["is_voided", "is_voided"],
  ["order.id", "order_id"],
  ["owner", "owner"],
  ["pending", "pending"],
  ["source_data.pan", "source_data.pan"],
  ["source_data.sub_type", "source_data.sub_type"],
  ["source_data.type", "source_data.type"],
  ["success", "success"]
];

function valueAt(obj, path) {
  return path.split(".").reduce((value, key) => (value == null ? undefined : value[key]), obj);
}

// Booleans become "true"/"false"; a missing value adds nothing.
function asHmacText(value) {
  return value == null ? "" : String(value);
}

// The string Paymob signs for a transaction processed callback (POST body's "obj").
function callbackHmacString(obj) {
  return HMAC_FIELDS.map(([path]) => asHmacText(valueAt(obj, path))).join("");
}

// The string Paymob signs for the transaction response redirect (GET query params).
// The docs call the order field "order_id"; the redirect has sent it as "order", so take either.
function redirectHmacString(query) {
  return HMAC_FIELDS.map(([, name]) => {
    const value = name === "order_id" ? (query.order_id ?? query.order) : query[name];
    return asHmacText(value);
  }).join("");
}

function sign(text) {
  const secret = process.env.PAYMOB_HMAC_SECRET;
  if (!secret) throw new PaymobError("PAYMOB_HMAC_SECRET is missing in server/.env");
  return crypto.createHmac("sha512", secret).update(text).digest("hex");
}

// Timing-safe compare of our HMAC with the one Paymob sent.
function hmacMatches(text, received) {
  if (typeof received !== "string" || !/^[0-9a-f]{128}$/i.test(received)) return false;
  const expected = Buffer.from(sign(text), "utf8");
  return crypto.timingSafeEqual(expected, Buffer.from(received.toLowerCase(), "utf8"));
}

function verifyCallback(obj, received) {
  return obj != null && typeof obj === "object" && hmacMatches(callbackHmacString(obj), received);
}

function verifyRedirect(query, received) {
  return hmacMatches(redirectHmacString(query), received);
}

module.exports = {
  createPayment,
  checkoutUrlFor,
  intentionBody,
  attemptReference,
  callbackHmacString,
  redirectHmacString,
  sign,
  verifyCallback,
  verifyRedirect,
  PaymobError,
  CALLBACK_PATH,
  RETURN_PATH,
  publicApiUrl
};
