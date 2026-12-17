// Every index the models declare (src/models), added milestone by milestone: tenant lookups,
// unique tokens/codes, Paymob matching, background jobs, order lists and admin analytics.
// Mongoose also builds them when the app starts, but a database the newest code hasn't run on
// yet can miss some (qr_ordering_demo missed 8 when this was written). The names are the
// default ones Mongoose gives, so these are the same indexes, not copies.
// Safe to run again: creating an index that already exists with the same keys and options does nothing.
// This file is a snapshot: a new index goes in a NEW migration, not here.
const INDEXES = {
  categories: [
    [{ restaurantId: 1, sortOrder: 1 }]
  ],
  menuitems: [
    [{ restaurantId: 1, categoryId: 1 }]
  ],
  tables: [
    [{ qrToken: 1 }, { unique: true }],
    [{ restaurantId: 1, number: 1 }, { unique: true }]
  ],
  restaurants: [
    [{ slug: 1 }, { unique: true }]
  ],
  users: [
    [{ email: 1 }, { unique: true }]
  ],
  orders: [
    [{ trackingToken: 1 }, { unique: true }],
    [{ clientRequestId: 1 }, { unique: true }],
    [{ restaurantId: 1, status: 1, createdAt: -1 }],
    // Short codes are unique per restaurant per Cairo day; orders without a day are left out
    [{ restaurantId: 1, day: 1, shortCode: 1 }, { unique: true, partialFilterExpression: { day: { $type: "string" } } }],
    [{ "paymentAttempts.paymobOrderId": 1 }],
    [{ paymobOrderId: 1 }, { sparse: true }],
    [{ status: 1, updatedAt: 1 }], // expire-orders job
    [{ status: 1, paidAt: 1 }], // analytics: sales
    [{ createdAt: 1 }], // analytics: orders placed
    [{ restaurantId: 1, createdAt: -1, _id: -1 }], // order lists
    [{ restaurantId: 1, totalPiastres: -1, createdAt: -1, _id: -1 }],
    [{ createdAt: -1, _id: -1 }]
  ],
  payments: [
    [{ paymobTransactionId: 1 }, { unique: true, sparse: true }], // the same callback twice is stored once
    [{ restaurantId: 1, orderId: 1 }],
    [{ receivedAt: -1 }, { partialFilterExpression: { needsRefund: true } }] // refunds page
  ],
  subscriptions: [
    [{ restaurantId: 1 }, { unique: true }], // one per restaurant
    [{ status: 1, currentPeriodEnd: 1 }] // subscriptions job
  ]
};

// MongoDB's default name, the one Mongoose uses too: { restaurantId: 1, createdAt: -1 } -> restaurantId_1_createdAt_-1
const indexName = (keys) => Object.entries(keys).map(([field, dir]) => `${field}_${dir}`).join("_");

const INDEX_NOT_FOUND = 27;
const NAMESPACE_NOT_FOUND = 26;

module.exports = {
  INDEXES,

  async up(db) {
    for (const [collection, indexes] of Object.entries(INDEXES)) {
      for (const [keys, options = {}] of indexes) {
        try {
          await db.collection(collection).createIndex(keys, { name: indexName(keys), ...options });
        } catch (err) {
          // e.g. an older index with the same keys but other options: fix it by hand, don't guess
          throw new Error(`${collection}.${indexName(keys)}: ${err.message}`);
        }
      }
    }
  },

  // Drops the performance indexes only. The unique ones stay: they protect data (one subscription
  // per restaurant, one Payment per Paymob transaction, unique QR tokens...) and the app relies on them.
  async down(db) {
    for (const [collection, indexes] of Object.entries(INDEXES)) {
      for (const [keys, options = {}] of indexes) {
        if (options.unique) continue;
        try {
          await db.collection(collection).dropIndex(indexName(keys));
        } catch (err) {
          if (![INDEX_NOT_FOUND, NAMESPACE_NOT_FOUND].includes(err.code)) throw err;
        }
      }
    }
  }
};
