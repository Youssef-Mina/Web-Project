// Money is whole piastres (EGP x 100) everywhere on the server (CLAUDE.md rule 1).
// Managers type prices in EGP (70.50); this is the one place that turns that into piastres.

const MAX_PRICE_EGP = 100000; // anything above this on a café/restaurant menu is a typo

function priceError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

// 70.5 -> 7050. Throws a 400 error for non-numbers, negatives, more than 2 decimals or absurd values.
function egpToPiastres(priceEgp) {
  if (typeof priceEgp !== "number" || !Number.isFinite(priceEgp)) {
    throw priceError("priceEgp must be a number, e.g. 70.50");
  }
  if (priceEgp < 0) {
    throw priceError("priceEgp cannot be negative");
  }
  if (priceEgp > MAX_PRICE_EGP) {
    throw priceError(`priceEgp cannot be more than ${MAX_PRICE_EGP} EGP`);
  }
  // Floats can't hold 1.15 exactly (x100 = 114.99999999999999), so round, then check
  // nothing real was lost: 70.505 is 7050.5 piastres and is rejected.
  const piastres = Math.round(priceEgp * 100);
  if (Math.abs(priceEgp * 100 - piastres) > 1e-6) {
    throw priceError("priceEgp can have at most 2 decimals");
  }
  return piastres;
}

module.exports = { egpToPiastres, MAX_PRICE_EGP };
