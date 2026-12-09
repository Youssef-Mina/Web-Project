// Dish photos live on Cloudinary. Routes call these two functions through the module object
// (cloudinary.upload(...)), so tests can swap them for fakes and never touch the network.
const { v2: cloudinary } = require("cloudinary");

const FOLDER_ROOT = "qflip";
const KEYS = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];

function isConfigured(env = process.env) {
  return KEYS.every((name) => env[name] && env[name].trim());
}

function configure() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  });
}

// buffer -> { url, publicId } in the folder qflip/<restaurantId>/
function upload(buffer, restaurantId) {
  configure();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: `${FOLDER_ROOT}/${restaurantId}`, resource_type: "image", overwrite: false },
      (err, result) => (err ? reject(err) : resolve({ url: result.secure_url, publicId: result.public_id }))
    );
    stream.end(buffer);
  });
}

async function destroy(publicId) {
  configure();
  await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
}

module.exports = { isConfigured, upload, destroy, KEYS, FOLDER_ROOT };
