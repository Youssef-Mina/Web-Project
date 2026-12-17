import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { AuthService } from './auth.service';

/** Menu, cart and order tracking: guests never have a staff session there. */
export function isGuestPage(pathname: string): boolean {
  return /^\/(t|orders)\/./.test(pathname);
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()), // /t/:qrToken -> MenuPage.qrToken input
    // Restore the staff session on start. Not awaited, so pages never wait for it; the route
    // guards do wait. Skipped on guest pages: it would only cost every guest a request and a 401.
    provideAppInitializer(() => {
      if (!isGuestPage(location.pathname)) inject(AuthService).ready();
    }),
  ]
};
