import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

export type Role = 'platform_admin' | 'manager' | 'kitchen' | 'waiter';

export interface StaffUser {
  _id: string;
  name: string;
  email: string;
  role: Role;
}

// Reply of POST /api/v1/auth/login and GET /api/v1/auth/me (server/src/routes/auth.js)
interface Session {
  user: StaffUser;
  restaurant: { name: string } | null;
}

export type LoginResult = { ok: true; user: StaffUser } | { ok: false; message: string };

export const HOME: Record<Role, string> = {
  kitchen: '/r/kitchen',
  waiter: '/r/waiter',
  manager: '/r/overview',
  platform_admin: '/admin/dashboard',
};

export type PasswordResult = { ok: true } | { ok: false; message: string };

export const PASSWORD_ERROR = 'Could not change your password. Check your connection and try again.';
export const LOGIN_ERROR = 'We could not sign you in. Check your connection and try again.';
const TIMEOUT_MS = 15_000;

// The session lives in an httpOnly cookie, so this service never sees the token.
// It only remembers who the server says is logged in.
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly session = signal<Session | null>(null);
  private restoring: Promise<unknown> | null = null;

  readonly user = computed(() => this.session()?.user ?? null);
  readonly restaurantName = computed(() => this.session()?.restaurant?.name ?? null);

  /** Resolves once the saved session has been checked. Asks the server only once. */
  ready(): Promise<unknown> {
    return (this.restoring ??= this.me());
  }

  /** Who is logged in? A 401 here just means "nobody": guests are not redirected. */
  async me(): Promise<StaffUser | null> {
    try {
      const response = await fetch('/api/v1/auth/me', { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.ok) this.session.set((await response.json()) as Session);
      else if (response.status === 401) this.session.set(null);
      else this.restoring = null; // server trouble: ask again next time
    } catch {
      this.restoring = null; // offline: ask again next time
    }
    return this.user();
  }

  /** Never throws. */
  async login(email: string, password: string): Promise<LoginResult> {
    await this.ready(); // a slow session check must not overwrite the new login

    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = await response.json();

      if (response.ok) {
        const session = body as Session;
        this.session.set(session);
        this.restoring = Promise.resolve();
        return { ok: true, user: session.user };
      }

      const message = response.status < 500 ? (body as { error?: unknown }).error : null;
      return { ok: false, message: typeof message === 'string' && message ? message : LOGIN_ERROR };
    } catch {
      return { ok: false, message: LOGIN_ERROR };
    }
  }

  /** False if the server could not be told: the cookie is then still valid. */
  async logout(): Promise<boolean> {
    try {
      const response = await fetch('/api/v1/auth/logout', {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) return false;
    } catch {
      return false;
    }
    this.session.set(null);
    return true;
  }

  /**
   * Never throws. The server logs out every other session and sends this one a fresh cookie.
   * A wrong current password is a 400 (with a message), so it does not end the session.
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<PasswordResult> {
    try {
      const response = await this.apiFetch('/api/v1/auth/me/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = await response.json().catch(() => null);
      if (response.ok) {
        this.session.set(body as Session);
        return { ok: true };
      }
      const message = response.status < 500 ? (body as { error?: unknown } | null)?.error : null;
      return { ok: false, message: typeof message === 'string' && message ? message : PASSWORD_ERROR };
    } catch {
      return { ok: false, message: PASSWORD_ERROR };
    }
  }

  /** fetch for every logged-in API call: a 401 ends the session and shows the login page. */
  async apiFetch(url: string, init?: RequestInit): Promise<Response> {
    const response = await fetch(url, init);
    if (response.status === 401) {
      this.session.set(null);
      await this.router.navigateByUrl('/login');
    }
    return response;
  }
}
