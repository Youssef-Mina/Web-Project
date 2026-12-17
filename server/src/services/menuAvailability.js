// Can a guest order this menu item right now? Only if it is
//   active (on the menu), isAvailable (not sold out) and its category is active.
// Used when placing an order and again when paying, so a dish hidden or sold out
// in between is caught before the guest is charged.
const Category = require("../models/Category");
const MenuItem = require("../models/MenuItem");

// Items saved before the `active` field existed have no value: they count as active.
const NOT_HIDDEN = { active: { $ne: false } };

// -> [{ _id, name, pricePiastres, isAvailable }] for this restaurant's items among `ids`.
// isAvailable here is the combined answer; an unknown id is simply not in the list.
async function loadOrderableItems(restaurantId, ids) {
  const items = await MenuItem.find({ restaurantId, _id: { $in: ids } })
    .select("name pricePiastres isAvailable active categoryId");

  const categoryIds = [...new Set(items.map((item) => String(item.categoryId)))];
  const activeCategories = await Category.find({ restaurantId, _id: { $in: categoryIds }, ...NOT_HIDDEN })
    .select("_id");
  const shownCategory = new Set(activeCategories.map((category) => String(category._id)));

  return items.map((item) => ({
    _id: item._id,
    name: item.name,
    pricePiastres: item.pricePiastres,
    isAvailable: item.isAvailable && item.active !== false && shownCategory.has(String(item.categoryId))
  }));
}

module.exports = { loadOrderableItems, NOT_HIDDEN };
