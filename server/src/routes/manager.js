// /api/v1/manager: the manager's own restaurant. This file checks the login once for every
// manager route, holds the menu routes (categories, menu items), and mounts tables and staff.
// Every query goes through scoped(req): restaurantId comes from req.user only, so another
// restaurant's record is a 404 (CLAUDE.md rule 3). Nothing is hard-deleted:
// a category or item is hidden with active:false. isAvailable:false only means sold out.
const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const Category = require("../models/Category");
const MenuItem = require("../models/MenuItem");
const { auth, requireRole, scoped } = require("../middleware/auth");
const { egpToPiastres } = require("../services/money");
const { InputError, cleanText, cleanBoolean } = require("../services/input");
const cloudinary = require("../services/cloudinary");
const { detectImageType } = require("../services/imageType");
const { listOrders } = require("../services/orderList");
const { exportOrders } = require("../services/orderExport");
const { exportLimiter } = require("../middleware/rateLimits");
const { managerAnalytics, checkNoQuery } = require("../services/managerAnalytics");
const tableRoutes = require("./managerTables");
const staffRoutes = require("./managerStaff");

const router = express.Router();

router.use(auth, requireRole("manager"));
router.use(tableRoutes);
router.use(staffRoutes);

const CATEGORY_NOT_FOUND = "Category not found";
const ITEM_NOT_FOUND = "Menu item not found";
const MAX_SORT_ORDER = 10000;

// ---- input checks: each returns the clean value or throws a 400 ----

const cleanName = (value, maxLength) => cleanText(value, "name", maxLength);

function cleanDescription(value) {
  if (typeof value !== "string") {
    throw new InputError("description must be text");
  }
  if (value.trim().length > 300) {
    throw new InputError("description can be at most 300 characters");
  }
  return value.trim();
}

function cleanSortOrder(value) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_SORT_ORDER) {
    throw new InputError(`sortOrder must be a whole number from 0 to ${MAX_SORT_ORDER}`);
  }
  return value;
}

// The category must be this restaurant's; anything else (bad id, other restaurant) is a 404.
async function findOwnCategory(req, categoryId) {
  if (typeof categoryId !== "string" || !mongoose.isValidObjectId(categoryId)) {
    return null;
  }
  return Category.findOne({ _id: categoryId, ...scoped(req) });
}

// Copies only the allowed fields that are present in the body, after checking each one.
// Anything else (restaurantId, pricePiastres, isAvailable, ...) is ignored.
function pickCategoryFields(body) {
  const fields = {};
  if (body.name !== undefined) fields.name = cleanName(body.name, 50);
  if (body.sortOrder !== undefined) fields.sortOrder = cleanSortOrder(body.sortOrder);
  if (body.active !== undefined) fields.active = cleanBoolean(body.active, "active");
  return fields;
}

function pickMenuItemFields(body) {
  const fields = {};
  if (body.name !== undefined) fields.name = cleanName(body.name, 80);
  if (body.description !== undefined) fields.description = cleanDescription(body.description);
  if (body.priceEgp !== undefined) fields.pricePiastres = egpToPiastres(body.priceEgp);
  if (body.sortOrder !== undefined) fields.sortOrder = cleanSortOrder(body.sortOrder);
  if (body.active !== undefined) fields.active = cleanBoolean(body.active, "active");
  return fields;
}

// ---- orders ----

// GET /api/v1/manager/orders?page&limit&status&from&to&minTotal&maxTotal&q&sort
// -> { items, page, limit, total, pages }. Always this manager's restaurant; ?restaurantId is ignored.
router.get("/orders", async (req, res, next) => {
  try {
    res.json(await listOrders(req.query, scoped(req)));
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/manager/orders/export.csv?status&from&to&minTotal&maxTotal&q&sort -> CSV of the same orders
// the page lists, this restaurant only (max 10,000 rows).
router.get("/orders/export.csv", exportLimiter, async (req, res, next) => {
  try {
    await exportOrders(res, req.query, scoped(req));
  } catch (err) {
    if (res.headersSent) return res.destroy(err); // can't send JSON in the middle of a file
    next(err);
  }
});

// GET /api/v1/manager/analytics -> today's figures, orders per hour, last 7 days vs the 7 before.
// No query parameters; the restaurant is always req.user's.
router.get("/analytics", async (req, res, next) => {
  try {
    checkNoQuery(req.query);
    res.json(await managerAnalytics(scoped(req).restaurantId));
  } catch (err) {
    next(err);
  }
});

// ---- categories ----

// GET /api/v1/manager/categories -> { categories } including inactive ones
router.get("/categories", async (req, res, next) => {
  try {
    const categories = await Category.find({ ...scoped(req) }).sort({ sortOrder: 1, name: 1 });
    res.json({ categories });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/manager/categories {name, sortOrder?, active?} -> 201 { category }
router.post("/categories", async (req, res, next) => {
  try {
    const body = req.body || {};
    const fields = pickCategoryFields(body);
    if (fields.name === undefined) {
      throw new InputError("name is required");
    }
    const category = await Category.create({ ...fields, ...scoped(req) });
    res.status(201).json({ category });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/manager/categories/:id {name?, sortOrder?, active?} -> { category }
router.patch("/categories/:id", async (req, res, next) => {
  try {
    const fields = pickCategoryFields(req.body || {});
    if (Object.keys(fields).length === 0) {
      throw new InputError("Send at least one of: name, sortOrder, active");
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: CATEGORY_NOT_FOUND });
    }

    const category = await Category.findOneAndUpdate(
      { _id: req.params.id, ...scoped(req) },
      { $set: fields },
      { new: true, runValidators: true }
    );
    if (!category) {
      return res.status(404).json({ error: CATEGORY_NOT_FOUND });
    }
    res.json({ category });
  } catch (err) {
    next(err);
  }
});

// ---- menu items ----

// GET /api/v1/manager/menu-items?categoryId=... -> { menuItems } including sold-out ones
router.get("/menu-items", async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.categoryId !== undefined) {
      const category = await findOwnCategory(req, req.query.categoryId);
      if (!category) {
        return res.status(404).json({ error: CATEGORY_NOT_FOUND });
      }
      filter.categoryId = category._id;
    }

    const menuItems = await MenuItem.find({ ...filter, ...scoped(req) }).sort({ sortOrder: 1, name: 1 });
    res.json({ menuItems });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/manager/menu-items {name, description?, categoryId, priceEgp, sortOrder?} -> 201 { menuItem }
router.post("/menu-items", async (req, res, next) => {
  try {
    const body = req.body || {};
    const fields = pickMenuItemFields(body);
    if (fields.name === undefined) {
      throw new InputError("name is required");
    }
    if (fields.pricePiastres === undefined) {
      throw new InputError("priceEgp is required");
    }
    if (body.categoryId === undefined) {
      throw new InputError("categoryId is required");
    }

    const category = await findOwnCategory(req, body.categoryId);
    if (!category) {
      return res.status(404).json({ error: CATEGORY_NOT_FOUND });
    }

    const menuItem = await MenuItem.create({ ...fields, categoryId: category._id, ...scoped(req) });
    res.status(201).json({ menuItem });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/manager/menu-items/:id {name?, description?, categoryId?, priceEgp?, sortOrder?, active?} -> { menuItem }
router.patch("/menu-items/:id", async (req, res, next) => {
  try {
    const body = req.body || {};
    const fields = pickMenuItemFields(body);
    if (body.categoryId === undefined && Object.keys(fields).length === 0) {
      throw new InputError("Send at least one of: name, description, categoryId, priceEgp, sortOrder, active");
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: ITEM_NOT_FOUND });
    }

    if (body.categoryId !== undefined) {
      const category = await findOwnCategory(req, body.categoryId);
      if (!category) {
        return res.status(404).json({ error: CATEGORY_NOT_FOUND });
      }
      fields.categoryId = category._id;
    }

    const menuItem = await MenuItem.findOneAndUpdate(
      { _id: req.params.id, ...scoped(req) },
      { $set: fields },
      { new: true, runValidators: true }
    );
    if (!menuItem) {
      return res.status(404).json({ error: ITEM_NOT_FOUND });
    }
    res.json({ menuItem });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/v1/manager/menu-items/:id/availability {isAvailable} -> { menuItem }
router.patch("/menu-items/:id/availability", async (req, res, next) => {
  try {
    const isAvailable = cleanBoolean((req.body || {}).isAvailable, "isAvailable");
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: ITEM_NOT_FOUND });
    }

    const menuItem = await MenuItem.findOneAndUpdate(
      { _id: req.params.id, ...scoped(req) },
      { $set: { isAvailable } },
      { new: true }
    );
    if (!menuItem) {
      return res.status(404).json({ error: ITEM_NOT_FOUND });
    }
    res.json({ menuItem });
  } catch (err) {
    next(err);
  }
});

// ---- dish photos (Cloudinary) ----

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
// Memory only: the file is checked, then sent on to Cloudinary. Nothing is written to disk.
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0 }
}).single("photo");

function readPhoto(req, res, next) {
  photoUpload(req, res, (err) => {
    if (!err) return next();
    if (err.code === "LIMIT_FILE_SIZE") err = new InputError("Photo must be 2 MB or smaller");
    else if (err instanceof multer.MulterError) err = new InputError("Send one image in the field \"photo\"");
    next(err);
  });
}

const NOT_SET_UP = "Photo uploads are not set up on this server";

// Deleting the old file is best effort: the item already points at the new one.
async function removeFromCloud(publicId) {
  if (!publicId) return;
  try {
    await cloudinary.destroy(publicId);
  } catch (err) {
    console.error("Cloudinary delete failed:", err.message);
  }
}

// POST /api/v1/manager/menu-items/:id/photo  multipart field "photo" (jpg, png or webp, max 2 MB)
// -> { menuItem }. Replaces the old photo if there is one.
router.post("/menu-items/:id/photo", async (req, res, next) => {
  // The item first, so a stranger's id is a 404 before anything is read or uploaded.
  try {
    if (!cloudinary.isConfigured()) return res.status(500).json({ error: NOT_SET_UP });
    if (!mongoose.isValidObjectId(req.params.id) || !(await MenuItem.exists({ _id: req.params.id, ...scoped(req) }))) {
      return res.status(404).json({ error: ITEM_NOT_FOUND });
    }
  } catch (err) {
    return next(err);
  }
  next();
}, readPhoto, async (req, res, next) => {
  try {
    if (!req.file) throw new InputError("Send an image in the field \"photo\"");
    if (!detectImageType(req.file.buffer)) {
      throw new InputError("Photo must be a JPG, PNG or WebP image");
    }

    const uploaded = await cloudinary.upload(req.file.buffer, String(req.user.restaurantId));
    const before = await MenuItem.findOneAndUpdate(
      { _id: req.params.id, ...scoped(req) },
      { $set: { imageUrl: uploaded.url, imagePublicId: uploaded.publicId } },
      { new: false }
    );
    if (!before) {
      await removeFromCloud(uploaded.publicId); // item vanished meanwhile: don't leave an orphan
      return res.status(404).json({ error: ITEM_NOT_FOUND });
    }
    if (before.imagePublicId !== uploaded.publicId) await removeFromCloud(before.imagePublicId);

    const menuItem = await MenuItem.findOne({ _id: req.params.id, ...scoped(req) });
    res.json({ menuItem });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/v1/manager/menu-items/:id/photo -> { menuItem } without a photo
router.delete("/menu-items/:id/photo", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: ITEM_NOT_FOUND });
    }
    const before = await MenuItem.findOneAndUpdate(
      { _id: req.params.id, ...scoped(req) },
      { $set: { imageUrl: "", imagePublicId: "" } },
      { new: false }
    );
    if (!before) return res.status(404).json({ error: ITEM_NOT_FOUND });
    await removeFromCloud(before.imagePublicId);

    const menuItem = await MenuItem.findOne({ _id: req.params.id, ...scoped(req) });
    res.json({ menuItem });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
