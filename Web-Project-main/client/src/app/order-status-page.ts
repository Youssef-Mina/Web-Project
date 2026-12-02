import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { EgpPipe } from './egp.pipe';
import { OrderStatus, STATUS_LABELS, TrackedOrder, fetchOrder, tableOfOrder } from './order-api';
import { OrderService } from './order.service';
import { REDIRECT } from './redirect';
import { tableLabel } from './table-label';

export const POLL_MS = 4000;
/** How long an order is seen waiting for payment before "Pay now" is offered. */
export const PAY_NOW_AFTER_MS = 8000;

const STEPS: OrderStatus[] = ['paid', 'preparing', 'ready', 'served'];
// Nothing more will happen to these, so polling stops.
const FINAL: OrderStatus[] = ['served', 'refunded'];

@Component({
  selector: 'app-order-status-page',
  imports: [EgpPipe, RouterLink],
  templateUrl: './order-status-page.html',
  styleUrl: './order-status-page.css',
  host: {
    '(window:pagehide)': 'stop()',
    // Back button after checkout: the page can come back exactly as it was left.
    '(window:pageshow)': 'resume($event)',
  },
})
export class OrderStatusPage implements OnInit, OnDestroy {
  /** From /orders/:id?t=<trackingToken> (router input binding). */
  readonly id = input.required<string>();
  readonly t = input<string>();

  protected readonly order = signal<TrackedOrder | null>(null);
  protected readonly notFound = signal(false);
  protected readonly offline = signal(false);
  protected readonly paying = signal(false);
  protected readonly payError = signal('');
  protected readonly tableToken = signal<string | null>(null);
  /** True once the order has stayed pending_payment long enough: the guest may have left checkout. */
  protected readonly showPayNow = signal(false);
  protected readonly label = tableLabel;
  private payNowTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly steps = STEPS.map((status) => ({ status, label: STATUS_LABELS[status] }));
  /** Index of the current step; -1 while the order isn't paid. */
  protected readonly stepIndex = computed(() => {
    const order = this.order();
    return order ? STEPS.indexOf(order.status) : -1;
  });

  /** The step's state in words, so it doesn't depend on the bar's colour. */
  protected stepState(index: number): 'Done' | 'Now' | 'Not yet' {
    const current = this.stepIndex();
    if (index > current) return 'Not yet';
    // "Served" is the end: nothing is still going on.
    return index === current && index < STEPS.length - 1 ? 'Now' : 'Done';
  }

  private readonly orders = inject(OrderService);
  private readonly redirect = inject(REDIRECT);
  private readonly title = inject(Title);
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped by stop(), so a reply that arrives afterwards is ignored. */
  private run = 0;

  ngOnInit(): void {
    this.title.setTitle('Your order');
    this.tableToken.set(tableOfOrder(this.id()));
    this.start();
  }

  ngOnDestroy(): void {
    this.stop();
    clearTimeout(this.payNowTimer);
  }

  // Counts from when this page first sees pending_payment; any other status starts over.
  private watchPending(status: OrderStatus): void {
    if (status !== 'pending_payment') {
      clearTimeout(this.payNowTimer);
      this.payNowTimer = undefined;
      this.showPayNow.set(false);
      return;
    }
    this.payNowTimer ??= setTimeout(() => this.showPayNow.set(true), PAY_NOW_AFTER_MS);
  }

  protected stop(): void {
    this.run++;
    clearTimeout(this.timer);
  }

  protected resume(event: PageTransitionEvent): void {
    if (!event.persisted) return; // an ordinary first load: ngOnInit already started
    this.paying.set(false);
    this.start();
  }

  private start(): void {
    this.stop();
    this.poll(this.run);
  }

  // The next request is scheduled after the last one answers, so slow requests never pile up.
  private async poll(run: number): Promise<void> {
    const token = this.t();
    if (!token) {
      this.notFound.set(true);
      return;
    }
    const result = await fetchOrder(this.id(), token);
    if (run !== this.run) return;

    if (result.kind === 'not-found') {
      this.notFound.set(true);
      return;
    }
    this.offline.set(result.kind === 'error');
    if (result.kind === 'ok') {
      this.order.set(result.order);
      this.watchPending(result.order.status);
      if (FINAL.includes(result.order.status)) return;
    }
    this.timer = setTimeout(() => this.poll(run), POLL_MS);
  }

  protected async payAgain(): Promise<void> {
    const token = this.t();
    if (this.paying() || !token) return;
    this.paying.set(true);
    this.payError.set('');

    const result = await this.orders.payOrder(this.id(), token);
    if (result.kind === 'redirect') {
      this.redirect(result.url); // stay "paying" while the browser leaves
      return;
    }
    this.payError.set(
      result.kind === 'sold-out'
        ? `Sorry, ${result.names.join(', ')} ${result.names.length === 1 ? 'is' : 'are'} no longer available. Please make a new order from the menu.`
        : result.message,
    );
    this.paying.set(false);
    this.start(); // the order may have changed meanwhile
  }
}
