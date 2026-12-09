// `active` (false = taken off the menu, no hard deletes) was added to dishes and categories later.
// Documents saved before that have no value. The guest menu treats a missing value differently
// in places (menu items: "not false" = shown; categories on the menu page: only `active: true`),
// so give them the schema default, true, and every query sees the same thing.
// Safe to run again: only documents without the field are changed; false stays false.
const COLLECTIONS = ["menuitems", "categories"];

module.exports = {
  async up(db) {
    for (const name of COLLECTIONS) {
      const result = await db.collection(name).updateMany({ active: { $exists: false } }, { $set: { active: true } });
      console.log(`  menu-item-active-default: ${name}: ${result.modifiedCount} set to active`);
    }
  },

  // Not undone: a missing `active` and `active: true` both mean "on the menu" to the schema
  // default, and the migration didn't record which documents it filled in.
  async down() {}
};
