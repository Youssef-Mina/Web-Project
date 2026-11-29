// Paymob (Egypt) Intention API + Unified Checkout. See docs/paymob.md for the sources.
// Keys come from server/.env only. Never log them or send them to the browser
// (the public key is the one exception: it is meant to be in the checkout URL).

const INTENTION_URL = "https://accept.paymob.com/v1/intention/";
const CHECKOUT_URL = "https://eg.checkout.paymob.com/";
const TIMEOUT_MS = 15000;
const MAX_ITEM_NAME = 50;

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
  const apiUrl = process.env.PUBLIC_API_URL;
  if (!secretKey || !publicKey || !Number.isInteger(integrationId) || !apiUrl) {
    throw new PaymobError("Paymob is not configured: check PAYMOB_* and PUBLIC_API_URL in server/.env");
  }
  return { secretKey, publicKey, integrationId, apiUrl: apiUrl.replace(/\/+$/, "") };
}

// Guests don't log in, so there is no real billing data. Paymob's card checkout
// still expects these fields; "NA" is the placeholder Paymob uses itself.
// The email must look valid; example.com is reserved, so no real inbox gets receipts.
function guestBillingData(order) {
  return {
    first_name: "Guest",
    last_name: `Table ${order.tableNumber}`,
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

// The request Paymob gets for one of our orders. Amounts are piastres
// (Paymob calls them "cents"), straight from the order saved in the database.
function intentionBody(order, integrationId, apiUrl) {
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
    special_reference: String(order._id), // comes back as merchant_order_id in the callback
    notification_url: `${apiUrl}/api/payments/paymob/callback`
  };
}

// order: an Order document. -> { paymobOrderId, clientSecret, checkoutUrl }
async function createPayment(order) {
  const { secretKey, publicKey, integrationId, apiUrl } = config();

  let response;
  try {
    response = await fetch(INTENTION_URL, {
      method: "POST",
      headers: { Authorization: `Token ${secretKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(intentionBody(order, integrationId, apiUrl)),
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

module.exports = { createPayment, checkoutUrlFor, intentionBody, PaymobError };
