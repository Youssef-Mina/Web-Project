// Platform admin routes: across all restaurants, platform_admin only.
const express = require("express");
const Restaurant = require("../models/Restaurant");
const { auth, requireRole } = require("../middleware/auth");

const router = express.Router();

router.use(auth, requireRole("platform_admin"));

// GET /api/admin/restaurants -> { restaurants: [...] }
router.get("/restaurants", async (req, res, next) => {
  try {
    const restaurants = await Restaurant.find().select("-__v").sort({ name: 1 });
    res.json({ restaurants });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
