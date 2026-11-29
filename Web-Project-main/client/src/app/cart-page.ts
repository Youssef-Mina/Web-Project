import { Component, OnInit, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { CartService, MAX_QTY } from './cart.service';
import { EgpPipe } from './egp.pipe';
import { OrderService, PlacedOrder } from './order.service';

@Component({
  selector: 'app-cart-page',
  imports: [EgpPipe, RouterLink],
  templateUrl: './cart-page.html',
  styleUrl: './cart-page.css',
})
export class CartPage implements OnInit {
  readonly qrToken = input.required<string>();

  protected readonly cart = inject(CartService);
  protected readonly maxQty = MAX_QTY;
  protected readonly sending = signal(false);
  protected readonly error = signal('');
  protected readonly soldOut = signal<string[]>([]);
  protected readonly placed = signal<PlacedOrder | null>(null);

  private readonly orders = inject(OrderService);
  private readonly title = inject(Title);

  ngOnInit(): void {
    this.cart.open(this.qrToken());
    this.title.setTitle('Your cart');
  }

  protected async placeOrder(): Promise<void> {
    // The button is only disabled after a re-render, so a fast double tap is stopped here.
    if (this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    this.soldOut.set([]);

    const result = await this.orders.placeOrder(this.qrToken());
    if (result.kind === 'placed') this.placed.set(result.order);
    else if (result.kind === 'sold-out') this.soldOut.set(result.names);
    else this.error.set(result.message);
    this.sending.set(false);
  }

  protected onNoteInput(event: Event): void {
    this.cart.setOrderNote((event.target as HTMLTextAreaElement).value);
  }
}
