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
  /** Cloudinary photo, '' when there is none. */
  imageUrl?: string;
}

/** The server takes the price in EGP and turns it into piastres itself. */
export interface DishFields {
  name: string;
  description: string;
  categoryId: string;
  priceEgp: number;
}

// As served by routes/managerTables.js and routes/managerStaff.js.
export interface ManagerTable {
  _id: string;
  number: string;
  /** false = its QR code doesn't work. */
  active: boolean;
  /** Changes with the QR code, so it also tells an old QR image from a new one. */
  updatedAt: string;
}

export type StaffRole = 'kitchen' | 'waiter';

export interface StaffMember {
  _id: string;
  name: string;
  email: string;
  role: StaffRole | 'manager';
  active: boolean;
}

export interface NewStaff {
  name: string;
  email: string;
  password: string;
  role: StaffRole;
}

/** GET /api/v1/manager/analytics (server/src/services/managerAnalytics.js). Money is piastres, days are Cairo days. */
export interface ManagerAnalytics {
  day: string;
  todayRevenuePiastres: number;
  paidOrdersToday: number;
  ordersToday: number;
  averageOrderPiastres: number;
  liveOrders: number;
  /** Always 24 entries, hour 0-23 Cairo time. */
  ordersPerHour: { hour: number; orders: number }[];
  /** Seven days, oldest first, today last. */
  last7Days: { day: string; revenuePiastres: number; paidOrders: number }[];
  last7DaysRevenuePiastres: number;
  previous7DaysRevenuePiastres: number;
  /** One decimal; null when the 7 days before had no sales to compare with. */
  changePercent: number | null;
  /** Today's guest ratings; latest = today's 5 newest, comment "" when the guest left stars only
   *  (plain text: print it, never as HTML). */
  ratings: {
    averageToday: number | null;
    countToday: number;
    latest: { stars: number; comment: string; createdAt: string }[];
  };
}

export type Reply<T> = { ok: true; data: T } | { ok: false; message: string };

export const LOAD_ERROR = 'Could not load this page. Check your connection and try again.';
export const SAVE_ERROR = 'Could not save. Check your connection and try again.';
const TIMEOUT_MS = 15_000;
const API = '/api/v1/manager';

export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/**
 * Never throws. A 401 also sends the user to the login page (AuthService.apiFetch).
 * The reply is body[key], or the whole body when key is null.
 */
export async function apiRequest<T>(
  auth: AuthService,
  url: string,
  init: RequestInit,
  key: string | null,
  fallback: string,
): Promise<Reply<T>> {
  try {
    const response = await auth.apiFetch(url, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await response.json()) as Record<string, unknown>;
    if (response.ok) return { ok: true, data: (key === null ? body : body[key]) as T };

    const message = response.status < 500 ? body['error'] : null;
    return { ok: false, message: typeof message === 'string' && message ? message : fallback };
  } catch {
    return { ok: false, message: fallback };
  }
}

@Injectable({ providedIn: 'root' })
export class ManagerApi {
  private readonly auth = inject(AuthService);

  analytics() {
    return this.get<ManagerAnalytics>('/analytics', null);
  }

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

  /** Uploads or replaces the dish photo (multipart, field "photo"). */
  uploadPhoto(id: string, file: File) {
    const body = new FormData();
    body.append('photo', file);
    return apiRequest<ManagerDish>(
      this.auth, `${API}/menu-items/${id}/photo`, { method: 'POST', body }, 'menuItem', SAVE_ERROR,
    );
  }

  removePhoto(id: string) {
    return this.save<ManagerDish>('DELETE', `/menu-items/${id}/photo`, undefined, 'menuItem');
  }

  setAvailable(id: string, isAvailable: boolean) {
    const path = `/menu-items/${id}/availability`;
    return this.save<ManagerDish>('PATCH', path, { isAvailable }, 'menuItem');
  }

  tables() {
    return this.get<ManagerTable[]>('/tables', 'tables');
  }

  addTable(number: string) {
    return this.save<ManagerTable>('POST', '/tables', { number }, 'table');
  }

  updateTable(id: string, fields: { number?: string; active?: boolean }) {
    return this.save<ManagerTable>('PATCH', `/tables/${id}`, fields, 'table');
  }

  /** The table's printed QR codes stop working at once. */
  newQrCode(id: string) {
    return this.save<ManagerTable>('POST', `/tables/${id}/rotate-token`, {}, 'table');
  }

  /** The image needs the manager's cookie, which the browser sends with it. */
  qrImageUrl(table: ManagerTable): string {
    return `${API}/tables/${table._id}/qr.png?v=${encodeURIComponent(table.updatedAt)}`;
  }

  staff() {
    return this.get<StaffMember[]>('/staff', 'users');
  }

  addStaff(fields: NewStaff) {
    return this.save<StaffMember>('POST', '/staff', fields, 'user');
  }

  updateStaff(id: string, fields: { role?: StaffRole; password?: string; active?: boolean }) {
    return this.save<StaffMember>('PATCH', `/staff/${id}`, fields, 'user');
  }

  private get<T>(path: string, key: string | null) {
    return apiRequest<T>(this.auth, API + path, {}, key, LOAD_ERROR);
  }

  private save<T>(method: string, path: string, body: unknown, key: string) {
    const init = body === undefined ? { method } : jsonBody(method, body);
    return apiRequest<T>(this.auth, API + path, init, key, SAVE_ERROR);
  }
}
