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

// Characters Windows won't allow in a file name, and control characters.
const UNSAFE_IN_FILE_NAMES = /[<>:"/\\|?*\u0000-\u001f]+/g;

// -> "nile-cafe-table-Terrace 10.png" for the PNG files of "npm run qr".
// `taken` collects the names used so far: Windows ignores case, and "A/B" and "A-B" end up
// the same, so a repeat gets -2, -3 ... instead of overwriting another table's code.
function qrFileName(slug, number, taken = new Set()) {
  const base = `${slug}-table-${number}`.replace(UNSAFE_IN_FILE_NAMES, "-");
  let name = `${base}.png`;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    name = `${base}-${n}.png`;
  }
  taken.add(name.toLowerCase());
  return name;
}

module.exports = { tableUrl, qrPng, qrFileName, QR_OPTIONS };
