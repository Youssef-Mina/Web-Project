// The guest's order: shapes, status text, the tracking request and the saved link per table.

export type OrderStatus =
  | 'pending_payment'
  | 'payment_failed'
  | 'paid'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'refunded'
  /** Never paid: the server closes orders left unpaid for over 2 hours. */
  | 'expired';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment',
  payment_failed: 'Payment failed',
  paid: 'Paid',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  refunded: 'Refunded',
  expired: 'Expired',
};

// Reply of GET /api/v1/public/orders/:id?t= (server/src/routes/public.js)
export interface TrackedOrder {
  orderId: string;
  shortCode: string;
  status: OrderStatus;
  restaurant: { name: string };
  /** Set once the guest has rated a served order. */
  rating?: { stars: number } | null;
  placedAt: string;
  paidAt: string | null;
  table: { number: string };
  items: { name: string; qty: number; unitPricePiastres: number; lineTotalPiastres: number }[];
  totalPiastres: number;
}

export type TrackResult =
  | { kind: 'ok'; order: TrackedOrder }
  | { kind: 'not-found' }
  | { kind: 'error' };

const TIMEOUT_MS = 10_000;

/** Never throws. */
export async function fetchOrder(orderId: string, trackingToken: string): Promise<TrackResult> {
  try {
    const response = await fetch(
      `/api/v1/public/orders/${encodeURIComponent(orderId)}?t=${encodeURIComponent(trackingToken)}`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    if (response.status === 404) return { kind: 'not-found' };
    if (!response.ok) return { kind: 'error' };
    return { kind: 'ok', order: (await response.json()) as TrackedOrder };
  } catch {
    return { kind: 'error' };
  }
}

export type RatingResult = { kind: 'ok' } | { kind: 'already' } | { kind: 'error'; message: string };

export const MAX_COMMENT = 300;
const RATING_ERROR = "Couldn't send your rating. Please try again.";

/** POST /api/v1/public/orders/:id/rating. Never throws. */
export async function sendRating(orderId: string, trackingToken: string, stars: number, comment: string): Promise<RatingResult> {
  try {
    const response = await fetch(`/api/v1/public/orders/${encodeURIComponent(orderId)}/rating`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackingToken, stars, comment: comment.trim() }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 201) return { kind: 'ok' };
    if (response.status === 409) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      return body?.error?.includes('already') ? { kind: 'already' } : { kind: 'error', message: body?.error ?? RATING_ERROR };
    }
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
    return { kind: 'error', message: response.status < 500 && typeof body?.error === 'string' ? body.error : RATING_ERROR };
  } catch {
    return { kind: 'error', message: RATING_ERROR };
  }
}

export interface SavedOrder {
  orderId: string;
  trackingToken: string;
  shortCode: string;
}

// The latest order of each table QR code, so the guest can find it again.
const PREFIX = 'order:';

export function saveOrder(qrToken: string, { orderId, trackingToken, shortCode }: SavedOrder): void {
  try {
    localStorage.setItem(PREFIX + qrToken, JSON.stringify({ orderId, trackingToken, shortCode }));
  } catch {
    // Storage is blocked or full: the confirmation on screen still shows the order code.
  }
}

export function savedOrder(qrToken: string): SavedOrder | null {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFIX + qrToken) ?? 'null') as Partial<SavedOrder> | null;
    return typeof saved?.orderId === 'string' &&
      typeof saved.trackingToken === 'string' &&
      typeof saved.shortCode === 'string'
      ? (saved as SavedOrder)
      : null;
  } catch {
    return null;
  }
}

export function forgetOrder(qrToken: string): void {
  try {
    localStorage.removeItem(PREFIX + qrToken);
  } catch {
    // Storage is blocked: nothing was saved either.
  }
}

/** The table QR token an order was placed from on this phone, if we still know it. */
export function tableOfOrder(orderId: string): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const qrToken = key.slice(PREFIX.length);
      if (savedOrder(qrToken)?.orderId === orderId) return qrToken;
    }
  } catch {
    // Storage is blocked.
  }
  return null;
}
