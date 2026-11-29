// Table QR codes point guests to PUBLIC_BASE_URL/t/<qrToken> (never a database _id, rule 4).
const QRCode = require("qrcode");

const QR_OPTIONS = { width: 600, margin: 2 };

function tableUrl(qrToken) {
  const base = (process.env.PUBLIC_BASE_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/t/${qrToken}`;
}

// -> Promise<Buffer> of a PNG image
function qrPng(text) {
  return QRCode.toBuffer(text, { ...QR_OPTIONS, type: "png" });
}

module.exports = { tableUrl, qrPng, QR_OPTIONS };
