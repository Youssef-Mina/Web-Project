// Fake Paymob "transaction processed" callbacks, for tests, the simulate-paid dev helper and
// the demo acceptance helper (repeatCallback.js). Never used by the running app.
const paymob = require("../services/paymob");

function fakeTransaction({
  id, paymobOrderId, reference, amountPiastres,
  success = true, pending = false, currency = "EGP"
}) {
  return {
    type: "TRANSACTION",
    obj: {
      id,
      pending,
      amount_cents: amountPiastres,
      success,
      is_auth: false,
      is_capture: false,
      is_standalone_payment: true,
      is_voided: false,
      is_refunded: false,
      is_3d_secure: true,
      integration_id: Number(process.env.PAYMOB_CARD_INTEGRATION_ID) || 1234567,
      has_parent_transaction: false,
      order: { id: Number(paymobOrderId), merchant_order_id: reference },
      created_at: new Date().toISOString().replace("Z", ""),
      currency,
      source_data: { pan: "2346", type: "card", sub_type: "MasterCard" },
      error_occured: false,
      owner: 302852
    }
  };
}

// Path + query that our callback route accepts, signed with PAYMOB_HMAC_SECRET.
function signedCallbackPath(body) {
  const hmac = paymob.sign(paymob.callbackHmacString(body.obj));
  return `${paymob.CALLBACK_PATH}?hmac=${hmac}`;
}

module.exports = { fakeTransaction, signedCallbackPath };
