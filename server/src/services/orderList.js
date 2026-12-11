// Order lists with pagination and filters:
//   GET /api/v1/admin/orders   (platform_admin, every restaurant, optional ?restaurantId)
//   GET /api/v1/manager/orders (manager, always req.user's restaurant; ?restaurantId is ignored, CLAUDE.md rule 3)
// Every query value is checked here and must be a plain string, so nothing the client sends
// ({ $gt: ... }, arrays, regex text) reaches MongoDB as an operator. Anything else is a 400.
const mongoose = require("mongoose");
const Order = require("../models/Order");
const { InputError } = require("./input");
const { parseDay, cairoDayStart, addDays } = require("./analytics");

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_PAGE = 10000;
const PARAMS = ["page", "limit", "restaurantId", "status", "from", "to", "minTotal", "maxTotal", "q", "sort"];

// Every sort ends with _id so pages never overlap when createdAt or totals tie.
// Each one matches an index in models/Order.js.
const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  total: { totalPiastres: -1, createdAt: -1, _id: -1 }
};

// What a list row shows. trackingToken, clientRequestId and every Paymob field stay out.
const LIST_FIELDS = "restaurantId tableNumber shortCode day items note totalPiastres status paidAt createdAt updatedAt";

const SHORT_CODE_PREFIX = /^[A-HJ-NP-Z2-9]{1,4}$/; // the short-code alphabet: no 0/O or 1/I
const WHOLE_NUMBER = /^\d{1,6}$/;
const EGP_AMOUNT = /^\d{1,6}(\.\d{1,2})?$/;

const STATUS_ERROR = "status must be a comma list of: " + Order.STATUSES.join(", ");

// ---- query checks --------------------------------------------------------------

const isString = (value) => typeof value === "string";

function parsePage(value) {
  if (value === undefined) return 1;
  const page = isString(value) && WHOLE_NUMBER.test(value) ? Number(value) : 0;
  if (page < 1 || page > MAX_PAGE) throw new InputError(`page must be a whole number from 1 to ${MAX_PAGE}`);
  return page;
}

// Above MAX_LIMIT is not an error, just capped.
function parseLimit(value) {
  if (value === undefined) return DEFAULT_LIMIT;
  const limit = isString(value) && WHOLE_NUMBER.test(value) ? Number(value) : 0;
  if (limit < 1) throw new InputError("limit must be a whole number, 1 or more");
  return Math.min(limit, MAX_LIMIT);
}

function parseStatuses(value) {
  const wanted = isString(value) ? value.split(",") : [];
  if (wanted.length === 0 || !wanted.every((s) => Order.STATUSES.includes(s))) throw new InputError(STATUS_ERROR);
  return [...new Set(wanted)];
}

function parseEgp(value, field) {
  if (!isString(value) || !EGP_AMOUNT.test(value)) {
    throw new InputError(`${field} must be an amount in EGP like 70 or 70.50`);
  }
  // The pattern allows at most 2 decimals, so rounding only removes float noise (1.15 * 100).
  return Math.round(Number(value) * 100); // whole piastres (CLAUDE.md rule 1)
}

function parseRestaurantId(value) {
  if (!isString(value) || !/^[a-f\d]{24}$/i.test(value)) throw new InputError("restaurantId must be a restaurant id");
  return new mongoose.Types.ObjectId(value);
}

function parseSort(value) {
  if (value === undefined) return "newest";
  if (!isString(value) || !Object.hasOwn(SORTS, value)) {
    throw new InputError(`sort must be one of: ${Object.keys(SORTS).join(", ")}`);
  }
  return value;
}

function parseShortCode(value) {
  const code = isString(value) ? value.toUpperCase() : "";
  if (!SHORT_CODE_PREFIX.test(code)) throw new InputError("q must be 1-4 characters of a short code");
  return code;
}

// query: req.query. scope: { admin: true } or { restaurantId } from req.user.
// -> { page, limit, sort, restaurantId?, statuses?, from?, to?, minPiastres?, maxPiastres?, code? }
function parseQuery(query, scope) {
  for (const key of Object.keys(query)) {
    if (!PARAMS.includes(key)) throw new InputError(`Unknown query parameter: ${key}`);
  }

  const parsed = {
    page: parsePage(query.page),
    limit: parseLimit(query.limit),
    sort: parseSort(query.sort)
  };

  if (scope.admin) {
    if (query.restaurantId !== undefined) parsed.restaurantId = parseRestaurantId(query.restaurantId);
  } else {
    if (!scope.restaurantId) throw new Error("parseQuery needs the user's restaurantId"); // -> 500, never unscoped
    parsed.restaurantId = scope.restaurantId; // from req.user; query.restaurantId is ignored
  }

  if (query.status !== undefined) parsed.statuses = parseStatuses(query.status);
  if (query.from !== undefined) parsed.from = parseDay(query.from, "from");
  if (query.to !== undefined) parsed.to = parseDay(query.to, "to");
  if (parsed.from && parsed.to && parsed.from > parsed.to) throw new InputError("from must be on or before to");
  if (query.minTotal !== undefined) parsed.minPiastres = parseEgp(query.minTotal, "minTotal");
  if (query.maxTotal !== undefined) parsed.maxPiastres = parseEgp(query.maxTotal, "maxTotal");
  if (parsed.minPiastres !== undefined && parsed.maxPiastres !== undefined && parsed.minPiastres > parsed.maxPiastres) {
    throw new InputError("minTotal must be at most maxTotal");
  }
  if (query.q !== undefined) parsed.code = parseShortCode(query.q);
  return parsed;
}

// ---- query ---------------------------------------------------------------------

// -> { filter, sort } built only from checked values
function buildQuery(parsed) {
  const filter = {};
  if (parsed.restaurantId) filter.restaurantId = parsed.restaurantId;
  if (parsed.statuses) filter.status = { $in: parsed.statuses };
  if (parsed.from || parsed.to) {
    filter.createdAt = {};
    if (parsed.from) filter.createdAt.$gte = cairoDayStart(parsed.from);
    if (parsed.to) filter.createdAt.$lt = cairoDayStart(addDays(parsed.to, 1));
  }
  if (parsed.minPiastres !== undefined || parsed.maxPiastres !== undefined) {
    filter.totalPiastres = {};
    if (parsed.minPiastres !== undefined) filter.totalPiastres.$gte = parsed.minPiastres;
    if (parsed.maxPiastres !== undefined) filter.totalPiastres.$lte = parsed.maxPiastres;
  }
  // Safe as a regex: the code is 1-4 letters/digits from the short-code alphabet.
  if (parsed.code) filter.shortCode = { $regex: `^${parsed.code}` };
  return { filter, sort: SORTS[parsed.sort] };
}

const pageCount = (total, limit) => Math.ceil(total / limit);

// -> { items, page, limit, total, pages }
async function listOrders(query, scope) {
  const parsed = parseQuery(query, scope);
  const { filter, sort } = buildQuery(parsed);
  const [items, total] = await Promise.all([
    Order.find(filter)
      .select(LIST_FIELDS)
      .sort(sort)
      .skip((parsed.page - 1) * parsed.limit)
      .limit(parsed.limit)
      .lean(),
    Order.countDocuments(filter)
  ]);
  return { items, page: parsed.page, limit: parsed.limit, total, pages: pageCount(total, parsed.limit) };
}

module.exports = { DEFAULT_LIMIT, MAX_LIMIT, parseQuery, buildQuery, pageCount, listOrders };
