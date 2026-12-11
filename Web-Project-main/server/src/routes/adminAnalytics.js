// GET /api/v1/admin/analytics/... for the admin dashboard. Mounted inside routes/admin.js,
// after its platform_admin check. All figures are across every restaurant.
const express = require("express");
const analytics = require("../services/analytics");
const { averageByRestaurant } = require("../services/ratings");

const router = express.Router();

// GET /summary?month=YYYY-MM -> { month, previousMonth, changePercent }
router.get("/summary", async (req, res, next) => {
  try {
    res.json(await analytics.summary(analytics.parseMonth(req.query.month)));
  } catch (err) {
    next(err);
  }
});

// GET /daily-sales?from=YYYY-MM-DD&to=YYYY-MM-DD -> { days: [{ day, salesPiastres, paidOrders }] }
router.get("/daily-sales", async (req, res, next) => {
  try {
    res.json(await analytics.dailySales(analytics.parseDayRange(req.query)));
  } catch (err) {
    next(err);
  }
});

// GET /sales-by-restaurant?from&to -> { restaurants: [{ restaurantId, name, slug, salesPiastres, ... }] }
router.get("/sales-by-restaurant", async (req, res, next) => {
  try {
    res.json(await analytics.salesByRestaurant(analytics.parseDayRange(req.query)));
  } catch (err) {
    next(err);
  }
});

// GET /orders-by-status?from&to -> { totalOrders, statuses: [{ status, orders }] }
router.get("/orders-by-status", async (req, res, next) => {
  try {
    res.json(await analytics.ordersByStatus(analytics.parseDayRange(req.query)));
  } catch (err) {
    next(err);
  }
});

// GET /ratings?from&to -> { from, to, restaurants: [{ restaurantId, name, average, count }] }
router.get("/ratings", async (req, res, next) => {
  try {
    res.json(await averageByRestaurant(analytics.parseDayRange(req.query)));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
