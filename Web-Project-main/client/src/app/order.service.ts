import { Injectable, inject } from '@angular/core';
import { CartService } from './cart.service';
import { saveOrder } from './order-api';

// Reply of POST /api/v1/public/orders (server/src/routes/public.js)
export interface PlacedOrder {
  orderId: string;
  shortCode: string;
  trackingToken: string;
  totalPiastres: number;
  status: string;
}

export type OrderResult =
  | { kind: 'placed'; order: PlacedOrder }
  | { kind: 'sold-out'; names: string[] }
  | { kind: 'error'; message: string };

export type PayResult =
  | { kind: 'redirect'; url: string }
  | { kind: 'sold-out'; ids: string[]; names: string[] }
  | { kind: 'error'; message: string };

export const PAY_ERROR = 'We could not start the payment. Check your connection and try again.';
export const ORDER_ERROR = 'We could not send your order. Check your connection and try again.';
const TIMEOUT_MS = 15_000;

interface ErrorBody {
  error?: unknown;
  code?: unknown;
  items?: { id: string; name: string }[];
}

@Injectable({ providedIn: 'root' })
export class OrderService {
  private readonly cart = inject(CartService);

  /** Sends the open cart. Never throws. No prices are sent: the server prices the order. */
  async placeOrder(qrToken: string): Promise<OrderResult> {
    const clientRequestId = this.cart.clientRequestId();
    const request = {
      qrToken,
      items: this.cart.lines().map((line) => ({ menuItemId: line.itemId, qty: line.quantity })),
      note: this.cart.orderNote(),
      clientRequestId,
    };
    this.cart.markSent();

    let response: Response;
    let body: unknown;
    try {
      response = await fetch('/api/v1/public/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = await response.json();
    } catch {
      return { kind: 'error', message: ORDER_ERROR }; // offline, too slow, or the reply wasn't JSON
    }

    // 201 = new order, 200 = this same request had already arrived
    if (response.ok) {
      const order = body as PlacedOrder;
      saveOrder(qrToken, order);
      // A cart edited while the request was on its way has a new id: keep it.
      if (this.cart.clientRequestId() === clientRequestId) this.cart.clear();
      return { kind: 'placed', order };
    }

    const failure = body as ErrorBody | null;
    if (response.status === 409 && failure?.code === 'ITEMS_UNAVAILABLE' && failure.items?.length) {
      for (const item of failure.items) this.cart.remove(item.id);
      return { kind: 'sold-out', names: failure.items.map((item) => item.name) };
    }

    const message = response.status < 500 ? failure?.error : null;
    return { kind: 'error', message: typeof message === 'string' && message ? message : ORDER_ERROR };
  }

  /** Starts (or resumes) the card payment of an order. Never throws. */
  async payOrder(orderId: string, trackingToken: string): Promise<PayResult> {
    let response: Response;
    let body: unknown;
    try {
      response = await fetch(`/api/v1/public/orders/${encodeURIComponent(orderId)}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackingToken }),
        // The server waits up to 15 s for Paymob, so wait a little longer than that.
        signal: AbortSignal.timeout(TIMEOUT_MS + 5_000),
      });
      body = await response.json();
    } catch {
      return { kind: 'error', message: PAY_ERROR };
    }

    if (response.ok) {
      const url = (body as { checkoutUrl?: unknown } | null)?.checkoutUrl;
      return typeof url === 'string' && url.startsWith('https://')
        ? { kind: 'redirect', url }
        : { kind: 'error', message: PAY_ERROR };
    }

    const failure = body as ErrorBody | null;
    if (response.status === 409 && failure?.code === 'ITEMS_UNAVAILABLE' && failure.items?.length) {
      return {
        kind: 'sold-out',
        ids: failure.items.map((item) => item.id),
        names: failure.items.map((item) => item.name),
      };
    }

    // The server's pay errors (including its 500) are written for the guest.
    const message = failure?.error;
    return { kind: 'error', message: typeof message === 'string' && message ? message : PAY_ERROR };
  }
}
