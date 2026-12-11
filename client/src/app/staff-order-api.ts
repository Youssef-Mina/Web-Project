// Order shape of GET /api/v1/staff/orders (server/src/routes/staff.js), as far as the boards use it.
import { OrderStatus } from './order-api';

export interface StaffOrder {
  _id: string;
  tableNumber: string;
  shortCode: string;
  status: OrderStatus;
  items: { name: string; qty: number }[];
  note: string;
  paidAt?: string;
  createdAt: string;
  statusHistory?: { status: OrderStatus; at: string }[];
}
