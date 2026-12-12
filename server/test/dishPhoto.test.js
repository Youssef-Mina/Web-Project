// npm test: dish photos. Cloudinary is mocked (services/cloudinary.js functions are replaced).
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.JWT_SECRET = "test-secret-test-secret-test-secret-123";

const app = require("../src/app");
const cloudinary = require("../src/services/cloudinary");
const { checkEnv } = require("../src/config/env");
const { detectImageType } = require("../src/services/imageType");
const Restaurant = require("../src/models/Restaurant");
const Category = require("../src/models/Category");
const MenuItem = require("../src/models/MenuItem");
const Table = require("../src/models/Table");
const User = require("../src/models/User");

const PASSWORD = "test-pass-123";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.alloc(32)]);

let mongo, nile, grill, manager, kitchen, item, grillItem;
let uploads, destroyed, counter;
const real = { isConfigured: cloudinary.isConfigured, upload: cloudinary.upload, destroy: cloudinary.destroy };

async function loginAs(email) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password: PASSWORD });
  assert.equal(res.status, 200);
  return agent;
}

async function makeUser(email, role, restaurantId) {
  const user = new User({ name: `T ${role}`, email, role, restaurantId });
  user.password = PASSWORD;
  return user.save();
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  nile = await Restaurant.create({ name: "Nile Café", slug: "nile-cafe" });
  grill = await Restaurant.create({ name: "Cairo Grill", slug: "cairo-grill" });
  const cat = await Category.create({ restaurantId: nile._id, name: "Drinks" });
  const gcat = await Category.create({ restaurantId: grill._id, name: "Grill" });
  item = await MenuItem.create({ restaurantId: nile._id, categoryId: cat._id, name: "Tea", pricePiastres: 2000 });
  grillItem = await MenuItem.create({ restaurantId: grill._id, categoryId: gcat._id, name: "Kofta", pricePiastres: 15000 });
  await makeUser("m@nile.test", "manager", nile._id);
  await makeUser("k@nile.test", "kitchen", nile._id);
  manager = await loginAs("m@nile.test");
  kitchen = await loginAs("k@nile.test");
});

beforeEach(async () => {
  uploads = [];
  destroyed = [];
  counter = 0;
  cloudinary.isConfigured = () => true;
  cloudinary.upload = async (buffer, restaurantId) => {
    uploads.push({ size: buffer.length, restaurantId });
    counter += 1;
    const publicId = `qflip/${restaurantId}/pic${counter}`;
    return { url: `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.jpg`, publicId };
  };
  cloudinary.destroy = async (publicId) => destroyed.push(publicId);
  await MenuItem.updateOne({ _id: item._id }, { $set: { imageUrl: "", imagePublicId: "" } });
});

after(async () => {
  Object.assign(cloudinary, real);
  await mongoose.disconnect();
  await mongo.stop();
});

const photoUrl = (id = item._id) => `/api/v1/manager/menu-items/${id}/photo`;
const send = (buffer, filename, type) => manager.post(photoUrl()).attach("photo", buffer, { filename, contentType: type });

test("upload png/jpg/webp: stored under qflip/<restaurantId>/, imageUrl + publicId saved", async () => {
  for (const [buf, name, type] of [[PNG, "a.png", "image/png"], [JPG, "a.jpg", "image/jpeg"], [WEBP, "a.webp", "image/webp"]]) {
    const res = await send(buf, name, type);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.match(res.body.menuItem.imageUrl, /^https:\/\/res\.cloudinary\.com\//);
    assert.ok(res.body.menuItem.imagePublicId.startsWith(`qflip/${nile._id}/`));
  }
  assert.ok(uploads.every((u) => u.restaurantId === String(nile._id)));
});

test("replacing a photo deletes the old one", async () => {
  await send(PNG, "a.png", "image/png");
  const first = (await MenuItem.findById(item._id)).imagePublicId;
  await send(JPG, "b.jpg", "image/jpeg");
  const now = await MenuItem.findById(item._id);
  assert.notEqual(now.imagePublicId, first);
  assert.deepEqual(destroyed, [first]);
});

test("DELETE removes the photo from the item and from Cloudinary", async () => {
  await send(PNG, "a.png", "image/png");
  const id = (await MenuItem.findById(item._id)).imagePublicId;
  const res = await manager.delete(photoUrl());
  assert.equal(res.status, 200);
  assert.equal(res.body.menuItem.imageUrl, "");
  assert.deepEqual(destroyed, [id]);
  assert.equal((await manager.delete(photoUrl())).status, 200); // nothing to remove: still fine
});

test("real file type is checked, not the name or Content-Type", async () => {
  const fake = await send(Buffer.from("<?php echo 1; ?> not an image at all"), "evil.png", "image/png");
  assert.equal(fake.status, 400);
  const gif = await send(Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(40)]), "a.jpg", "image/jpeg");
  assert.equal(gif.status, 400);
  assert.equal(uploads.length, 0);
  // a real PNG is accepted even when named .txt
  assert.equal((await send(PNG, "notes.txt", "text/plain")).status, 200);
});

test("over 2 MB -> 400, nothing uploaded; no file -> 400", async () => {
  const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
  const res = await send(big, "big.png", "image/png");
  assert.equal(res.status, 400);
  assert.match(res.body.error, /2 MB/);
  assert.equal(uploads.length, 0);
  const none = await manager.post(photoUrl()).send({});
  assert.equal(none.status, 400);
});

test("another restaurant's item -> 404, nothing uploaded or deleted", async () => {
  const res = await manager.post(photoUrl(grillItem._id)).attach("photo", PNG, { filename: "a.png", contentType: "image/png" });
  assert.equal(res.status, 404);
  assert.equal((await manager.delete(photoUrl(grillItem._id))).status, 404);
  assert.equal((await manager.post(photoUrl("nope")).attach("photo", PNG, "a.png")).status, 404);
  assert.equal(uploads.length, 0);
  assert.equal(destroyed.length, 0);
});

test("only managers; not logged in -> 401", async () => {
  const res = await kitchen.post(photoUrl()).attach("photo", PNG, { filename: "a.png", contentType: "image/png" });
  assert.equal(res.status, 403);
  assert.equal((await request(app).post(photoUrl()).attach("photo", PNG, "a.png")).status, 401);
});

test("Cloudinary not configured -> clear error", async () => {
  cloudinary.isConfigured = () => false;
  const res = await send(PNG, "a.png", "image/png");
  assert.equal(res.status, 500);
  assert.match(res.body.error, /not set up/);
});

test("Cloudinary failing -> 500 and the item is unchanged", async () => {
  cloudinary.upload = async () => { throw new Error("boom"); };
  const mute = console.error; console.error = () => {};
  const res = await send(PNG, "a.png", "image/png");
  console.error = mute;
  assert.equal(res.status, 500);
  assert.equal((await MenuItem.findById(item._id)).imageUrl, "");
});

test("guest menu shows imageUrl, empty string when there is no photo", async () => {
  const table = await Table.create({ restaurantId: nile._id, number: "7" });
  await send(PNG, "a.png", "image/png");
  const withPhoto = await request(app).get(`/api/v1/public/tables/${table.qrToken}`);
  const dish = withPhoto.body.menu[0].items[0];
  assert.match(dish.imageUrl, /res\.cloudinary\.com/);
  assert.equal(dish.imagePublicId, undefined);
  await manager.delete(photoUrl());
  const without = await request(app).get(`/api/v1/public/tables/${table.qrToken}`);
  assert.equal(without.body.menu[0].items[0].imageUrl, "");
});

test("env check: Cloudinary optional, but all-or-none", () => {
  const base = {
    MONGO_URI: "mongodb://x", JWT_SECRET: "x".repeat(32), PUBLIC_BASE_URL: "http://a.test", PUBLIC_API_URL: "http://a.test",
    PAYMOB_SECRET_KEY: "k", PAYMOB_PUBLIC_KEY: "k", PAYMOB_HMAC_SECRET: "k", PAYMOB_CARD_INTEGRATION_ID: "1"
  };
  assert.deepEqual(checkEnv(base), []);
  assert.equal(checkEnv({ ...base, CLOUDINARY_CLOUD_NAME: "c" }).length, 1);
  assert.deepEqual(checkEnv({ ...base, CLOUDINARY_CLOUD_NAME: "c", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s" }), []);
});

test("detectImageType", () => {
  assert.equal(detectImageType(PNG), "png");
  assert.equal(detectImageType(JPG), "jpg");
  assert.equal(detectImageType(WEBP), "webp");
  assert.equal(detectImageType(Buffer.from("hello world, plain text")), null);
  assert.equal(detectImageType(null), null);
});
