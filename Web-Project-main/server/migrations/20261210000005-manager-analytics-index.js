// The manager overview (GET /api/v1/manager/analytics, services/managerAnalytics.js) matches one
// restaurant's sold orders by paidAt. This index serves that, next to the snapshot in
// 20261209000001-create-indexes.js. Mongoose also builds it when the app starts; this makes sure a
// database the newest code hasn't run on yet has it too. The name is the default one Mongoose gives.
// Safe to run again: creating an index that already exists with the same keys and options does nothing.
const KEYS = { restaurantId: 1, status: 1, paidAt: 1 };
const NAME = "restaurantId_1_status_1_paidAt_1";

const INDEX_NOT_FOUND = 27;
const NAMESPACE_NOT_FOUND = 26;

module.exports = {
  KEYS,
  NAME,

  async up(db) {
    await db.collection("orders").createIndex(KEYS, { name: NAME });
  },

  // A performance index only: dropping it loses no data.
  async down(db) {
    try {
      await db.collection("orders").dropIndex(NAME);
    } catch (err) {
      if (![INDEX_NOT_FOUND, NAMESPACE_NOT_FOUND].includes(err.code)) throw err;
    }
  }
};
