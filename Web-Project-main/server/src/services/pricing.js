// Prices an order from the restaurant's menu in the database.
// Only menuItemId and qty are read from the request: any price the browser sends is ignored.

const MAX_LINES = 30;
const MAX_QTY = 20;

// The one wording for dishes a guest can't order (sold out, hidden, or gone).
const unavailableMessage = (names) =>
  `Sorry, ${names.join(", ")} ${names.length === 1 ? "is" : "are"} no longer available`;

class PricingError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

// Checks the shape of [{ menuItemId, qty }] from req.body; throws a 400 PricingError.
function validateItems(requestedItems) {
  if (!Array.isArray(requestedItems) || requestedItems.length < 1 || requestedItems.length > MAX_LINES) {
    throw new PricingError(400, `items must be a list of 1 to ${MAX_LINES} lines`);
  }

  const seen = new Set();
  for (const item of requestedItems) {
    const id = item?.menuItemId;
    if (typeof id !== "string" || !id) {
      throw new PricingError(400, "each item needs a menuItemId");
    }
    if (!Number.isInteger(item.qty) || item.qty < 1 || item.qty > MAX_QTY) {
      throw new PricingError(400, `qty must be a whole number from 1 to ${MAX_QTY}`);
    }
    if (seen.has(id)) {
      throw new PricingError(400, "each menu item may appear only once");
    }
    seen.add(id);
  }
}

// requestedItems: [{ menuItemId, qty }] from req.body
// menuItems: this restaurant's MenuItem documents (or plain objects) for those ids
// -> { lines: [{ menuItemId, name, unitPricePiastres, qty, lineTotalPiastres }], totalPiastres }
function priceOrder(requestedItems, menuItems) {
  validateItems(requestedItems);

  const menuById = new Map(menuItems.map((menuItem) => [String(menuItem._id), menuItem]));

  const unknown = requestedItems.filter((item) => !menuById.has(item.menuItemId));
  if (unknown.length) {
    throw new PricingError(400, "Some items are not on this menu", {
      code: "UNKNOWN_ITEMS",
      items: unknown.map((item) => ({ id: item.menuItemId }))
    });
  }

  const soldOut = requestedItems
    .map((item) => menuById.get(item.menuItemId))
    .filter((menuItem) => !menuItem.isAvailable);
  if (soldOut.length) {
    throw new PricingError(409, unavailableMessage(soldOut.map((menuItem) => menuItem.name)), {
      code: "ITEMS_UNAVAILABLE",
      items: soldOut.map((menuItem) => ({ id: String(menuItem._id), name: menuItem.name }))
    });
  }

  const lines = requestedItems.map((item) => {
    const menuItem = menuById.get(item.menuItemId);
    if (!Number.isInteger(menuItem.pricePiastres)) {
      throw new Error(`Menu item ${menuItem._id} has a non-integer price`);
    }
    return {
      menuItemId: menuItem._id,
      name: menuItem.name,
      unitPricePiastres: menuItem.pricePiastres,
      qty: item.qty,
      lineTotalPiastres: menuItem.pricePiastres * item.qty
    };
  });

  const totalPiastres = lines.reduce((sum, line) => sum + line.lineTotalPiastres, 0);
  return { lines, totalPiastres };
}

module.exports = {
  priceOrder, validateItems, unavailableMessage, PricingError, MAX_LINES, MAX_QTY
};
