import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, HOME, Role } from './auth.service';

// These only decide which page to show. The server enforces roles on every request.

/** Logged-in staff only. */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready();
  return auth.user() ? true : router.parseUrl('/login');
};

/** Only these roles; anyone else is sent to their own page. */
export function roleGuard(...roles: Role[]): CanActivateFn {
  return async () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    await auth.ready();
    const user = auth.user();
    if (!user) return router.parseUrl('/login');
    return roles.includes(user.role) ? true : router.parseUrl(HOME[user.role]);
  };
}
