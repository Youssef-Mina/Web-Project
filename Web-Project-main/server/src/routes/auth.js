// Staff login. Guests never log in.
const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const User = require("../models/User");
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

// POST /api/auth/login  { email, password } -> 200 { user } + httpOnly cookie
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

    setAuthCookie(res, user);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me -> { user }
router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// POST /api/auth/logout -> clears the cookie
router.post("/logout", (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

module.exports = router;
