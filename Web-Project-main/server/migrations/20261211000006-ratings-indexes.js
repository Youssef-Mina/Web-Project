// Indexes of the new ratings collection (src/models/Rating.js):
//   orderId unique        one rating per order, enforced by the database
//   restaurantId + createdAt  the manager overview (today, latest comments) and the admin averages
// Mongoose also builds them when the app starts; this makes sure a database the newest code hasn't
// run on yet has them. Same default names as Mongoose. Safe to run again.
const INDEXES = [
  [{ orderId: 1 }, { unique: true, name: "orderId_1" }],
  [{ restaurantId: 1, createdAt: -1 }, { name: "restaurantId_1_createdAt_-1" }]
];

const INDEX_NOT_FOUND = 27;
const NAMESPACE_NOT_FOUND = 26;

module.exports = {
  INDEXES,

  async up(db) {
    for (const [keys, options] of INDEXES) await db.collection("ratings").createIndex(keys, options);
  },

  // Dropping the indexes loses no ratings. (Without the unique one a guest could rate twice, but
  // down is only for rolling the release back.)
  async down(db) {
    for (const [, { name }] of INDEXES) {
      try {
        await db.collection("ratings").dropIndex(name);
      } catch (err) {
        if (![INDEX_NOT_FOUND, NAMESPACE_NOT_FOUND].includes(err.code)) throw err;
      }
    }
  }
};
