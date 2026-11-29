import { tableLabel } from './table-label';

describe('tableLabel', () => {
  it('puts "Table" in front of a number, in either kind of digits', () => {
    expect(tableLabel('7')).toBe('Table 7');
    expect(tableLabel('012')).toBe('Table 012');
    expect(tableLabel('٧')).toBe('Table ٧');
  });

  it('shows any other name as it is', () => {
    for (const name of ['Terrace 10', '12A', 'Bar', '7 ', '']) expect(tableLabel(name)).toBe(name);
  });
});
