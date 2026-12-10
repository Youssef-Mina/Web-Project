import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
  input,
  signal,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { DishIcon } from './dish-icon';
import { UiBadge } from './ui';
import { CartLine, CartService, MAX_QTY } from './cart.service';
import { EgpPipe } from './egp.pipe';
import { MENU_LOADER } from './menu-page';
import { forgetOrder } from './order-api';
import { OrderService, PlacedOrder } from './order.service';
import { REDIRECT } from './redirect';
import { tableLabel } from './table-label';

@Component({
  selector: 'app-cart-page',
  imports: [EgpPipe, RouterLink, DishIcon, UiBadge],
  templateUrl: './cart-page.html',
  styleUrl: './cart-page.css',
  // Coming back from checkout with the browser's Back button can restore this page as it was left.
  host: { '(window:pageshow)': 'paying.set(false)' },
})
export class CartPage implements OnInit {
  readonly qrToken = input.required<string>();

  protected readonly cart = inject(CartService);
  protected readonly maxQty = MAX_QTY;
  protected readonly label = tableLabel;
  protected readonly sending = signal(false);
  protected readonly error = signal('');
  protected readonly soldOut = signal<string[]>([]);
  protected readonly placed = signal<PlacedOrder | null>(null);

  protected readonly paying = signal(false);

  /** What the placed order was made from, in case it can't be paid and must be redone. */
  private sent: { lines: CartLine[]; note: string } = { lines: [], note: '' };
  private readonly orders = inject(OrderService);
  private readonly redirect = inject(REDIRECT);
  private readonly loadMenu = inject(MENU_LOADER);
  private readonly title = inject(Title);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);

  ngOnInit(): void {
    this.cart.open(this.qrToken());
    this.title.setTitle('Your cart');
    this.loadVenue();
  }

  /** After a refresh the menu page hasn't run, so ask which restaurant and table this is. */
  private async loadVenue(): Promise<void> {
    if (this.cart.restaurantName()) return;
    try {
      const { restaurant, table } = await this.loadMenu(this.qrToken());
      this.cart.setRestaurantInfo(restaurant.name, table.number);
    } catch {
      // Only the header needs this: the cart works without it.
    }
  }

  /** Zero removes the line. Its buttons go with it, so keyboard focus moves to a neighbour. */
  protected setQuantity(itemId: string, quantity: number): void {
    const index = this.cart.lines().findIndex((line) => line.itemId === itemId);
    this.cart.setQuantity(itemId, quantity);
    if (quantity > 0) return;
    afterNextRender(
      () => {
        const page = this.host.nativeElement;
        const lines = page.querySelectorAll('.line');
        const next = lines[Math.min(index, lines.length - 1)];
        const target = next ? next.querySelector('button') : page.querySelector('.empty-state a');
        (target as HTMLElement | null)?.focus();
      },
      { injector: this.injector },
    );
  }

  protected async placeOrder(): Promise<void> {
    // The button is only disabled after a re-render, so a fast double tap is stopped here.
    if (this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    this.soldOut.set([]);

    this.sent = { lines: this.cart.lines(), note: this.cart.orderNote() };
    const result = await this.orders.placeOrder(this.qrToken());
    if (result.kind === 'placed') {
      // Created: go straight to Paymob. If that fails, the failed screen retries on this same order.
      this.placed.set(result.order);
      this.sending.set(false);
      await this.pay(result.order);
      return;
    } else if (result.kind === 'sold-out') this.soldOut.set(result.names);
    else this.error.set(result.message);
    this.sending.set(false);
  }

  protected async pay(order: PlacedOrder): Promise<void> {
    if (this.paying()) return;
    this.paying.set(true);
    this.error.set('');

    const result = await this.orders.payOrder(order.orderId, order.trackingToken);
    if (result.kind === 'redirect') {
      this.redirect(result.url); // stay "paying" while the browser leaves
      return;
    }
    if (result.kind === 'sold-out') {
      // Same as at "Place order": drop the sold-out dishes and let the guest send the rest.
      forgetOrder(this.qrToken());
      this.cart.restore(
        this.sent.lines.filter((line) => !result.ids.includes(line.itemId)),
        this.sent.note,
      );
      this.placed.set(null);
      this.soldOut.set(result.names);
    } else {
      this.error.set(result.message);
    }
    this.paying.set(false);
  }

  protected onNoteInput(event: Event): void {
    this.cart.setOrderNote((event.target as HTMLTextAreaElement).value);
  }
}
