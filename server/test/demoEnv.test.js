// The helpers behind "npm run demo", "demo:url" and "demo:create-admin" (docs/demo-day.md).
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { DEMO_DATABASE, databaseName, demoEnvProblem, publicOrigin, setPublicUrls } = require("../src/services/demoEnv");

describe("databaseName", () => {
  it("reads the database from a connection string", () => {
    assert.equal(databaseName("mongodb+srv://u:p%2Fw@c0.example.net/qr_ordering_demo?retryWrites=true"), "qr_ordering_demo");
    assert.equal(databaseName("mongodb://a:1,b:2/qr_ordering"), "qr_ordering");
  });

  it("is empty when there is none", () => {
    assert.equal(databaseName("mongodb+srv://u:p@c0.example.net/?appName=x"), "");
    assert.equal(databaseName("mongodb+srv://u:p@c0.example.net"), "");
    assert.equal(databaseName(undefined), "");
  });
});

describe("demoEnvProblem", () => {
  const good = { MONGO_URI: `mongodb+srv://u:secretpw@c0.example.net/${DEMO_DATABASE}`, NODE_ENV: "production" };

  it("accepts the demo database in production mode", () => {
    assert.equal(demoEnvProblem(good), null);
  });

  it("refuses another database without showing the connection string", () => {
    const problem = demoEnvProblem({ ...good, MONGO_URI: "mongodb+srv://u:secretpw@c0.example.net/qr_ordering" });
    assert.match(problem, /MONGO_URI/);
    assert.doesNotMatch(problem, /secretpw|c0\.example/);
  });

  it("refuses a file that isn't in production mode", () => {
    assert.match(demoEnvProblem({ ...good, NODE_ENV: "development" }), /NODE_ENV/);
  });
});

describe("publicOrigin", () => {
  it("keeps only the origin of an https address", () => {
    assert.equal(publicOrigin("https://Blue-Cat.trycloudflare.com/"), "https://blue-cat.trycloudflare.com");
    assert.equal(publicOrigin("  https://blue-cat.trycloudflare.com  "), "https://blue-cat.trycloudflare.com");
  });

  it("refuses anything else", () => {
    for (const bad of [
      undefined, "", "blue-cat.trycloudflare.com", "http://blue-cat.trycloudflare.com",
      "https://blue-cat.trycloudflare.com/t/abc", "https://blue-cat.trycloudflare.com?x=1",
      "https://user:pw@blue-cat.trycloudflare.com"
    ]) {
      assert.equal(publicOrigin(bad), null, String(bad));
    }
  });
});

describe("setPublicUrls", () => {
  const url = "https://blue-cat.trycloudflare.com";

  it("replaces both addresses and leaves every other line alone", () => {
    const before = "# c\r\nJWT_SECRET=abc$&def\r\nPUBLIC_BASE_URL=http://192.168.1.10:3000\r\nPUBLIC_API_URL=https://old.example.com\r\nTRUST_PROXY=1\r\n";
    assert.equal(
      setPublicUrls(before, url),
      `# c\r\nJWT_SECRET=abc$&def\r\nPUBLIC_BASE_URL=${url}\r\nPUBLIC_API_URL=${url}\r\nTRUST_PROXY=1\r\n`
    );
  });

  it("adds a line that is missing", () => {
    assert.equal(
      setPublicUrls("PORT=3000\nPUBLIC_BASE_URL=x", url),
      `PORT=3000\nPUBLIC_BASE_URL=${url}\nPUBLIC_API_URL=${url}\n`
    );
  });

  it("replaces every repeat, since the last one wins", () => {
    const after = setPublicUrls("PUBLIC_API_URL=a\nPUBLIC_API_URL=b\nPUBLIC_BASE_URL=c\n", url);
    assert.equal(after, `PUBLIC_API_URL=${url}\nPUBLIC_API_URL=${url}\nPUBLIC_BASE_URL=${url}\n`);
  });

  it("leaves commented lines as comments", () => {
    const after = setPublicUrls("# PUBLIC_BASE_URL=keep\n", url);
    assert.equal(after, `# PUBLIC_BASE_URL=keep\nPUBLIC_BASE_URL=${url}\nPUBLIC_API_URL=${url}\n`);
  });
});
