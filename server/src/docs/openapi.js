// Builds the OpenAPI 3 document served at /api/v1/docs.
// swagger-jsdoc reads the @openapi blocks in components.js and paths/*.js (kept apart from the route
// files, so routes stay readable). Paths are relative to the server entry "/api/v1".
// test/openapi.test.js checks that every real route has an entry here, and the reverse.
const path = require("path");
const swaggerJsdoc = require("swagger-jsdoc");

const definition = {
  openapi: "3.0.3",
  info: {
    title: "Qflip API",
    version: "1.0.0",
    description: [
      "REST API of Qflip, a QR restaurant ordering platform for Egypt. Guests scan a table QR code, order and pay",
      "by card in EGP without an account. After a verified Paymob payment the kitchen gets one ticket.",
      "",
      "**Conventions**",
      "- Every route is under `/api/v1`. Every error is `{ \"error\": \"message\" }`.",
      "- Money is always whole **piastres** (EGP x 100). The server prices every order from the database.",
      "- Staff authenticate with the httpOnly cookie `token` (see the Authorize button / `cookieAuth`). Roles: `platform_admin`, `manager`, `kitchen`, `waiter`; guests have no login.",
      "- Staff queries are limited to the logged-in user's restaurant (taken from the session, never from the request).",
      "  Another restaurant's record is a 404.",
      "- Any route can also answer `500 { \"error\": \"Server error\" }`, and `413` for a JSON body over 20 kB (Paymob callback: 256 kB).",
      "- Old addresses without `/v1` answer 308 and redirect to `/api/v1/...` (the Paymob `/api/payments/...` addresses are served as they are).",
      "- Live updates (orders and subscription changes) use Socket.IO on the same port, namespaces `/staff` and `/guest`;",
      "  they are not REST and are described in docs/architecture.md."
    ].join("\n")
  },
  servers: [{ url: "/api/v1", description: "This server" }],
  tags: [
    { name: "Health" },
    { name: "Guest", description: "No login. Everything is looked up from the QR token or the order's tracking token." },
    { name: "Payments", description: "Paymob, server to server and the guest's return." },
    { name: "Auth", description: "Staff login and session." },
    { name: "Staff board", description: "Kitchen / waiter order board (manager, kitchen, waiter)." },
    { name: "Manager", description: "Orders and figures of the manager's own restaurant." },
    { name: "Manager - menu" },
    { name: "Manager - tables" },
    { name: "Manager - staff" },
    { name: "Admin - restaurants", description: "platform_admin only." },
    { name: "Admin - payments" },
    { name: "Admin - orders" },
    { name: "Admin - subscriptions" },
    { name: "Admin - plans" },
    { name: "Admin - analytics" }
  ]
};

function buildSpec() {
  return swaggerJsdoc({
    definition,
    // swagger-jsdoc takes glob patterns; forward slashes work on Windows too
    apis: [
      path.join(__dirname, "components.js"),
      path.join(__dirname, "paths", "*.js")
    ].map((file) => file.replace(/\\/g, "/")),
    failOnErrors: true
  });
}

module.exports = { buildSpec };
