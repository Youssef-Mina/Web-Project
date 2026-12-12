// npm test — the OpenAPI document (src/docs) must describe exactly the routes under /api/v1,
// and /api/v1/docs is on outside production but off in production unless DOCS_ENABLED=true.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const request = require("supertest");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const { buildSpec } = require("../src/docs/openapi");
const { docsEnabled } = require("../src/routes/docs");

const METHODS = ["get", "post", "put", "patch", "delete"];

// Express 4 keeps mount paths only as a regexp; ours are all plain strings like "/api/v1".
function mountPath(layer) {
  return layer.regexp.source
    .replace("^", "")
    .replace("\\/?(?=\\/|$)", "")
    .replace(/\\\//g, "/");
}

// Every "METHOD /path" registered below `stack`, with :id written as {id}
function collect(stack, prefix, found) {
  for (const layer of stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) {
        found.add(`${method.toUpperCase()} ${prefix}${layer.route.path}`.replace(/:(\w+)/g, "{$1}"));
      }
    } else if (layer.name === "router" && layer.handle.stack) {
      collect(layer.handle.stack, prefix + mountPath(layer), found);
    }
  }
}

function realRoutes() {
  const found = new Set();
  collect(app._router.stack, "", found);
  return [...found]
    .filter((r) => r.split(" ")[1].startsWith("/api/v1/"))
    .filter((r) => !r.split(" ")[1].startsWith("/api/v1/docs"))
    .map((r) => r.replace(" /api/v1", " ")) // the spec's server URL is /api/v1
    .map((r) => (r.endsWith("/") ? r.slice(0, -1) : r)) // a router's "/" route: /health/ is /health
    .sort();
}

function documentedRoutes() {
  const routes = [];
  for (const [url, item] of Object.entries(buildSpec().paths)) {
    for (const method of Object.keys(item).filter((m) => METHODS.includes(m))) {
      routes.push(`${method.toUpperCase()} ${url}`);
    }
  }
  return routes.sort();
}

test("every /api/v1 route is documented, and nothing undocumented-in-code is documented", () => {
  const real = realRoutes();
  const documented = documentedRoutes();
  assert.ok(real.length > 50, `found only ${real.length} routes, route discovery is broken`);
  assert.deepEqual(real.filter((r) => !documented.includes(r)), [], "routes missing from src/docs");
  assert.deepEqual(documented.filter((r) => !real.includes(r)), [], "documented routes that do not exist");
});

test("every operation documents its responses and says who may call it", () => {
  const spec = buildSpec();
  for (const [url, item] of Object.entries(spec.paths)) {
    for (const method of Object.keys(item).filter((m) => METHODS.includes(m))) {
      const op = item[method];
      const name = `${method.toUpperCase()} ${url}`;
      assert.ok(op.summary, `${name} has no summary`);
      assert.ok(op.responses && Object.keys(op.responses).length > 0, `${name} has no responses`);
      assert.match(op.description || "", /\*\*Role:\*\*/, `${name} does not name its role`);
      assert.ok(Array.isArray(op.security), `${name} must set security explicitly ([] for public)`);
      if (op.security.length > 0) assert.ok(op.responses[401], `${name} is protected but has no 401`);
    }
  }
  assert.deepEqual(Object.keys(spec.components.securitySchemes), ["cookieAuth"]);
  assert.equal(spec.components.securitySchemes.cookieAuth.in, "cookie");
});

test("docs are served outside production", async () => {
  const json = await request(app).get("/api/v1/docs/openapi.json");
  assert.equal(json.status, 200);
  assert.equal(json.body.openapi, "3.0.3");

  const page = await request(app).get("/api/v1/docs/");
  assert.equal(page.status, 200);
  assert.match(page.headers["content-type"], /html/);

  const redirect = await request(app).get("/api/v1/docs");
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.location, "/api/v1/docs/");
});

test("docsEnabled: production needs DOCS_ENABLED=true", () => {
  assert.equal(docsEnabled({}), true);
  assert.equal(docsEnabled({ NODE_ENV: "development" }), true);
  assert.equal(docsEnabled({ NODE_ENV: "production" }), false);
  assert.equal(docsEnabled({ NODE_ENV: "production", DOCS_ENABLED: "false" }), false);
  assert.equal(docsEnabled({ NODE_ENV: "production", DOCS_ENABLED: "true" }), true);
});

// app.js decides at load time, so production is checked in a fresh process
function statusInProduction(extraEnv) {
  const script = `
    const request = require("supertest");
    const app = require("./src/app");
    request(app).get("/api/v1/docs/openapi.json").then((res) => console.log(res.status));`;
  const out = execFileSync(process.execPath, ["-e", script], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, NODE_ENV: "production", NODE_TEST_CONTEXT: "", ...extraEnv },
    encoding: "utf8"
  });
  return Number(out.trim().split("\n").pop());
}

test("in production /api/v1/docs is a 404 unless DOCS_ENABLED=true", () => {
  assert.equal(statusInProduction({}), 404);
  assert.equal(statusInProduction({ DOCS_ENABLED: "true" }), 200);
});
