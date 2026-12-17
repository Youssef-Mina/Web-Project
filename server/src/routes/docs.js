// API documentation: Swagger UI at /api/v1/docs and the raw OpenAPI 3 JSON at /api/v1/docs/openapi.json.
// Always on outside production; in production only when DOCS_ENABLED=true (see docsEnabled).
// The spec is built from src/docs (swagger-jsdoc). app.js mounts this router only when enabled,
// otherwise /api/v1/docs is an ordinary JSON 404.
const express = require("express");
const swaggerUi = require("swagger-ui-express");
const { buildSpec } = require("../docs/openapi");

function docsEnabled(env = process.env) {
  return env.NODE_ENV !== "production" || env.DOCS_ENABLED === "true";
}

function createDocsRouter() {
  const spec = buildSpec(); // a broken @openapi block stops the server at startup, not on first visit
  const router = express.Router();

  router.get("/openapi.json", (req, res) => res.json(spec));

  // Swagger UI loads its files with relative links, so the page must live at ".../docs/"
  router.get("/", (req, res, next) => {
    const { pathname, search } = new URL(req.originalUrl, "http://localhost");
    if (pathname.endsWith("/")) return next();
    res.redirect(302, `${pathname}/${search}`);
  });

  router.use(
    "/",
    swaggerUi.serve,
    swaggerUi.setup(spec, {
      customSiteTitle: "Qflip API docs",
      swaggerOptions: { docExpansion: "list", tagsSorter: "alpha", operationsSorter: "alpha" }
    })
  );
  return router;
}

module.exports = { createDocsRouter, docsEnabled };
