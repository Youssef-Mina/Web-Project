// Live order updates over Socket.IO, on the same HTTP server and port as the API.
//
//   /staff  namespace: authenticated by the same httpOnly session cookie as the API (JWT checked,
//           user loaded, active, tokenVersion current). The socket joins "restaurant:<id>" with the
//           id from the user record only (CLAUDE.md rule 3). Clients can't choose or join rooms.
//   /guest  namespace: the handshake must carry { orderId, trackingToken } for an existing order;
//           only then does the socket join "order:<id>".
//
// Routes call orderUpdated(order) after an order's status changes. The event carries only
// { orderId, status, at }: no items, prices, table or tokens. Boards refetch over REST.
// The subscriptions job calls subscriptionUpdated(subscription): "subscription:updated"
// { status, at } goes to that restaurant's staff only.
const mongoose = require("mongoose");
const { Server } = require("socket.io");
const Order = require("../models/Order");
const { userFromToken, COOKIE_NAME } = require("../middleware/auth");
const { isOwnOrigin } = require("../middleware/security");

const EVENT = "order:updated";
const SUBSCRIPTION_EVENT = "subscription:updated";
// Statuses the boards and the guest page react to
const LIVE_STATUSES = ["paid", "preparing", "ready", "served", "payment_failed", "refunded", "expired"];
const STAFF_ROLES = ["manager", "kitchen", "waiter"];
// Same shape as tracking tokens checked by GET /api/v1/public/orders/:id
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const ORDER_NOT_FOUND = "Order not found";

let io = null;

const restaurantRoom = (id) => `restaurant:${id}`;
const orderRoom = (id) => `order:${id}`;

// One cookie's value from a Cookie header; the raw value if it isn't valid URI encoding
function readCookie(header, name) {
  for (const part of String(header || "").split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

// CSRF-style defence for the handshake: a browser always sends Origin, and it must be ours.
// No Origin (server-to-server, tests) is let through, as for the REST API.
function allowRequest(req, callback) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  const ok = !origin || isOwnOrigin(origin, [`http://${host}`, `https://${host}`]);
  callback(ok ? null : "Unknown origin", ok);
}

async function authenticateStaff(socket, next) {
  try {
    const token = readCookie(socket.handshake.headers.cookie, COOKIE_NAME);
    const { user, error } = await userFromToken(token);
    if (!user) return next(new Error(error));
    if (!STAFF_ROLES.includes(user.role) || !user.restaurantId) {
      return next(new Error("You don't have access to this"));
    }
    socket.data.restaurantId = String(user.restaurantId);
    next();
  } catch (err) {
    console.error("Live staff handshake failed:", err.message);
    next(new Error("Live updates are unavailable"));
  }
}

async function authenticateGuest(socket, next) {
  try {
    const { orderId, trackingToken } = socket.handshake.auth || {};
    if (typeof orderId !== "string" || !mongoose.isValidObjectId(orderId)
      || typeof trackingToken !== "string" || !TOKEN_PATTERN.test(trackingToken)) {
      return next(new Error(ORDER_NOT_FOUND));
    }
    const order = await Order.findOne({ _id: orderId, trackingToken }).select("_id");
    if (!order) return next(new Error(ORDER_NOT_FOUND));
    socket.data.orderId = String(order._id);
    next();
  } catch (err) {
    console.error("Live guest handshake failed:", err.message);
    next(new Error("Live updates are unavailable"));
  }
}

// Called once from server.js (and tests) with the http.Server the API listens on.
function attach(httpServer) {
  io = new Server(httpServer, {
    serveClient: false, // the Angular app bundles socket.io-client
    // No cors option: same-origin only, no CORS headers for anyone else
    allowRequest
  });

  // The default namespace is not used: refuse it so nobody idles on it
  io.of("/").use((socket, next) => next(new Error("Unknown namespace")));

  const staff = io.of("/staff");
  staff.use(authenticateStaff);
  staff.on("connection", (socket) => socket.join(restaurantRoom(socket.data.restaurantId)));

  const guest = io.of("/guest");
  guest.use(authenticateGuest);
  guest.on("connection", (socket) => socket.join(orderRoom(socket.data.orderId)));

  return io;
}

// After a status change: tell that restaurant's staff and that order's guest.
// Never throws: a live-update problem must not fail the request that changed the order.
function orderUpdated(order) {
  try {
    if (!io || !order || !LIVE_STATUSES.includes(order.status)) return;
    const event = {
      orderId: String(order._id),
      status: order.status,
      at: new Date().toISOString()
    };
    io.of("/staff").to(restaurantRoom(order.restaurantId)).emit(EVENT, event);
    io.of("/guest").to(orderRoom(order._id)).emit(EVENT, event);
  } catch (err) {
    console.error("Live update failed:", err.message);
  }
}

// After the subscriptions job changes a restaurant's subscription. Never throws.
function subscriptionUpdated(subscription) {
  try {
    if (!io || !subscription) return;
    io.of("/staff").to(restaurantRoom(subscription.restaurantId)).emit(SUBSCRIPTION_EVENT, {
      status: subscription.status,
      at: new Date().toISOString()
    });
  } catch (err) {
    console.error("Live update failed:", err.message);
  }
}

async function close() {
  if (!io) return;
  const closing = io;
  io = null;
  // Disconnect clients only; the http server is closed by whoever started it
  closing.disconnectSockets(true);
  for (const name of ["/", "/staff", "/guest"]) closing.of(name).disconnectSockets(true);
}

module.exports = { attach, orderUpdated, subscriptionUpdated, close, LIVE_STATUSES, EVENT, SUBSCRIPTION_EVENT };
