// Anatomy of an Express app (Week 7): import -> middleware -> routes -> (errors last).
// server.js does the 4th part (listen), so this file can be reused by tests later.

// 1. Import and create
const fs = require("fs");
const path = require("path");
const express = require("express");
const cookieParser = require("cookie-parser");

const logger = require("./middleware/logger");
const notFound = require("./middleware/notFound");
const errorHandler = require("./middleware/errorHandler");
const { securityHeaders, corsForOwnOrigin, requireOwnOrigin } = require("./middleware/security");
const healthRoutes = require("./routes/health");
const publicRoutes = require("./routes/public");
const authRoutes = require("./routes/auth");
const staffRoutes = require("./routes/staff");
const adminRoutes = require("./routes/admin");
const managerRoutes = require("./routes/manager");
const paymentRoutes = require("./routes/payments");

// The built Angular guest app (cd client, then build). CLIENT_DIST lets tests point elsewhere.
const CLIENT_DIR = process.env.CLIENT_DIST
  || path.join(__dirname, "..", "..", "client", "dist", "client", "browser");

const app = express();

// Behind a proxy (Render, Nginx, ...) set TRUST_PROXY to the number of proxies (usually 1),
// so req.ip is the guest's address and rate limits work per guest.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set("trust proxy", Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
}

// 2. Middleware
app.use(logger);
app.use(securityHeaders());
app.use(corsForOwnOrigin());
app.use("/api", requireOwnOrigin);
// Paymob callbacks come before the 20kb JSON limit: that router parses its own (bigger) body.
app.use("/api/payments", paymentRoutes);
app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "..", "public")));
app.use(express.static(CLIENT_DIR, { index: false })); // Angular's JS/CSS; "/" stays the landing page

// 3. Routes
app.use("/api/health", healthRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/staff", staffRoutes);
app.use("/api/manager", managerRoutes);
app.use("/api/admin", adminRoutes);

// Table QR codes open /t/<qrToken>; guests track at /orders/<id>?t=<token>;
// staff use /login, /r/<page> (also deeper, like /r/menu/dishes/new) and /admin/<page>.
// All of them get the Angular app, which reads the URL and shows the right page.
app.get(["/t/:qrToken", "/orders/:id", "/login", "/r/*", "/admin", "/admin/*"], (req, res) => {
  const indexFile = path.join(CLIENT_DIR, "index.html");
  if (!fs.existsSync(indexFile)) {
    return res.status(503).type("text").send("Client not built. Run npm run build in client/");
  }
  res.sendFile(indexFile);
});

// 4. Errors — registered LAST (Week 8)
app.use("/api", notFound);
app.use(errorHandler);

module.exports = app;
