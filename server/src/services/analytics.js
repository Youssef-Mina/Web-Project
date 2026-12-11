// Platform analytics for the admin dashboard (GET /api/v1/admin/analytics/...).
// Days and months are Cairo calendar days, summer time included: the date ranges below
// start at Cairo midnight, and MongoDB groups with the same time zone ($dateToString).
// Money stays in whole piastres (CLAUDE.md rule 1); only percentages are decimals.
const Order = require("../models/Order");
const Restaurant = require("../models/Restaurant");
const Subscription = require("../models/Subscription");
const { InputError } = require("./input");

const TIME_ZONE = "Africa/Cairo";
const MAX_RANGE_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// Orders that reached paid. pending_payment and payment_failed were never paid, and a
// refunded order's money went back, so none of those count as sales.
const SOLD_STATUSES = ["paid", "preparing", "ready", "served"];

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// ---- calendar ------------------------------------------------------------------

// "2026-02-28" + 1 -> "2026-03-01". Pure calendar arithmetic, no time zone involved.
function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// The first instant of a Cairo calendar day. Cairo is UTC+2 or UTC+3 (summer time) and
// changes clocks on the hour, so the day starts 3 or 2 hours before UTC midnight.
// On the day summer time starts there is no 00:00, and the day starts at 01:00 (UTC+3).
function cairoDayStart(day) {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`);
  for (const hours of [3, 2]) {
    const start = new Date(utcMidnight - hours * HOUR_MS);
    if (Order.orderDay(start) === day) return start;
  }
  throw new Error(`Cannot find the start of Cairo day ${day}`);
}

const currentMonth = (now = new Date()) => Order.orderDay(now).slice(0, 7);

// "2026-01" -> "2025-12"
function previousMonth(month) {
  return addDays(`${month}-01`, -1).slice(0, 7);
}

// -> { start, end }: [first instant of the month, first instant of the next month)
function monthRange(month) {
  const nextMonth = addDays(`${month}-28`, 4).slice(0, 7);
  return { start: cairoDayStart(`${month}-01`), end: cairoDayStart(`${nextMonth}-01`) };
}

// ---- query checks --------------------------------------------------------------

// ?month=YYYY-MM, or this Cairo month when it is left out
function parseMonth(value, now = new Date()) {
  if (value === undefined) return currentMonth(now);
  if (typeof value !== "string" || !MONTH_PATTERN.test(value)) {
    throw new InputError("month must look like YYYY-MM");
  }
  return value;
}

function parseDay(value, field) {
  // addDays(day, 0) changes an impossible date (2026-02-30) or a year before 100
  if (typeof value !== "string" || !DAY_PATTERN.test(value) || addDays(value, 0) !== value) {
    throw new InputError(`${field} must be a date like YYYY-MM-DD`);
  }
  return value;
}

// ?from=YYYY-MM-DD&to=YYYY-MM-DD, both days included, at most MAX_RANGE_DAYS days
function parseDayRange(query) {
  const from = parseDay(query.from, "from");
  const to = parseDay(query.to, "to");
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (days < 1) throw new InputError("from must be on or before to");
  if (days > MAX_RANGE_DAYS) throw new InputError(`The range can be at most ${MAX_RANGE_DAYS} days`);
  return { from, to, days, start: cairoDayStart(from), end: cairoDayStart(addDays(to, 1)) };
}

// ---- figures -------------------------------------------------------------------

const soldBetween = (start, end) => ({ status: { $in: SOLD_STATUSES }, paidAt: { $gte: start, $lt: end } });

const averageOrder = (salesPiastres, paidOrders) => (paidOrders ? Math.round(salesPiastres / paidOrders) : 0);

// % change from `before` to `now`, one decimal. null when there is nothing to compare with.
function percentChange(now, before) {
  if (before === 0) return now === 0 ? 0 : null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

const SUMMARY_FIELDS = [
  "salesPiastres",
  "paidOrders",
  "averageOrderPiastres",
  "activeRestaurants",
  "subscriptionIncomePiastres"
];

// The month and the one before it, plus the % change of every figure.
// activeRestaurants: restaurants with at least one sale in the month.
// subscriptionIncomePiastres: monthly prices of the subscriptions that are active now and
// existed by the end of that month (subscriptions keep no history of past statuses).
async function summary(month) {
  const previous = previousMonth(month);
  const current = monthRange(month);
  const before = monthRange(previous);

  const [sales, [income]] = await Promise.all([
    Order.aggregate([
      { $match: soldBetween(before.start, current.end) },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$paidAt", timezone: TIME_ZONE } },
          salesPiastres: { $sum: "$totalPiastres" },
          paidOrders: { $sum: 1 },
          restaurants: { $addToSet: "$restaurantId" }
        }
      },
      { $project: { salesPiastres: 1, paidOrders: 1, activeRestaurants: { $size: "$restaurants" } } }
    ]),
    Subscription.aggregate([
      { $match: { status: "active", createdAt: { $lt: current.end } } },
      {
        $group: {
          _id: null,
          current: { $sum: "$pricePiastresPerMonth" },
          previous: { $sum: { $cond: [{ $lt: ["$createdAt", before.end] }, "$pricePiastresPerMonth", 0] } }
        }
      }
    ])
  ]);

  const figures = (name, subscriptionIncomePiastres) => {
    const row = sales.find((r) => r._id === name) || { salesPiastres: 0, paidOrders: 0, activeRestaurants: 0 };
    return {
      month: name,
      salesPiastres: row.salesPiastres,
      paidOrders: row.paidOrders,
      averageOrderPiastres: averageOrder(row.salesPiastres, row.paidOrders),
      activeRestaurants: row.activeRestaurants,
      subscriptionIncomePiastres
    };
  };
  const thisMonth = figures(month, income?.current ?? 0);
  const lastMonth = figures(previous, income?.previous ?? 0);

  return {
    timeZone: TIME_ZONE,
    month: thisMonth,
    previousMonth: lastMonth,
    changePercent: Object.fromEntries(
      SUMMARY_FIELDS.map((field) => [field, percentChange(thisMonth[field], lastMonth[field])])
    )
  };
}

// Sales and paid orders per Cairo day; days without sales are 0.
async function dailySales(range) {
  const rows = await Order.aggregate([
    { $match: soldBetween(range.start, range.end) },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone: TIME_ZONE } },
        salesPiastres: { $sum: "$totalPiastres" },
        paidOrders: { $sum: 1 }
      }
    }
  ]);
  const byDay = new Map(rows.map((r) => [r._id, r]));

  const days = [];
  for (let i = 0; i < range.days; i++) {
    const day = addDays(range.from, i);
    const row = byDay.get(day);
    days.push({ day, salesPiastres: row?.salesPiastres ?? 0, paidOrders: row?.paidOrders ?? 0 });
  }
  return { timeZone: TIME_ZONE, from: range.from, to: range.to, days };
}

// Sales per restaurant, biggest first. Restaurants without sales in the range are left out.
async function salesByRestaurant(range) {
  const rows = await Order.aggregate([
    { $match: soldBetween(range.start, range.end) },
    { $group: { _id: "$restaurantId", salesPiastres: { $sum: "$totalPiastres" }, paidOrders: { $sum: 1 } } },
    {
      $lookup: {
        from: Restaurant.collection.collectionName,
        localField: "_id",
        foreignField: "_id",
        as: "restaurant"
      }
    },
    { $unwind: { path: "$restaurant", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        restaurantId: "$_id",
        name: { $ifNull: ["$restaurant.name", "(deleted restaurant)"] },
        slug: { $ifNull: ["$restaurant.slug", null] },
        salesPiastres: 1,
        paidOrders: 1
      }
    },
    { $sort: { salesPiastres: -1, name: 1 } }
  ]);

  return {
    timeZone: TIME_ZONE,
    from: range.from,
    to: range.to,
    restaurants: rows.map((r) => ({ ...r, averageOrderPiastres: averageOrder(r.salesPiastres, r.paidOrders) }))
  };
}

// Orders PLACED in the range (createdAt, so unpaid ones count too), per status. Every status is listed.
async function ordersByStatus(range) {
  const rows = await Order.aggregate([
    { $match: { createdAt: { $gte: range.start, $lt: range.end } } },
    { $group: { _id: "$status", orders: { $sum: 1 } } }
  ]);
  const byStatus = new Map(rows.map((r) => [r._id, r.orders]));
  const statuses = Order.STATUSES.map((status) => ({ status, orders: byStatus.get(status) ?? 0 }));

  return {
    timeZone: TIME_ZONE,
    from: range.from,
    to: range.to,
    totalOrders: statuses.reduce((sum, s) => sum + s.orders, 0),
    statuses
  };
}

module.exports = {
  TIME_ZONE,
  MAX_RANGE_DAYS,
  SOLD_STATUSES,
  addDays,
  cairoDayStart,
  previousMonth,
  monthRange,
  parseMonth,
  parseDay,
  parseDayRange,
  percentChange,
  summary,
  dailySales,
  salesByRestaurant,
  ordersByStatus
};
