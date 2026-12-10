// HTTP security headers (helmet) and CORS.
const helmet = require("helmet");
const cors = require("cors");

// Paymob's checkout. The guest goes there with window.location (not limited by CSP)
// and comes back through GET /api/v1/payments/paymob/return (our own origin).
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
        // fonts.googleapis.com: the Bricolage Grotesque stylesheet
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        // res.cloudinary.com: dish photos
        imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
        // fonts.gstatic.com: the Bricolage Grotesque font files
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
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

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

// The Angular dev server (npm start in client/) proxies /api from this origin.
const DEV_CLIENT_ORIGIN = "http://localhost:4200";

// CSRF defence on top of SameSite=Lax cookies: a browser always sends Origin on a
// cross-site POST/PUT/PATCH/DELETE, so a write whose Origin is not ours is refused.
// No Origin at all (Paymob's server-to-server callback, curl, tests) is let through.
// Also allowed: the page's own origin (e.g. http://localhost:3000 on the laptop while
// PUBLIC_BASE_URL is the LAN address) and, outside production, the Angular dev server.
function requireOwnOrigin(req, res, next) {
  const origin = req.get("origin");
  if (!origin || ["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();

  if (isOwnOrigin(origin, [`${req.protocol}://${req.get("host")}`])) return next();
  res.status(403).json({ error: "Request from an unknown origin" });
}

// PUBLIC_BASE_URL, PUBLIC_API_URL, the page's own origin(s) and, outside production,
// the Angular dev server. Also used for the live-updates socket handshake (services/live.js).
function isOwnOrigin(origin, selfOrigins) {
  const allowed = [
    originOf(process.env.PUBLIC_BASE_URL),
    originOf(process.env.PUBLIC_API_URL),
    ...selfOrigins
  ];
  if (process.env.NODE_ENV !== "production") allowed.push(DEV_CLIENT_ORIGIN);
  return allowed.includes(origin);
}

module.exports = { securityHeaders, corsForOwnOrigin, requireOwnOrigin, isOwnOrigin, PAYMOB_ORIGINS };
