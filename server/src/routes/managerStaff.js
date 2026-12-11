// Manager staff routes, mounted inside routes/manager.js (which runs the login check).
// A manager runs only the kitchen and waiter accounts of their own restaurant:
// create them, rename, switch kitchen <-> waiter, reset the password, deactivate.
// They can't make anyone a manager/admin, touch another manager, deactivate themselves,
// or see another restaurant's users (404). passwordHash is never returned.
const express = require("express");
const mongoose = require("mongoose");
const User = require("../models/User");
const { requireRole, scoped } = require("../middleware/auth");
const { InputError, cleanText, cleanBoolean } = require("../services/input");

const router = express.Router();

router.use(requireRole("manager")); // in case this router is ever mounted on its own

const NOT_FOUND = "User not found";
const STAFF_ROLES = ["kitchen", "waiter"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class ForbiddenError extends Error {
  constructor(message) {
    super(message);
    this.status = 403;
  }
}

// Only what the manager screen needs; passwordHash is select:false and never listed here.
const PUBLIC_FIELDS = "name email role active restaurantId createdAt updatedAt";
const reply = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  active: user.active,
  restaurantId: user.restaurantId,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt
});

function cleanRole(value) {
  if (value === "manager" || value === "platform_admin") {
    throw new ForbiddenError("Managers can only create kitchen or waiter accounts");
  }
  if (!STAFF_ROLES.includes(value)) {
    throw new InputError("role must be kitchen or waiter");
  }
  return value;
}

function cleanEmail(value) {
  const email = cleanText(value, "email", 120).toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new InputError("email is not valid");
  return email;
}

function cleanPassword(value) {
  if (typeof value !== "string" || value.length < User.MIN_PASSWORD || value.length > User.MAX_PASSWORD) {
    throw new InputError(`password must be ${User.MIN_PASSWORD}-${User.MAX_PASSWORD} characters`);
  }
  return value;
}

// GET /api/v1/manager/staff -> { users } of this restaurant (managers included, read-only)
router.get("/staff", async (req, res, next) => {
  try {
    const users = await User.find({ ...scoped(req) }).select(PUBLIC_FIELDS).sort({ role: 1, name: 1 });
    res.json({ users: users.map(reply) });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/manager/staff {name, email, password, role: kitchen|waiter} -> 201 { user }
router.post("/staff", async (req, res, next) => {
  try {
    const body = req.body || {};
    const role = cleanRole(body.role);
    const user = new User({
      name: cleanText(body.name, "name", 80),
      email: cleanEmail(body.email),
      role,
      ...scoped(req)
    });
    user.password = cleanPassword(body.password);
    await user.save();
    res.status(201).json({ user: reply(user) });
  } catch (err) {
    if (err.code === 11000 && err.keyPattern?.email) {
      return res.status(409).json({ error: "That email is already used by another account" });
    }
    next(err);
  }
});

// PATCH /api/v1/manager/staff/:id {name?, role?, password?, active?} -> { user }
router.patch("/staff/:id", async (req, res, next) => {
  try {
    const body = req.body || {};
    const changes = {};
    if (body.name !== undefined) changes.name = cleanText(body.name, "name", 80);
    if (body.role !== undefined) changes.role = cleanRole(body.role);
    if (body.password !== undefined) changes.password = cleanPassword(body.password);
    if (body.active !== undefined) changes.active = cleanBoolean(body.active, "active");
    if (Object.keys(changes).length === 0) {
      throw new InputError("Send at least one of: name, role, password, active");
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: NOT_FOUND });
    }
    const user = await User.findOne({ _id: req.params.id, ...scoped(req) });
    if (!user) return res.status(404).json({ error: NOT_FOUND });

    if (user._id.equals(req.user._id) && changes.active === false) {
      throw new ForbiddenError("You can't deactivate your own account");
    }
    if (!STAFF_ROLES.includes(user.role)) {
      throw new ForbiddenError("Managers can only change kitchen and waiter accounts");
    }

    if (changes.name !== undefined) user.name = changes.name;
    if (changes.role !== undefined) user.role = changes.role;
    if (changes.active !== undefined) user.active = changes.active;
    if (changes.password !== undefined) user.password = changes.password; // hashed in pre("save")
    await user.save();

    // requireAuth reloads the user on every request, so a deactivated account is logged out at once.
    res.json({ user: reply(user) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
