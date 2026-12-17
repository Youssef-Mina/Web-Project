// The API moved under /api/v1. For one release, an old address (/api/public/..., /api/auth/...)
// answers 308 Permanent Redirect to the same address under /api/v1, query string included.
// 308 (not 301/302) keeps the method and the body, so an old POST arrives as the same POST.
// Mounted at /api after the real routes, so /api/v1/... and the /api/health alias never get here.
// TODO next release: remove this middleware (old addresses then get the JSON 404).
const V1 = /^\/v1(\/|$)/i;

function redirectToV1(req, res, next) {
  if (V1.test(req.path)) return next(); // an unknown /api/v1 path: the JSON 404 answers it
  // req.url is the part after /api and always starts with "/", so the target stays on this site
  res.redirect(308, `/api/v1${req.url}`);
}

module.exports = redirectToV1;
