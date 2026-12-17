// CSV files for Excel: UTF-8 with a byte order mark (so Arabic names open correctly), CRLF lines,
// and protection against CSV formula injection. A guest's order note or a menu item name is text
// somebody else typed; if it starts with = + - @ (or a tab or carriage return) Excel would run it
// as a formula. Such a cell gets a ' in front, which Excel shows as plain text.
const { once } = require("events");

const BOM = "\uFEFF";
const FORMULA_START = /^[=+\-@\t\r]/;
const MAX_ROWS = 10000;

// One cell: text or a number -> the text to write in the file
function cell(value) {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const line = (values) => values.map(cell).join(",") + "\r\n";

// Piastres (whole number) -> "70.50". Integer arithmetic only (CLAUDE.md rule 1).
function egp(piastres) {
  const whole = Math.trunc(piastres / 100);
  return `${whole}.${String(Math.abs(piastres % 100)).padStart(2, "0")}`;
}

const cairoFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

// Date -> "2026-12-11 21:05" in Cairo time, "" for no date
function cairoDateTime(date) {
  if (!date) return "";
  const p = Object.fromEntries(cairoFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

// Sends the file. rows: an async iterable of arrays. Headers go out first, so any input problem
// must be found BEFORE calling this (an error afterwards can't be a JSON reply).
async function sendCsv(res, { filename, headers, rows, truncated = false, onClose }) {
  res.status(200);
  res.set({
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
    ...(truncated && { "X-Export-Truncated": "true" })
  });
  let closed = false;
  res.on("close", () => { closed = true; if (onClose) onClose(); });

  res.write(BOM + line(headers));
  for await (const row of rows) {
    if (closed) return;
    if (!res.write(line(row))) await once(res, "drain");
  }
  res.end();
}

module.exports = { cell, line, egp, cairoDateTime, sendCsv, BOM, MAX_ROWS };
