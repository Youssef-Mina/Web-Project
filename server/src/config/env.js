// Required settings in server/.env. server.js checks them before connecting, so a missing
// one stops the server at startup instead of breaking the first payment hours later.
const REQUIRED = [
  "MONGO_URI",
  "JWT_SECRET",
  "PUBLIC_BASE_URL",
  "PUBLIC_API_URL",
  "PAYMOB_SECRET_KEY",
  "PAYMOB_PUBLIC_KEY",
  "PAYMOB_HMAC_SECRET",
  "PAYMOB_CARD_INTEGRATION_ID"
];

// Optional: dish photos. Without them the photo routes answer "not set up" and the app
// works as before. Set all three or none.
const OPTIONAL = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];

function isUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// Returns a list of problems (names and rules only, never the values). Empty list = OK.
function checkEnv(env = process.env) {
  const problems = [];
  const missing = REQUIRED.filter((name) => !env[name] || !env[name].trim());
  if (missing.length) problems.push(`Missing: ${missing.join(", ")}`);

  const cloudSet = OPTIONAL.filter((name) => env[name] && env[name].trim());
  if (cloudSet.length && cloudSet.length < OPTIONAL.length) {
    problems.push(`Cloudinary is half set up: set all of ${OPTIONAL.join(", ")} or none`);
  }

  if (env.JWT_SECRET && env.JWT_SECRET.length < 32) {
    problems.push("JWT_SECRET must be at least 32 characters");
  }
  for (const name of ["PUBLIC_BASE_URL", "PUBLIC_API_URL"]) {
    if (env[name] && !isUrl(env[name])) problems.push(`${name} must be an http(s) URL`);
  }
  if (env.PAYMOB_CARD_INTEGRATION_ID && !/^\d+$/.test(env.PAYMOB_CARD_INTEGRATION_ID)) {
    problems.push("PAYMOB_CARD_INTEGRATION_ID must be a number");
  }

  if (env.NODE_ENV === "production") {
    // Secure cookies only travel over HTTPS, and Paymob needs HTTPS for callbacks.
    for (const name of ["PUBLIC_BASE_URL", "PUBLIC_API_URL"]) {
      if (env[name] && isUrl(env[name]) && new URL(env[name]).protocol !== "https:") {
        problems.push(`${name} must use https in production`);
      }
    }
  }
  return problems;
}

module.exports = { REQUIRED, OPTIONAL, checkEnv };
