// npm run create-admin
// Asks for name, email and password in the terminal and creates THE platform_admin.
// Refuses if a platform_admin already exists.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const readline = require("readline");
const mongoose = require("mongoose");
const User = require("../models/User");

// Line-by-line prompter: works when typing (password hidden) and when input is piped.
function createPrompter() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: Boolean(process.stdin.isTTY)
  });
  const lines = [];
  const waiting = [];
  let closed = false;
  let muted = false;

  // readline echoes typed keys through this method; stay silent while muted
  const write = rl._writeToOutput.bind(rl);
  rl._writeToOutput = (text) => { if (!muted) write(text); };

  rl.on("line", (line) => (waiting.length ? waiting.shift()(line) : lines.push(line)));
  rl.on("close", () => {
    closed = true;
    while (waiting.length) waiting.shift()(null);
  });

  async function ask(question, { hidden = false } = {}) {
    process.stdout.write(question);
    muted = hidden;
    const line = lines.length ? lines.shift()
      : closed ? null
      : await new Promise((resolve) => waiting.push(resolve));
    muted = false;
    if (hidden && process.stdin.isTTY) process.stdout.write("\n");
    if (line === null) throw new Error("Input ended before all answers were given");
    return line;
  }

  return { ask, close: () => rl.close() };
}

async function main() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is missing in server/.env");
    process.exitCode = 1;
    return;
  }

  await mongoose.connect(process.env.MONGO_URI);

  const existing = await User.exists({ role: "platform_admin" });
  if (existing) {
    console.error("A platform_admin already exists. Nothing was created.");
    process.exitCode = 1;
    return;
  }

  const prompt = createPrompter();
  try {
    console.log("Create the platform admin\n");
    const name = (await prompt.ask("Name: ")).trim();
    const email = (await prompt.ask("Email: ")).trim().toLowerCase();
    const password = await prompt.ask(`Password (${User.MIN_PASSWORD}+ characters): `, { hidden: true });
    const again = await prompt.ask("Repeat password: ", { hidden: true });

    if (password !== again) {
      console.error("\nPasswords do not match. Nothing was created.");
      process.exitCode = 1;
      return;
    }

    const user = new User({ name, email, role: "platform_admin", restaurantId: null });
    user.password = password;
    await user.save();

    console.log(`\nPlatform admin created: ${user.email}`);
  } finally {
    prompt.close();
  }
}

main()
  .catch((err) => {
    if (err.code === 11000) {
      console.error("\nThat email is already used by another account. Nothing was created.");
    } else if (err.name === "ValidationError") {
      console.error("\n" + Object.values(err.errors).map((e) => e.message).join("\n"));
      console.error("Nothing was created.");
    } else {
      console.error("\ncreate-admin failed:", err.message);
    }
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
