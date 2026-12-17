// GET /api/v1/manager/analytics: the manager's overview figures for ONE restaurant, in one aggregation.
// The restaurant always comes from req.user (CLAUDE.md rule 3). Days are Cairo calendar days and MongoDB
// groups with the same time zone. Money is whole piastres (rule 1); only percentages are decimals.
//   revenue / averageOrder / daily revenue: SOLD_STATUSES, by paidAt (as the admin analytics do)
//   orders today / orders per hour:         orders PLACED today (createdAt) in a paid status (SOLD_STATUSES)
//   live orders:                            paid, preparing or ready right now, whatever day they were placed
const mongoose = require("mongoose");
const Order = require("../models/Order");
const { InputError } = require("./input");
const { managerRatings } = require("./ratings");
const { TIME_ZONE, SOLD_STATUSES, addDays, cairoDayStart, percentChange } = require("./analytics");

const LIVE_STATUSES = ["paid", "preparing", "ready"];
const TREND_DAYS = 7;

// The endpoint takes no query parameters. Anything sent (including ?restaurantId=) is a 400, never ignored.
function checkNoQuery(query) {
  const extra = Object.keys(query || {});
  if (extra.length) throw new InputError(`Unknown query parameter: ${extra[0]}. This endpoint takes none`);
}

async function managerAnalytics(restaurantId, now = new Date()) {
  const today = Order.orderDay(now);
  const todayStart = cairoDayStart(today);
  const tomorrowStart = cairoDayStart(addDays(today, 1));
  const weekStart = cairoDayStart(addDays(today, -(TREND_DAYS - 1)));
  const previousStart = cairoDayStart(addDays(today, -(2 * TREND_DAYS - 1)));

  const sold = { status: { $in: SOLD_STATUSES } };
  const soldIn = (from, to) => ({ ...sold, paidAt: { $gte: from, $lt: to } });
  const byDay = { $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone: TIME_ZONE } };

  const [result] = await Order.aggregate([
    {
      $match: {
        restaurantId: new mongoose.Types.ObjectId(String(restaurantId)),
        $or: [
          { createdAt: { $gte: todayStart, $lt: tomorrowStart } },
          { paidAt: { $gte: previousStart, $lt: tomorrowStart } },
          { status: { $in: LIVE_STATUSES } }
        ]
      }
    },
    {
      $facet: {
        today: [
          { $match: soldIn(todayStart, tomorrowStart) },
          { $group: { _id: null, revenuePiastres: { $sum: "$totalPiastres" }, paidOrders: { $sum: 1 } } }
        ],
        placed: [
          { $match: { ...sold, createdAt: { $gte: todayStart, $lt: tomorrowStart } } },
          { $group: { _id: { $hour: { date: "$createdAt", timezone: TIME_ZONE } }, orders: { $sum: 1 } } }
        ],
        live: [{ $match: { status: { $in: LIVE_STATUSES } } }, { $count: "orders" }],
        daily: [
          { $match: soldIn(previousStart, tomorrowStart) },
          { $group: { _id: byDay, revenuePiastres: { $sum: "$totalPiastres" }, paidOrders: { $sum: 1 } } }
        ]
      }
    }
  ]);

  const paid = result.today[0] || { revenuePiastres: 0, paidOrders: 0 };
  const hours = new Map(result.placed.map((r) => [r._id, r.orders]));
  const ordersPerHour = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: hours.get(hour) ?? 0 }));
  const ordersToday = ordersPerHour.reduce((sum, h) => sum + h.orders, 0);

  const days = new Map(result.daily.map((r) => [r._id, r]));
  const range = (firstDay) =>
    Array.from({ length: TREND_DAYS }, (_, i) => {
      const day = addDays(firstDay, i);
      return { day, revenuePiastres: days.get(day)?.revenuePiastres ?? 0, paidOrders: days.get(day)?.paidOrders ?? 0 };
    });
  const last7Days = range(addDays(today, -(TREND_DAYS - 1)));
  const previous7Days = range(addDays(today, -(2 * TREND_DAYS - 1)));
  const total = (rows) => rows.reduce((sum, d) => sum + d.revenuePiastres, 0);

  const ratings = await managerRatings(restaurantId, todayStart, tomorrowStart);

  return {
    timeZone: TIME_ZONE,
    day: today,
    todayRevenuePiastres: paid.revenuePiastres,
    paidOrdersToday: paid.paidOrders,
    ordersToday,
    averageOrderPiastres: paid.paidOrders ? Math.round(paid.revenuePiastres / paid.paidOrders) : 0,
    liveOrders: result.live[0]?.orders ?? 0,
    ordersPerHour,
    last7Days,
    last7DaysRevenuePiastres: total(last7Days),
    previous7DaysRevenuePiastres: total(previous7Days),
    changePercent: percentChange(total(last7Days), total(previous7Days)), // null when the week before had no sales
    ratings // { averageToday, countToday, latest: [{ stars, comment, createdAt }] }
  };
}

module.exports = { managerAnalytics, checkNoQuery, LIVE_STATUSES };
