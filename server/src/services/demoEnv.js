// Rules for server/.env.demo, the settings of the laptop demo (docs/demo-day.md).
// Nothing here returns or prints a secret.
const DEMO_DATABASE = "qr_ordering_demo";
const URL_NAMES = ["PUBLIC_BASE_URL", "PUBLIC_API_URL"];

// "mongodb+srv://user:pw@host/<name>?options" -> "<name>", or "" when there is none
function databaseName(mongoUri) {
  const match = /^mongodb(?:\+srv)?:\/\/[^/?]+\/([^?]*)/.exec(mongoUri || "");
  return match ? match[1] : "";
}

// -> what is wrong (names only, never values), or null. Keeps the demo out of the development data.
function demoEnvProblem(env) {
  if (databaseName(env.MONGO_URI) !== DEMO_DATABASE) {
    return `MONGO_URI must name the database ${DEMO_DATABASE}`;
  }
  if (env.NODE_ENV !== "production") return "NODE_ENV must be production";
  return null;
}

// -> "https://host" for a bare https address, otherwise null
function publicOrigin(value) {
  try {
    const url = new URL(String(value).trim());
    const bare = url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
    return url.protocol === "https:" && bare ? url.origin : null;
  } catch {
    return null;
  }
}

// The file's text with both public addresses set to `origin`. Other lines stay as they are.
function setPublicUrls(text, origin) {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  let result = text;
  for (const name of URL_NAMES) {
    const line = new RegExp(`^[ \\t]*${name}[ \\t]*=[^\\r\\n]*`, "gm");
    if (line.test(result)) {
      result = result.replace(line, () => `${name}=${origin}`);
    } else {
      if (result && !result.endsWith("\n")) result += newline;
      result += `${name}=${origin}${newline}`;
    }
  }
  return result;
}

module.exports = { DEMO_DATABASE, databaseName, demoEnvProblem, publicOrigin, setPublicUrls };
