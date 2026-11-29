import { Injectable, inject } from '@angular/core';
import { AuthService } from './auth.service';

// Shapes and requests of the menu routes in server/src/routes/manager.js.
export interface ManagerCategory {
  _id: string;
  name: string;
  sortOrder: number;
  /** false = hidden from guests, with all its dishes. */
  active: boolean;
}

export interface ManagerDish {
  _id: string;
  categoryId: string;
  name: string;
  description: string;
  pricePiastres: number;
  /** false = sold out: guests see it but can't order it. */
  isAvailable: boolean;
  /** false = off the menu: guests don't see it at all. */
  active: boolean;
  sortOrder: number;
}

/** The server takes the price in EGP and turns it into piastres itself. */
export interface DishFields {
  name: string;
  description: string;
  categoryId: string;
  priceEgp: number;
}

export type Reply<T> = { ok: true; data: T } | { ok: false; message: string };

export const LOAD_ERROR = 'Could not load the menu. Check your connection and try again.';
export const SAVE_ERROR = 'Could not save. Check your connection and try again.';
const TIMEOUT_MS = 15_000;
const API = '/api/manager';

@Injectable({ providedIn: 'root' })
export class ManagerApi {
  private readonly auth = inject(AuthService);

  categories() {
    return this.get<ManagerCategory[]>('/categories', 'categories');
  }

  dishes() {
    return this.get<ManagerDish[]>('/menu-items', 'menuItems');
  }

  addCategory(name: string, sortOrder: number) {
    return this.save<ManagerCategory>('POST', '/categories', { name, sortOrder }, 'category');
  }

  updateCategory(id: string, fields: Partial<Omit<ManagerCategory, '_id'>>) {
    return this.save<ManagerCategory>('PATCH', `/categories/${id}`, fields, 'category');
  }

  addDish(fields: DishFields) {
    return this.save<ManagerDish>('POST', '/menu-items', fields, 'menuItem');
  }

  updateDish(id: string, fields: Partial<DishFields> & { active?: boolean }) {
    return this.save<ManagerDish>('PATCH', `/menu-items/${id}`, fields, 'menuItem');
  }

  setAvailable(id: string, isAvailable: boolean) {
    const path = `/menu-items/${id}/availability`;
    return this.save<ManagerDish>('PATCH', path, { isAvailable }, 'menuItem');
  }

  private get<T>(path: string, key: string) {
    return this.request<T>(path, {}, key, LOAD_ERROR);
  }

  private save<T>(method: string, path: string, body: unknown, key: string) {
    const init = {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
    return this.request<T>(path, init, key, SAVE_ERROR);
  }

  /** Never throws. A 401 also sends the manager to the login page (AuthService.apiFetch). */
  private async request<T>(
    path: string,
    init: RequestInit,
    key: string,
    fallback: string,
  ): Promise<Reply<T>> {
    try {
      const response = await this.auth.apiFetch(API + path, {
        ...init,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json()) as Record<string, unknown>;
      if (response.ok) return { ok: true, data: body[key] as T };

      const message = response.status < 500 ? body['error'] : null;
      return { ok: false, message: typeof message === 'string' && message ? message : fallback };
    } catch {
      return { ok: false, message: fallback };
    }
  }
}
