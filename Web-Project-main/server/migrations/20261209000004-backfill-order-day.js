// M7 gave every new order `day`, its Cairo calendar day (YYYY-MM-DD), so short codes are unique per
// restaurant per day. Orders from before that have none: give them the day they were created.
// `updatedAt` is left alone (the expire-orders job reads it).
// Two old orders of one restaurant with the same short code on the same day can't both get the
// day (unique index): the first keeps it and the other stays without, as the app already allows.
// Safe to run again: only orders without a day are read, and each update checks that again.
const BATCH = 500;
const DUPLICATE_KEY = 11000;

// Same rule as orderDay() in src/models/Order.js, copied so this file never changes with the model
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});

function cairoDay(date) {
  const part = Object.fromEntries(dayFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}

module.exports = {
  cairoDay,

  async up(db) {
    const orders = db.collection("orders");
    const cursor = orders.find({ day: { $exists: false } }, { projection: { createdAt: 1 } }).sort({ createdAt: 1, _id: 1 });

    let updated = 0;
    let leftWithoutDay = 0;
    let batch = [];

    async function flush() {
      if (!batch.length) return;
      try {
        const result = await orders.bulkWrite(batch, { ordered: false });
        updated += result.modifiedCount;
      } catch (err) {
        const writeErrors = err.writeErrors ? [].concat(err.writeErrors) : null;
        if (!writeErrors || writeErrors.some((e) => e.code !== DUPLICATE_KEY)) throw err;
        updated += err.result?.modifiedCount ?? 0;
        leftWithoutDay += writeErrors.length;
      }
      batch = [];
    }

    for await (const order of cursor) {
      const created = order.createdAt instanceof Date ? order.createdAt : order._id.getTimestamp();
      batch.push({
        updateOne: {
          filter: { _id: order._id, day: { $exists: false } },
          update: { $set: { day: cairoDay(created) } }
        }
      });
      if (batch.length >= BATCH) await flush();
    }
    await flush();
    console.log(`  backfill-order-day: ${updated} order(s) got a day, ${leftWithoutDay} left without (same short code that day)`);
  },

  // Not undone: the day is the order's real Cairo day, and the app reads orders with or without one.
  async down() {}
};
