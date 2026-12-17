// npm test  (node:test, no database needed: these routes never touch MongoDB)
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

// A fake Angular build so the test doesn't depend on `ng build` having run
const distDir = fs.mkdtempSync(path.join(os.tmpdir(), "client-dist-"));
fs.writeFileSync(path.join(distDir, "index.html"), "<!doctype html><app-root></app-root>");
fs.writeFileSync(path.join(distDir, "main-TEST1234.js"), "console.log('app');");
// Big enough (> 1 KB) for compression to kick in
fs.writeFileSync(path.join(distDir, "chunk-BIGCHUNK.js"), `console.log('${"menu ".repeat(2000)}');`);
process.env.CLIENT_DIST = distDir;

const app = require("../src/app");

let server;
let base;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  fs.rmSync(distDir, { recursive: true, force: true });
});

test("GET /t/:qrToken serves the Angular index.html", async () => {
  const res = await fetch(`${base}/t/abcdefghijklmnopqrstuvwx`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.match(await res.text(), /<app-root>/);
});

test("staff app URLs serve the Angular index.html, so a refresh works", async () => {
  for (const url of [
    "/login", "/r/kitchen", "/r/waiter", "/r/menu", "/r/menu/dishes/new", "/r/menu/dishes/abc123",
    "/r/tables", "/r/staff", "/admin", "/admin/restaurants", "/admin/subscriptions"
  ]) {
    const res = await fetch(`${base}${url}`);
    assert.equal(res.status, 200, url);
    assert.match(await res.text(), /<app-root>/, url);
  }
});

test("the built JS bundle is served from the site root", async () => {
  const res = await fetch(`${base}/main-TEST1234.js`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /console\.log/);
});

test("the landing page at / still comes from server/public", async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.doesNotMatch(await res.text(), /<app-root>/);
});

test("guest pages and /account serve the Angular index.html on refresh", async () => {
  for (const url of [
    "/t/abcdefghijklmnopqrstuvwx/cart", "/account", "/orders/abc123?t=xyz",
    "/some/page/added/later", "/apiary" // only /api and /api/v1/... belong to the API
  ]) {
    const res = await fetch(`${base}${url}`);
    assert.equal(res.status, 200, url);
    assert.match(await res.text(), /<app-root>/, url);
  }
});

test("unknown /api paths still return the JSON 404", async () => {
  for (const url of ["/api", "/api/v1/", "/api/v1/nope", "/api/v1/public/nope", "/API/nope", "/api/v1/nope?x=1"]) {
    const res = await fetch(`${base}${url}`);
    assert.equal(res.status, 404, url);
    assert.match(res.headers.get("content-type"), /application\/json/, url);
    assert.ok((await res.json()).error, url);
  }
});

test("hashed bundles are cached for a year; index.html is always revalidated", async () => {
  const bundle = await fetch(`${base}/main-TEST1234.js`);
  assert.match(bundle.headers.get("cache-control"), /max-age=31536000/);
  assert.match(bundle.headers.get("cache-control"), /immutable/);

  const page = await fetch(`${base}/t/abcdefghijklmnopqrstuvwx`);
  assert.equal(page.headers.get("cache-control"), "no-cache");
});

test("responses are gzip-compressed when the browser accepts it", async () => {
  const res = await fetch(`${base}/chunk-BIGCHUNK.js`, { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-encoding"), "gzip");
  assert.match(await res.text(), /console\.log/); // fetch unzips it
});

test("a missing file is a 404, not the app (old bundles, typos, robots probes)", async () => {
  for (const url of ["/main-OLDHASH1.js", "/styles-GONE.css", "/llms.txt", "/.well-known/ard.json"]) {
    const res = await fetch(`${base}${url}`);
    assert.equal(res.status, 404, url);
    assert.doesNotMatch(await res.text(), /<app-root>/, url);
  }
});

test("robots.txt keeps crawlers out of private table and order links", async () => {
  const res = await fetch(`${base}/robots.txt`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/plain/);
  assert.match(await res.text(), /^User-agent: \*\s*\nDisallow: \/\s*$/m);
});

test("the fallback is for GET only: a POST to a page URL is not the app", async () => {
  const res = await fetch(`${base}/account`, { method: "POST" });
  assert.equal(res.status, 404);
  assert.doesNotMatch(await res.text(), /<app-root>/);
});
