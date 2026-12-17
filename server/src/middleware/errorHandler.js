// Centralized error handling (Weeks 8 and 9).
// Four parameters tell Express this is an error handler. next(err) in any route jumps here.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Response already started: let Express close the connection.
  if (res.headersSent) return next(err);

  // Body was not valid JSON (thrown by express.json())
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON body" });
  }

  // A schema rule failed: required, enum, minlength, ...
  if (err.name === "ValidationError") {
    return res.status(400).json({ error: err.message });
  }

  // e.g. /something/abc where abc is not a valid ObjectId
  if (err.name === "CastError") {
    return res.status(400).json({ error: "Invalid id" });
  }

  // A unique field is already used
  if (err.code === 11000) {
    return res.status(409).json({ error: "Already exists" });
  }

  // Body bigger than the JSON limit
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body is too large" });
  }

  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;

  // Log real server bugs for us; the client only ever gets a clean message, never a stack
  // trace. Library errors marked expose:false get the generic message too.
  if (status >= 500 || err.expose === false) {
    console.error(err);
    return res.status(status).json({ error: status >= 500 ? "Server error" : "Bad request" });
  }

  // A plan limit also says so in a machine-readable way, so a page can offer "change plan"
  res.status(status).json({ error: err.message, ...(err.code === "PLAN_LIMIT" && { code: err.code }) });
}

module.exports = errorHandler;
