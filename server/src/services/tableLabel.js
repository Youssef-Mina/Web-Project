// The one rule for showing a table (the Angular app's copy is client/src/app/table-label.ts):
// "7" is shown as "Table 7"; a name such as "Terrace 10" is shown as it is.
const isTableNumber = (number) => /^\p{Nd}+$/u.test(number);

const tableLabel = (number) => (isTableNumber(number) ? `Table ${number}` : number);

module.exports = { tableLabel };
