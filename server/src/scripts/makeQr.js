// npm run qr
// Writes one PNG per active table into server/qr-codes/, plus print.html:
// a page of 70 x 100 mm Qflip stickers (ink background, QR, mustard table bar) to print.
const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const mongoose = require("mongoose");
const QRCode = require("qrcode");
require("../models/Restaurant"); // registers the model so populate() works
const Table = require("../models/Table");
const { tableLabel } = require("../services/tableLabel");
const { qrFileName } = require("../services/qr");

const OUT_DIR = path.join(__dirname, "..", "..", "qr-codes");

// Restaurant names go into HTML, so escape them
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]
));

async function main() {
  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI is missing in server/.env");
    process.exit(1);
  }

  const baseUrl = (process.env.PUBLIC_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  await mongoose.connect(process.env.MONGO_URI);

  const tables = await Table.find({ active: true })
    .populate("restaurantId", "name slug")
    .sort({ restaurantId: 1, number: 1 });

  const cards = [];
  const fileNames = new Set();

  for (const table of tables) {
    const restaurant = table.restaurantId;
    if (!restaurant) continue;

    const url = `${baseUrl}/t/${table.qrToken}`;
    const file = path.join(OUT_DIR, qrFileName(restaurant.slug, table.number, fileNames));

    await QRCode.toFile(file, url, { width: 600, margin: 2 });
    const dataUrl = await QRCode.toDataURL(url, { width: 600, margin: 2 });

    const label = escapeHtml(tableLabel(table.number));
    cards.push(`
      <div class="card">
        <p class="brand">Qflip</p>
        <p class="call">Order and pay <br>from your seat</p>
        <div class="qr"><img src="${dataUrl}" alt="QR code for ${escapeHtml(restaurant.name)}, ${label}"></div>
        <p class="bar">${label}</p>
      </div>`);

    console.log(`Wrote ${path.basename(file)}  ->  ${url}`);
  }

  // Four stickers to an A4 page
  const pages = [];
  for (let i = 0; i < cards.length; i += 4) pages.push(`<div class="page">${cards.slice(i, i + 4).join("")}</div>`);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Table QR codes</title>
<style>
  @page { size: A4; margin: 0; }
  body { font-family: "Bricolage Grotesque", system-ui, sans-serif; margin: 0; background: #FFF4DA;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { display: flex; flex-wrap: wrap; justify-content: center; gap: 10mm; padding: 10mm; }
  .card { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    width: 70mm; height: 100mm; padding: 7mm 5mm 5mm; border-radius: 5mm; background: #1E1B16; color: #FFF4DA;
    text-align: center; overflow: hidden; break-inside: avoid; }
  .card p { margin: 0; }
  .brand { color: #E9B44C; font-size: 5mm; font-weight: 800; line-height: 1; }
  .call { font-size: 6.2mm; font-weight: 800; line-height: 1.05; letter-spacing: -0.02em; }
  .qr { display: grid; place-items: center; width: 38mm; height: 38mm; border-radius: 4mm; background: #fff; }
  .qr img { display: block; width: 33mm; height: 33mm; }
  .bar { box-sizing: border-box; width: 100%; padding: 2.2mm 2mm; border-radius: 999px; background: #E9B44C;
    color: #1E1B16; font-size: 8mm; font-weight: 800; line-height: 1.1; white-space: nowrap; overflow: hidden;
    text-overflow: ellipsis; }
  .page { display: contents; }
  /* Two columns x two rows per A4 page */
  @media print {
    body { background: #fff; }
    .sheet { display: block; padding: 0; }
    .page { display: grid; grid-template-columns: repeat(2, 70mm); grid-auto-rows: 100mm; justify-content: center;
      align-content: center; gap: 10mm; width: 210mm; height: 296mm; overflow: hidden; break-after: page; }
    .page:last-child { break-after: auto; }
  }
</style>
</head>
<body><div class="sheet">${pages.join("")}</div></body>
</html>`;

  fs.writeFileSync(path.join(OUT_DIR, "print.html"), html);
  console.log(`\nOpen ${path.join(OUT_DIR, "print.html")} in a browser to print the cards.`);
}

main()
  .catch((err) => {
    console.error("QR generation failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
