import { Injectable, computed, signal } from '@angular/core';
import { MenuItem } from './menu-api';

export interface CartLine {
  itemId: string;
  name: string;
  /** For display only: the server prices the order from the database. */
  pricePiastres: number;
  quantity: number;
  note: string;
}

interface Cart {
  /** Made once when the cart starts, so the server can recognise a repeated submit. */
  clientRequestId: string;
  lines: CartLine[];
  /** True once sent: the next change needs a new id, or the server would return the old order. */
  sent?: boolean;
}

/** Same limit as the server (services/pricing.js). */
export const MAX_QTY = 20;

// One cart per table QR code; localStorage already keeps each phone's carts apart.
const storageKey = (qrToken: string) => `cart:${qrToken}`;

@Injectable({ providedIn: 'root' })
export class CartService {
  private qrToken = '';
  private readonly cart = signal<Cart | null>(null); // null = empty
  private readonly _restaurantName = signal('');
  private readonly _tableNumber = signal('');
  private readonly _orderNote = signal('');

  readonly lines = computed(() => this.cart()?.lines ?? []);
  readonly clientRequestId = computed(() => this.cart()?.clientRequestId ?? null);
  readonly itemCount = computed(() => this.lines().reduce((sum, line) => sum + line.quantity, 0));
  readonly subtotalPiastres = computed(() =>
    this.lines().reduce((sum, line) => sum + line.pricePiastres * line.quantity, 0),
  );
  readonly restaurantName = this._restaurantName.asReadonly();
  readonly tableNumber = this._tableNumber.asReadonly();
  readonly orderNote = this._orderNote.asReadonly();

  /** Switches to this table's saved cart. Call before anything else. */
  open(qrToken: string): void {
    if (qrToken !== this.qrToken) {
      this._orderNote.set('');
      this.setRestaurantInfo('', '');
    }
    this.qrToken = qrToken;
    this.cart.set(load(qrToken));
  }

  quantityOf(itemId: string): number {
    return this.lines().find((line) => line.itemId === itemId)?.quantity ?? 0;
  }

  /** Adds one of this dish. */
  add(item: Pick<MenuItem, 'id' | 'name' | 'pricePiastres'>): void {
    const quantity = this.quantityOf(item.id);
    if (quantity > 0) {
      this.setQuantity(item.id, quantity + 1);
      return;
    }
    const { id: itemId, name, pricePiastres } = item;
    this.save([...this.lines(), { itemId, name, pricePiastres, quantity: 1, note: '' }]);
  }

  /** Zero removes the line. */
  setQuantity(itemId: string, quantity: number): void {
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QTY) return;
    if (quantity === 0) {
      this.remove(itemId);
      return;
    }
    this.update(itemId, { quantity });
  }

  setNote(itemId: string, note: string): void {
    this.update(itemId, { note });
  }

  remove(itemId: string): void {
    this.save(this.lines().filter((line) => line.itemId !== itemId));
  }

  setRestaurantInfo(name: string, table: string): void {
    this._restaurantName.set(name);
    this._tableNumber.set(table);
  }

  setOrderNote(note: string): void {
    this._orderNote.set(note);
    if (this.cart()?.sent) this.save(this.lines());
  }

  /** Puts the dishes of an order that can't be paid back into the cart. */
  restore(lines: CartLine[], orderNote: string): void {
    this._orderNote.set(orderNote);
    this.save(lines);
  }

  markSent(): void {
    const cart = this.cart();
    if (cart) this.store({ ...cart, sent: true });
  }

  clear(): void {
    this._orderNote.set('');
    this.save([]);
  }

  private update(itemId: string, changes: Partial<CartLine>): void {
    this.save(
      this.lines().map((line) => (line.itemId === itemId ? { ...line, ...changes } : line)),
    );
  }

  private save(lines: CartLine[]): void {
    const current = this.cart();
    const clientRequestId = current && !current.sent ? current.clientRequestId : newRequestId();
    this.store(lines.length ? { clientRequestId, lines } : null);
  }

  private store(cart: Cart | null): void {
    this.cart.set(cart);
    try {
      if (cart) localStorage.setItem(storageKey(this.qrToken), JSON.stringify(cart));
      else localStorage.removeItem(storageKey(this.qrToken));
    } catch {
      // Storage is blocked or full: the cart still works until the page is closed.
    }
  }
}

function load(qrToken: string): Cart | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(qrToken)) ?? 'null');
    return isCart(saved) ? saved : null;
  } catch {
    return null;
  }
}

function isCart(value: unknown): value is Cart {
  const cart = value as Partial<Cart> | null;
  return (
    typeof cart?.clientRequestId === 'string' &&
    Array.isArray(cart.lines) &&
    cart.lines.length > 0 &&
    cart.lines.every(isLine)
  );
}

function isLine(value: unknown): value is CartLine {
  const line = value as Partial<CartLine> | null;
  return (
    typeof line?.itemId === 'string' &&
    typeof line.name === 'string' &&
    typeof line.note === 'string' &&
    Number.isInteger(line.pricePiastres) &&
    Number.isInteger(line.quantity) &&
    line.quantity! > 0
  );
}

// crypto.randomUUID only exists on HTTPS and localhost. A phone on the Wi-Fi uses plain HTTP,
// so build the same kind of (v4) UUID from crypto.getRandomValues there.
function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}
