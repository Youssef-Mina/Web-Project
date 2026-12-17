// Rate limits for the guest and Paymob endpoints (login has its own in routes/auth.js).
// Guests in one café usually share one Wi-Fi address, so the per-IP cap is generous and
// the tight limits are keyed by IP + table or IP + order.
// Behind a proxy (deploy), set TRUST_PROXY so req.ip is the guest, not the proxy.
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

const FIFTEEN_MIN = 15 * 60 * 1000;

function limiter({ limit, message, key, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs: FIFTEEN_MIN,
    limit,
    skipSuccessfulRequests,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    ...(key ? { keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${key(req)}` } : {}),
    message: { error: message }
  });
}

const TOO_MANY = "Too many requests. Please wait a few minutes and try again";

// Every guest write from one address (a whole café).
const guestWriteLimiter = limiter({ limit: 300, message: TOO_MANY });

// POST /api/v1/public/orders: per address and table.
const orderLimiter = limiter({
  limit: 20,
  message: TOO_MANY,
  key: (req) => String(req.body?.qrToken ?? "").slice(0, 64)
});

// POST /api/v1/public/orders/:id/pay: each new attempt creates a Paymob payment.
const payLimiter = limiter({
  limit: 10,
  message: TOO_MANY,
  key: (req) => String(req.params.id).slice(0, 64)
});

// POST /api/v1/public/orders/:id/rating: a guest rates once; a few tries are plenty.
const ratingLimiter = limiter({
  limit: 10,
  message: TOO_MANY,
  key: (req) => String(req.params.id).slice(0, 64)
});

// Paymob callback: only rejected calls (bad HMAC, bad body) count, so a flood of
// forgeries is cut off but Paymob's real callbacks are never refused for volume.
const callbackLimiter = limiter({ limit: 60, message: TOO_MANY, skipSuccessfulRequests: true });

// CSV exports (staff, after login): each one reads up to 10,000 orders, so they are limited per account.
const exportLimiter = limiter({ limit: 30, message: TOO_MANY, key: (req) => String(req.user?._id ?? "") });

module.exports = { guestWriteLimiter, orderLimiter, payLimiter, ratingLimiter, callbackLimiter, exportLimiter };
