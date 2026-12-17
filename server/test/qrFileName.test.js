// npm test — "npm run qr" file names: a table can be called anything, the file must save on Windows.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { qrFileName } = require("../src/services/qr");

test("ordinary names stay as they are", () => {
  assert.equal(qrFileName("nile-cafe", "7"), "nile-cafe-table-7.png");
  assert.equal(qrFileName("nile-cafe", "Terrace 10"), "nile-cafe-table-Terrace 10.png");
  assert.equal(qrFileName("nile-cafe", "شرفة ٧"),
    "nile-cafe-table-شرفة ٧.png");
});

test("characters Windows refuses become a dash", () => {
  assert.equal(qrFileName("nile-cafe", "A/B"), "nile-cafe-table-A-B.png");
  assert.equal(qrFileName("nile-cafe", "VIP: 1"), "nile-cafe-table-VIP- 1.png");
  assert.equal(qrFileName("nile-cafe", "a<>:\"\\|?*b"), "nile-cafe-table-a-b.png");
  assert.equal(qrFileName("nile-cafe", "up\tstairs\u0000"), "nile-cafe-table-up-stairs-.png");
});

test("a name can't leave the output folder", () => {
  const name = qrFileName("nile-cafe", "..\\..\\x");
  assert.equal(path.win32.basename(name), name);
  assert.equal(path.posix.basename(name), name);
});

test("two tables never share a file, even when only the case differs", () => {
  const taken = new Set();
  const names = ["A/B", "A-B", "A?B", "Bar", "bar", "bar-2"]
    .map((number) => qrFileName("nile-cafe", number, taken));
  assert.deepEqual(names, [
    "nile-cafe-table-A-B.png",
    "nile-cafe-table-A-B-2.png",
    "nile-cafe-table-A-B-3.png",
    "nile-cafe-table-Bar.png",
    "nile-cafe-table-bar-2.png",
    "nile-cafe-table-bar-2-2.png"
  ]);
});

test("every name can really be written to disk", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qr-names-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const taken = new Set();
  const numbers = ["A/B", "C:1", "why?", "*star*", "<x>", "a|b", "\"q\"", "back\\", "dot.", "CON", "7"];

  for (const number of numbers) {
    fs.writeFileSync(path.join(dir, qrFileName("nile-cafe", number, taken)), number);
  }
  assert.equal(fs.readdirSync(dir).length, numbers.length);
});
