// Small checks for manager request bodies. Each returns the clean value or throws a 400,
// which the route's catch passes to the central error handler as { error }.

class InputError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

// Required, trimmed text of 1..maxLength characters
function cleanText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new InputError(`${field} is required`);
  }
  if (value.trim().length > maxLength) {
    throw new InputError(`${field} can be at most ${maxLength} characters`);
  }
  return value.trim();
}

function cleanBoolean(value, field) {
  if (typeof value !== "boolean") {
    throw new InputError(`${field} must be true or false`);
  }
  return value;
}

module.exports = { InputError, cleanText, cleanBoolean };
