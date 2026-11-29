// The one rule for showing a table (the server's copy is services/tableLabel.js):
// "7" is shown as "Table 7"; a name such as "Terrace 10" is shown as it is.
export const isTableNumber = (number: string) => /^\p{Nd}+$/u.test(number);

export const tableLabel = (number: string) =>
  isTableNumber(number) ? `Table ${number}` : number;
