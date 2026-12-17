// CSV of orders with the SAME filters as the Orders page (services/orderList.js checks them).
//   GET /api/v1/manager/orders/export.csv   always the manager's restaurant (from req.user)
//   GET /api/v1/admin/orders/export.csv     every restaurant, optional ?restaurantId
// page and limit are accepted (the page sends them) and ignored: the file holds every match,
// newest first unless sort says otherwise, up to 10,000 rows. More than that: the header
// X-Export-Truncated: true is set, so narrow the filters.
const Order = require("../models/Order");
const Restaurant = require("../models/Restaurant");
const { parseQuery, buildQuery } = require("./orderList");
const { sendCsv, egp, cairoDateTime, MAX_ROWS } = require("./csv");

const STATUS_TEXT = {
  pending_payment: "Awaiting payment",
  payment_failed: "Payment failed",
  paid: "Paid",
  preparing: "Preparing",
  ready: "Ready",
  served: "Served",
  refunded: "Refunded",
  expired: "Expired"
};

const FIELDS = "restaurantId tableNumber shortCode items note totalPiastres status paidAt createdAt";

async function exportOrders(res, query, scope) {
  const parsed = parseQuery(query, scope); // a bad filter is a 400 here, before anything is sent
  const { filter, sort } = buildQuery(parsed);
  const admin = Boolean(scope.admin);

  const names = new Map();
  if (admin) {
    for (const r of await Restaurant.find().select("name").lean()) names.set(String(r._id), r.name);
  }
  const total = await Order.countDocuments(filter);
  const cursor = Order.find(filter).select(FIELDS).sort(sort).limit(MAX_ROWS).lean().cursor();

  async function* rows() {
    for await (const o of cursor) {
      yield [
        ...(admin ? [names.get(String(o.restaurantId)) ?? ""] : []),
        o.shortCode,
        cairoDateTime(o.createdAt),
        o.tableNumber,
        STATUS_TEXT[o.status] ?? o.status,
        o.items.map((i) => `${i.qty}x ${i.name}`).join("; "),
        o.note ?? "",
        egp(o.totalPiastres),
        cairoDateTime(o.paidAt)
      ];
    }
  }

  await sendCsv(res, {
    filename: `orders-${Order.orderDay()}.csv`,
    headers: [
      ...(admin ? ["Restaurant"] : []),
      "Order code", "Placed (Cairo time)", "Table", "Status", "Items", "Note", "Total (EGP)", "Paid (Cairo time)"
    ],
    rows: rows(),
    truncated: total > MAX_ROWS,
    onClose: () => cursor.close().catch(() => {})
  });
}

module.exports = { exportOrders, STATUS_TEXT };
