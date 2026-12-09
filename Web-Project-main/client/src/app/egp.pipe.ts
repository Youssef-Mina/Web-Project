import { Pipe, PipeTransform } from '@angular/core';

// Money travels as whole piastres (EGP x 100). This file is the only place it becomes EGP text.
const formatter = new Intl.NumberFormat('en-EG', { style: 'currency', currency: 'EGP' });
const compact = new Intl.NumberFormat('en-EG', {
  style: 'currency',
  currency: 'EGP',
  notation: 'compact',
  maximumFractionDigits: 1,
});

/** 1234550 -> "EGP 12,345.50" */
export const egpText = (piastres: number) => formatter.format(piastres / 100);

/** 1250000 -> "EGP 12.5K", for chart axes where space is short. */
export const egpShort = (piastres: number) => compact.format(piastres / 100);

@Pipe({ name: 'egp' })
export class EgpPipe implements PipeTransform {
  transform(piastres: number): string {
    return egpText(piastres);
  }
}
