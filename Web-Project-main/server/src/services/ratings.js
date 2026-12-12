// Rating figures. Averages are decimals rounded to one place (they are not money).
const mongoose = require("mongoose");
const Rating = require("../models/Rating");
const Restaurant = require("../models/Restaurant");

const LATEST_RATINGS = 5;
const round1 = (n) => Math.round(n * 10) / 10;

// Manager overview, ONE restaurant (always from req.user): today's average and today's latest ratings,
// star-only ones included (comment "").
// -> { averageToday: number|null, countToday, latest: [{ stars, comment, createdAt }] }
async function managerRatings(restaurantId, todayStart, tomorrowStart) {
  const restaurant = new mongoose.Types.ObjectId(String(restaurantId));
  const todayOnly = { restaurantId: restaurant, createdAt: { $gte: todayStart, $lt: tomorrowStart } };
  const [today, latest] = await Promise.all([
    Rating.aggregate([
      { $match: todayOnly },
      { $group: { _id: null, average: { $avg: "$stars" }, count: { $sum: 1 } } }
    ]),
    Rating.find(todayOnly)
      .sort({ createdAt: -1, _id: -1 })
      .limit(LATEST_RATINGS)
      .select("stars comment createdAt")
      .lean()
  ]);
  return {
    averageToday: today[0] ? round1(today[0].average) : null,
    countToday: today[0]?.count ?? 0,
    latest: latest.map(({ stars, comment, createdAt }) => ({ stars, comment, createdAt }))
  };
}

// Admin overview: every restaurant's average over a range of days (range: start/end from parseDayRange).
// -> { from, to, restaurants: [{ restaurantId, name, average, count }] } best first
async function averageByRestaurant(range) {
  const rows = await Rating.aggregate([
    { $match: { createdAt: { $gte: range.start, $lt: range.end } } },
    { $group: { _id: "$restaurantId", average: { $avg: "$stars" }, count: { $sum: 1 } } }
  ]);
  const names = new Map(
    (await Restaurant.find({ _id: { $in: rows.map((r) => r._id) } }).select("name").lean()).map((r) => [String(r._id), r.name])
  );
  const restaurants = rows
    .map((r) => ({
      restaurantId: r._id,
      name: names.get(String(r._id)) ?? "(deleted restaurant)",
      average: round1(r.average),
      count: r.count
    }))
    .sort((a, b) => b.average - a.average || b.count - a.count || a.name.localeCompare(b.name));
  return { from: range.from, to: range.to, restaurants };
}

module.exports = { managerRatings, averageByRestaurant };
