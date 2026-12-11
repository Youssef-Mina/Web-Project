// Staff login session: a signed JWT in an httpOnly cookie.
// requireAuth loads the user from the database on every request, so a deactivated
// account stops working at once, and a cookie whose tokenVersion is out of date
// (password reset, deactivation) gets 401. Routes read restaurantId from req.user only (CLAUDE.md rule 3).
const jwt = require("jsonwebtoken");
const User = require("../models/User");

const COOKIE_NAME = "token";
const SESSION_HOURS = 8;

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/"
  };
}

function signToken(user) {
  return jwt.sign(
    {
      userId: String(user._id),
      role: user.role,
      restaurantId: user.restaurantId ? String(user.restaurantId) : null,
      tokenVersion: user.tokenVersion || 0
    },
    process.env.JWT_SECRET,
    { algorithm: "HS256", expiresIn: `${SESSION_HOURS}h` }
  );
}

function setAuthCookie(res, user) {
  res.cookie(COOKIE_NAME, signToken(user), {
    ...cookieOptions(),
    maxAge: SESSION_HOURS * 60 * 60 * 1000
  });
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

// The session cookie's value -> { user } or { error }. Shared by requireAuth and the
// live-updates socket (services/live.js), so both accept exactly the same sessions.
async function userFromToken(token) {
  if (!token) return { error: "Please log in" };

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return { error: "Session expired. Please log in again" };
  }

  const user = await User.findById(payload.userId);
  if (!user || !user.active) return { error: "Please log in" };
  // Password reset or deactivation since this cookie was issued -> it no longer counts
  if (payload.tokenVersion !== (user.tokenVersion || 0)) {
    return { error: "Session expired. Please log in again" };
  }
  return { user };
}

async function requireAuth(req, res, next) {
  try {
    const token = req.cookies && req.cookies[COOKIE_NAME];
    const { user, error } = await userFromToken(token);
    if (!user) {
      if (token) clearAuthCookie(res);
      return res.status(401).json({ error });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// requireRole("kitchen", "waiter") -> 403 for any other role. Use after requireAuth.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: "You don't have access to this" });
    }
    next();
  };
}

// The ONLY source of restaurantId for staff queries (CLAUDE.md rule 3).
// Spread it LAST into a filter so nothing from the request can override it:
//   Order.find({ status, ...scoped(req) })
function scoped(req) {
  const restaurantId = req.user && req.user.restaurantId;
  if (!restaurantId) {
    const err = new Error("This account is not linked to a restaurant");
    err.status = 403;
    throw err;
  }
  return { restaurantId };
}

module.exports = {
  auth: requireAuth,
  requireAuth,
  requireRole,
  scoped,
  userFromToken,
  setAuthCookie,
  clearAuthCookie,
  COOKIE_NAME
};
