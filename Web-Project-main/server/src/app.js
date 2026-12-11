// Anatomy of an Express app (Week 7): import -> middleware -> routes -> (errors last).
// server.js does the 4th part (listen), so this file can be reused by tests later.

// 1. Import and create
const fs = require("fs");
const path = require("path");
const express = require("express");
const compression = require("compression");
const cookieParser = require("cookie-parser");

const logger = require("./middleware/logger");
const notFound = require("./middleware/notFound");
const redirectToV1 = require("./middleware/legacyApi");
const errorHandler = require("./middleware/errorHandler");
const { securityHeaders, corsForOwnOrigin, requireOwnOrigin } = require("./middleware/security");
const healthRoutes = require("./routes/health");
const publicRoutes = require("./routes/public");
const authRoutes = require("./routes/auth");
const staffRoutes = require("./routes/staff");
const adminRoutes = require("./routes/admin");
const managerRoutes = require("./routes/manager");
const paymentRoutes = require("./routes/payments");
const { createDocsRouter, docsEnabled } = require("./routes/docs");

// The built Angular guest app (cd client, then build). CLIENT_DIST lets tests point elsewhere.
const CLIENT_DIR = process.env.CLIENT_DIST
  || path.join(__dirname, "..", "..", "client", "dist", "client", "browser");

// Angular's build names every JS/CSS file with a content hash (main-BGXJYBS3.js), so a file's
// contents never change: browsers may keep it for a year. A new build gets new names.
const HASHED_FILE = /-[A-Za-z0-9_-]{8}\.(js|css)$/;
const YEAR_SECONDS = 365 * 24 * 60 * 60;

function cacheBuiltFiles(res, filePath) {
  if (HASHED_FILE.test(filePath)) {
    res.setHeader("Cache-Control", `public, max-age=${YEAR_SECONDS}, immutable`);
  }
}

const app = express();

// Behind a proxy (Render, Nginx, ...) set TRUST_PROXY to the number of proxies (usually 1),
// so req.ip is the guest's address and rate limits work per guest.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set("trust proxy", Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
}

// 2. Middleware
app.use(logger);
// gzip for text responses over 1 KB: the guest app's JS shrinks about 4x on mobile data
app.use(compression());
app.use(securityHeaders());
app.use(corsForOwnOrigin());
app.use("/api", requireOwnOrigin);
// Paymob callbacks come before the 20kb JSON limit: that router parses its own (bigger) body.
app.use("/api/v1/payments", paymentRoutes);
// The old Paymob addresses are served as they are, not redirected: they are saved in Paymob's
// dashboard and in intentions created before the move, and a server-to-server callback might
// not follow a redirect. Remove together with middleware/legacyApi.js next release.
app.use("/api/payments", paymentRoutes);
app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "..", "public")));
// Angular's JS/CSS; "/" stays the landing page
app.use(express.static(CLIENT_DIR, { index: false, setHeaders: cacheBuiltFiles }));

// 3. Routes, all under /api/v1 (a future breaking change goes to /api/v2 next to it)
const v1 = express.Router();
v1.use("/health", healthRoutes);
v1.use("/public", publicRoutes);
v1.use("/auth", authRoutes);
v1.use("/staff", staffRoutes);
v1.use("/manager", managerRoutes);
v1.use("/admin", adminRoutes);
// Swagger UI + OpenAPI JSON: outside production, or in production only with DOCS_ENABLED=true
// (Swagger UI works under the app's strict CSP, so the docs path needs no CSP exception.)
if (docsEnabled()) v1.use("/docs", createDocsRouter());
app.use("/api/v1", v1);
// Unversioned alias for uptime monitors and Render's health check: kept, never redirected.
app.use("/api/health", healthRoutes);
// Any other old /api/... address -> 308 to /api/v1/... (for one release)
app.use("/api", redirectToV1);

// 4. /api paths no route matched -> JSON 404 (before the fallback, so they never get the app)
app.use("/api", notFound);

// 5. Every other GET gets the Angular app, which reads the URL and shows the right page, so a
// refresh works everywhere: /t/<qrToken>/cart, /orders/<id>, /account, /r/..., /admin/...
// A path with a file extension that static didn't find is a missing file (an old bundle after a
// deploy, /llms.txt, ...): a real 404, not the app with 200. App URLs never contain a dot.
app.get("*", (req, res) => {
  if (path.extname(req.path)) {
    return res.status(404).type("text").send("Not found");
  }
  const indexFile = path.join(CLIENT_DIR, "index.html");
  if (!fs.existsSync(indexFile)) {
    return res.status(503).type("text").send("Client not built. Run npm run build in client/");
  }
  // Always revalidate the page itself, so phones pick up a new deploy's bundle names at once
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(indexFile);
});

// 6. Errors — registered LAST (Week 8)
app.use(errorHandler);

module.exports = app;
