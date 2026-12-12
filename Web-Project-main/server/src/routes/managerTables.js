// Manager table routes, mounted inside routes/manager.js (which runs the login check).
// Scoped to req.user's restaurant: another restaurant's table is a 404 (CLAUDE.md rule 3).
// No hard deletes: a table is switched off with active:false, and its QR stops working.
const express = require("express");
const mongoose = require("mongoose");
const Table = require("../models/Table");
const { requireRole, scoped } = require("../middleware/auth");
const { InputError, cleanText, cleanBoolean } = require("../services/input");
const { tableUrl, qrPng } = require("../services/qr");
const { tableLabel } = require("../services/tableLabel");
const { assertWithinPlan } = require("../services/planLimits");

const router = express.Router();

router.use(requireRole("manager")); // in case this router is ever mounted on its own

const NOT_FOUND = "Table not found";

function pickTableFields(body) {
  const fields = {};
  if (body.number !== undefined) fields.number = cleanText(body.number, "number", 10);
  if (body.active !== undefined) fields.active = cleanBoolean(body.active, "active");
  return fields;
}

// The unique index { restaurantId, number } turns a second "Table 7" into error 11000
function duplicateNumber(err, res, number) {
  if (err.code === 11000 && err.keyPattern?.number) {
    res.status(409).json({ error: `${tableLabel(number)} already exists` });
    return true;
  }
  return false;
}

async function findOwnTable(req) {
  if (!mongoose.isValidObjectId(req.params.id)) return null;
  return Table.findOne({ _id: req.params.id, ...scoped(req) });
}

// GET /api/v1/manager/tables -> { tables } including inactive ones
router.get("/tables", async (req, res, next) => {
  try {
    const tables = await Table.find({ ...scoped(req) }).collation({ locale: "en", numericOrdering: true })
      .sort({ number: 1 });
    res.json({ tables });
  } catch (err) {
    next(err);
  }
});

// POST /api/v1/manager/tables {number, active?} -> 201 { table }
router.post("/tables", async (req, res, next) => {
  const fields = {};
  try {
    Object.assign(fields, pickTableFields(req.body || {}));
    if (fields.number === undefined) throw new InputError("number is required");
    if (fields.active !== false) await assertWithinPlan(scoped(req).restaurantId, "tables"); // 409 at the plan's limit

    const table = await Table.create({ ...fields, ...scoped(req) });
    res.status(201).json({ table });
  } catch (err) {
    if (duplicateNumber(err, res, fields.number)) return;
    next(err);
  }
});

// PATCH /api/v1/manager/tables/:id {number?, active?} -> { table }. The QR token stays the same.
router.patch("/tables/:id", async (req, res, next) => {
  const fields = {};
  try {
    Object.assign(fields, pickTableFields(req.body || {}));
    if (Object.keys(fields).length === 0) throw new InputError("Send at least one of: number, active");
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: NOT_FOUND });
    }

    if (fields.active === true) {
      // Switching a table back on takes a place under the plan, unless it is already on
      const current = await Table.findOne({ _id: req.params.id, ...scoped(req) }).select("active");
      if (current && !current.active) await assertWithinPlan(scoped(req).restaurantId, "tables");
    }

    const table = await Table.findOneAndUpdate(
      { _id: req.params.id, ...scoped(req) },
      { $set: fields },
      { new: true, runValidators: true }
    );
    if (!table) return res.status(404).json({ error: NOT_FOUND });
    res.json({ table });
  } catch (err) {
    if (duplicateNumber(err, res, fields.number)) return;
    next(err);
  }
});

// POST /api/v1/manager/tables/:id/rotate-token -> { table } with a new qrToken.
// The old printed QR stops working at once; print the new one.
router.post("/tables/:id/rotate-token", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: NOT_FOUND });
    }
    const table = await Table.findOneAndUpdate(
      { _id: req.params.id, ...scoped(req) },
      { $set: { qrToken: Table.newQrToken() } },
      { new: true }
    );
    if (!table) return res.status(404).json({ error: NOT_FOUND });
    res.json({ table });
  } catch (err) {
    next(err);
  }
});

// GET /api/v1/manager/tables/:id/qr.png -> PNG of PUBLIC_BASE_URL/t/<qrToken>
router.get("/tables/:id/qr.png", async (req, res, next) => {
  try {
    const table = await findOwnTable(req);
    if (!table) return res.status(404).json({ error: NOT_FOUND });

    const png = await qrPng(tableUrl(table.qrToken));
    res.set("Cache-Control", "no-store"); // a rotated token must never show an old cached image
    res.type("png").send(png);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
