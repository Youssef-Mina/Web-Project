import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { AuthService } from './auth.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()), // /t/:qrToken -> MenuPage.qrToken input
    // Restore the staff session on start. Not awaited, so guests' menus never wait for it;
    // the route guards do wait.
    provideAppInitializer(() => {
      inject(AuthService).ready();
    }),
  ]
};
