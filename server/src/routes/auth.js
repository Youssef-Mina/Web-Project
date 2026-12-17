// Staff login. Guests never log in.
const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const User = require("../models/User");
const Restaurant = require("../models/Restaurant");
const { requireAuth, setAuthCookie, clearAuthCookie } = require("../middleware/auth");

const router = express.Router();

const WRONG_LOGIN = "Wrong email or password";

// Compared against when the email is unknown, so both cases take about the same time
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

// 10 failed attempts per IP per 15 minutes; successful logins don't count
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many login attempts. Try again in 15 minutes" }
});

// What the staff app needs to know about the session
async function sessionBody(user) {
  const restaurant = user.restaurantId
    ? await Restaurant.findById(user.restaurantId).select("name")
    : null;
  return { user, restaurant: restaurant ? { name: restaurant.name } : null };
}

// POST /api/v1/auth/login  { email, password } -> 200 { user, restaurant } + httpOnly cookie
router.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({ error: "email and password are required" });
    }
    if (email.length > 120 || password.length > User.MAX_PASSWORD) {
      return res.status(401).json({ error: WRONG_LOGIN });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+passwordHash");
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

    if (!user || !ok || !user.active) {
      return res.status(401).json({ error: WRONG_LOGIN });
    }

    const body = await sessionBody(user);
    setAuthCookie(res, user);
    res.json(body);
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/auth/me -> { user, restaurant }
router.get("/me", requireAuth, async (req, res, next) => {
  try {
    res.json(await sessionBody(req.user));
  } catch (err) {
    next(err);
  }
});

// 10 wrong current passwords per account per 15 minutes. Keyed by user, not IP,
// because a restaurant's staff usually share one Wi-Fi address.
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.user._id),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again in 15 minutes" }
});

// PUT /api/v1/auth/me/password  { currentPassword, newPassword } -> 200 { user, restaurant } + fresh cookie
// Any logged-in staff member, for their own account only. Saving bumps tokenVersion (models/User.js),
// which logs out every other session; this one gets a new cookie and carries on.
// A wrong current password is 400, not 401: 401 would mean "your session ended".
router.put("/me/password", requireAuth, passwordLimiter, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (typeof currentPassword !== "string" || !currentPassword || typeof newPassword !== "string") {
      return res.status(400).json({ error: "currentPassword and newPassword are required" });
    }
    if (newPassword.length < User.MIN_PASSWORD || newPassword.length > User.MAX_PASSWORD) {
      return res
        .status(400)
        .json({ error: `New password must be ${User.MIN_PASSWORD}-${User.MAX_PASSWORD} characters` });
    }

    const user = await User.findById(req.user._id).select("+passwordHash");
    const ok = currentPassword.length <= User.MAX_PASSWORD && (await user.checkPassword(currentPassword));
    if (!ok) {
      return res.status(400).json({ error: "Current password is wrong" });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: "New password must be different from the current one" });
    }

    user.password = newPassword;
    await user.save();
    setAuthCookie(res, user);
    res.json(await sessionBody(user));
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/auth/logout -> clears the cookie
router.post("/logout", (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

module.exports = router;
