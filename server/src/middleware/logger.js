// Same shape as every middleware: (req, res, next). Week 8.
// Logs when the response finishes, so we can show the status code and time taken.
function logger(req, res, next) {
  const started = Date.now();

  res.on("finish", () => {
    const ms = Date.now() - started;
    // Path only: query strings carry tracking tokens (?t=) and Paymob data (?hmac=).
    const pathOnly = req.originalUrl.split("?")[0];
    console.log(`${req.method} ${pathOnly} ${res.statusCode} ${ms}ms`);
  });

  next(); // hand off to the next one — forget this and the request hangs
}

module.exports = logger;
