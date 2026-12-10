import { AuthService } from './auth.service';
import { LOAD_ERROR, Reply, apiRequest } from './manager-api';
import { OrderStatus } from './order-api';

// GET /api/v1/admin/orders and GET /api/v1/manager/orders (server/src/services/orderList.js).
export const PAGE_SIZE = 20;

export type OrderSort = 'newest' | 'oldest' | 'total';

export const SORT_LABELS: Record<OrderSort, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  total: 'Highest total',
};

/** A row of the list. The restaurant is only an id: the page looks its name up. */
export interface OrderRow {
  _id: string;
  restaurantId: string;
  tableNumber: string;
  shortCode: string;
  totalPiastres: number;
  status: OrderStatus;
  createdAt: string;
  note?: string;
  items?: { name: string; qty: number; lineTotalPiastres: number }[];
}

export interface OrderPage {
  items: OrderRow[];
  page: number;
  limit: number;
  total: number;
  pages: number;
}

/** The filters as they live in the URL: only non-empty values are sent or kept. */
export type OrderFilters = Partial<
  Record<
    'restaurantId' | 'status' | 'from' | 'to' | 'minTotal' | 'maxTotal' | 'q' | 'sort' | 'page',
    string
  >
>;

export function listOrders(auth: AuthService, admin: boolean, filters: OrderFilters, limit = PAGE_SIZE): Promise<Reply<OrderPage>> {
  const params = new URLSearchParams({ limit: String(limit) });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  const base = admin ? '/api/v1/admin/orders' : '/api/v1/manager/orders';
  return apiRequest<OrderPage>(auth, `${base}?${params}`, {}, null, LOAD_ERROR);
}
