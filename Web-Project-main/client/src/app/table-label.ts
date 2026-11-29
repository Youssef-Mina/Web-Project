import { ManagerTable } from './manager-api';

/** "7" is shown as "Table 7"; a name such as "Terrace 10" is shown as it is. */
export const tableLabel = ({ number }: Pick<ManagerTable, 'number'>) =>
  /^\p{Nd}+$/u.test(number) ? `Table ${number}` : number;
