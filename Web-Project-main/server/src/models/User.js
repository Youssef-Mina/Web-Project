// Staff accounts: platform_admin, manager, kitchen, waiter. Guests never have one.
// Set a password with `user.password = "..."`; the pre-save hook stores only the bcrypt hash.
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const ROLES = ["platform_admin", "manager", "kitchen", "waiter"];
const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 72; // bcrypt only uses the first 72 bytes

const userSchema = new mongoose.Schema(
  {
    // null only for platform_admin (checked in pre("validate") below)
    restaurantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Restaurant",
      default: null
    },
    name: {
      type: String,
      required: [true, "name is required"],
      trim: true,
      minlength: 2,
      maxlength: 80
    },
    email: {
      type: String,
      required: [true, "email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 120,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "email is not valid"]
    },
    // Never selected unless asked for with .select("+passwordHash")
    passwordHash: {
      type: String,
      select: false
    },
    role: {
      type: String,
      required: [true, "role is required"],
      enum: { values: ROLES, message: "role must be one of: " + ROLES.join(", ") }
    },
    active: {
      type: Boolean,
      default: true
    },
    // Copied into the JWT. A password reset or deactivation bumps it (pre("save") below),
    // so every cookie issued before that stops working on its next request.
    tokenVersion: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      }
    }
  }
);

// Plain password lives only in memory until save
userSchema.virtual("password").set(function (plain) {
  this._plainPassword = plain;
});

userSchema.pre("validate", function (next) {
  if (this.role === "platform_admin" && this.restaurantId) {
    this.invalidate("restaurantId", "platform_admin must not belong to a restaurant");
  }
  if (this.role && this.role !== "platform_admin" && !this.restaurantId) {
    this.invalidate("restaurantId", "restaurantId is required for restaurant staff");
  }

  const plain = this._plainPassword;
  if (plain !== undefined) {
    if (typeof plain !== "string" || plain.length < MIN_PASSWORD || plain.length > MAX_PASSWORD) {
      this.invalidate("password", `password must be ${MIN_PASSWORD}-${MAX_PASSWORD} characters`);
    }
  } else if (this.isNew && !this.passwordHash) {
    this.invalidate("password", "password is required");
  }
  next();
});

userSchema.pre("save", async function () {
  const passwordChanged = this._plainPassword !== undefined;
  const deactivated = this.isModified("active") && !this.active;
  if (!this.isNew && (passwordChanged || deactivated)) {
    this.tokenVersion = (this.tokenVersion || 0) + 1; // log out every existing session
  }

  if (!passwordChanged) return;
  this.passwordHash = await bcrypt.hash(this._plainPassword, BCRYPT_ROUNDS);
  this._plainPassword = undefined;
});

// Needs the document loaded with .select("+passwordHash")
userSchema.methods.checkPassword = function (plain) {
  return bcrypt.compare(plain, this.passwordHash || "");
};

const User = mongoose.model("User", userSchema);
User.ROLES = ROLES;
User.MIN_PASSWORD = MIN_PASSWORD;
User.MAX_PASSWORD = MAX_PASSWORD;

module.exports = User;
