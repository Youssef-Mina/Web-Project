// HTTP security headers (helmet) and CORS.
const helmet = require("helmet");
const cors = require("cors");

// Paymob's checkout. The guest goes there with window.location (not limited by CSP)
// and comes back through GET /api/payments/paymob/return (our own origin).
// Listed in form-action in case a form ever posts to it.
const PAYMOB_ORIGINS = ["https://accept.paymob.com", "https://eg.checkout.paymob.com"];

function securityHeaders() {
  const production = process.env.NODE_ENV === "production";
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        // The Angular build has no inline scripts (inlineCritical is off in client/angular.json).
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        // Angular adds component styles as <style> tags at runtime.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'", ...PAYMOB_ORIGINS],
        // Only in production: on the LAN demo the phone talks plain http to the laptop.
        ...(production ? { upgradeInsecureRequests: [] } : {})
      }
    },
    // HSTS only makes sense behind real HTTPS.
    strictTransportSecurity: production ? { maxAge: 180 * 24 * 60 * 60 } : false
  });
}

// Browsers may call the API cross-origin only from our own site (PUBLIC_BASE_URL).
// Same-origin requests and server-to-server calls (Paymob) carry no CORS check at all.
function corsForOwnOrigin() {
  let ownOrigin = null;
  try {
    ownOrigin = new URL(process.env.PUBLIC_BASE_URL).origin;
  } catch {
    // no valid PUBLIC_BASE_URL (tests): allow no cross-origin callers
  }
  return cors({
    origin: (origin, callback) => callback(null, Boolean(origin) && origin === ownOrigin),
    credentials: true
  });
}

module.exports = { securityHeaders, corsForOwnOrigin, PAYMOB_ORIGINS };
