import { InjectionToken } from '@angular/core';

// Leaving for Paymob's checkout page. Injectable so tests don't really navigate.
export const REDIRECT = new InjectionToken<(url: string) => void>('REDIRECT', {
  providedIn: 'root',
  factory: () => (url: string) => window.location.assign(url),
});
