// Staff login session: a signed JWT in an httpOnly cookie.
// requireAuth loads the user from the database on every request, so a deactivated
// account stops working at once. Routes read restaurantId from req.user only (CLAUDE.md rule 3).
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
      restaurantId: user.restaurantId ? String(user.restaurantId) : null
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

async function requireAuth(req, res, next) {
  try {
    const token = req.cookies && req.cookies[COOKIE_NAME];
    if (!token) {
      return res.status(401).json({ error: "Please log in" });
    }

    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch {
      clearAuthCookie(res);
      return res.status(401).json({ error: "Session expired. Please log in again" });
    }

    const user = await User.findById(payload.userId);
    if (!user || !user.active) {
      clearAuthCookie(res);
      return res.status(401).json({ error: "Please log in" });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireAuth, setAuthCookie, clearAuthCookie, COOKIE_NAME };
