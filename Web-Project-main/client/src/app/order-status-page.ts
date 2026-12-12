import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { EgpPipe } from './egp.pipe';
import { Live, LiveFeed } from './live';
import { LiveBadge } from './live-badge';
import { MAX_COMMENT, OrderStatus, STATUS_LABELS, TrackedOrder, fetchOrder, sendRating, tableOfOrder } from './order-api';
import { OrderService } from './order.service';
import { REDIRECT } from './redirect';
import { tableLabel } from './table-label';

/** Polling interval while the live connection is down. Shorter than the boards' 30 s:
 *  a guest watching for the payment confirmation shouldn't wait long. */
export const GUEST_FALLBACK_POLL_MS = 10_000;
/** How long an order is seen waiting for payment before "Pay now" is offered. */
export const PAY_NOW_AFTER_MS = 8000;

const STEPS: OrderStatus[] = ['paid', 'preparing', 'ready', 'served'];
// Nothing more will happen to these, so polling and the live connection stop.
const FINAL: OrderStatus[] = ['served', 'refunded', 'expired'];

@Component({
  selector: 'app-order-status-page',
  imports: [EgpPipe, RouterLink, LiveBadge],
  templateUrl: './order-status-page.html',
  styleUrls: ['./guest-screen.css', './order-status-page.css'],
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

  // Rating (served orders): the stars picked, the optional comment, and what the guest has sent.
  protected readonly starNumbers = [1, 2, 3, 4, 5];
  protected readonly maxComment = MAX_COMMENT;
  protected readonly picked = signal(0);
  protected readonly comment = signal('');
  protected readonly sendingRating = signal(false);
  protected readonly ratingError = signal('');
  private readonly sentStars = signal(0);
  /** The stars given to this order (now, or earlier: the server tells), 0 if not rated yet. */
  protected readonly rated = computed(() => this.sentStars() || this.order()?.rating?.stars || 0);

  protected async sendRating(): Promise<void> {
    const token = this.t();
    const stars = this.picked();
    if (this.sendingRating() || !token || !stars) return;
    this.sendingRating.set(true);
    this.ratingError.set('');
    const result = await sendRating(this.id(), token, stars, this.comment());
    if (result.kind === 'ok') this.sentStars.set(stars);
    else if (result.kind === 'already') this.start(); // rated on another phone: the order now says so
    else this.ratingError.set(result.message);
    this.sendingRating.set(false);
  }
  /** The live connection while the order can still change; null otherwise. */
  protected readonly live = signal<LiveFeed | null>(null);
  private payNowTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly steps = STEPS.map((status) => ({ status, label: STATUS_LABELS[status] }));
  /** Index of the current step; -1 while the order isn't paid. */
  protected readonly stepIndex = computed(() => {
    const order = this.order();
    return order ? STEPS.indexOf(order.status) : -1;
  });

  /** The step's state in words, so it doesn't depend on the bar's colour. */
  protected statusWord(status: OrderStatus): string {
    return STATUS_LABELS[status];
  }

  protected stepState(index: number): 'Done' | 'Now' | 'Not yet' {
    const current = this.stepIndex();
    if (index > current) return 'Not yet';
    // "Served" is the end: nothing is still going on.
    return index === current && index < STEPS.length - 1 ? 'Now' : 'Done';
  }

  private readonly orders = inject(OrderService);
  private readonly redirect = inject(REDIRECT);
  private readonly title = inject(Title);
  private readonly liveUpdates = inject(Live);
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
    this.closeLive();
  }

  protected resume(event: PageTransitionEvent): void {
    if (!event.persisted) return; // an ordinary first load: ngOnInit already started
    this.paying.set(false);
    this.start();
  }

  private start(): void {
    this.stop();
    this.openLive();
    this.poll(this.run);
  }

  /** Fetch now, dropping any request or timer still pending. */
  private refetch(): void {
    this.run++;
    clearTimeout(this.timer);
    this.poll(this.run);
  }

  // Every update and every (re)connect refetches the order; a lost connection falls back to polling.
  private openLive(): void {
    const token = this.t();
    if (!token) return;
    this.live.set(
      this.liveUpdates.guest(this.id(), token, {
        update: () => this.refetch(),
        connected: () => this.refetch(),
        disconnected: () => this.refetch(),
      }),
    );
  }

  private closeLive(): void {
    this.live()?.close();
    this.live.set(null);
  }

  // While live, the socket says when to refetch. Otherwise the next request is scheduled after
  // the last one answers (every GUEST_FALLBACK_POLL_MS), so slow requests never pile up.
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
      this.closeLive();
      return;
    }
    this.offline.set(result.kind === 'error');
    if (result.kind === 'ok') {
      this.order.set(result.order);
      this.watchPending(result.order.status);
      if (FINAL.includes(result.order.status)) {
        this.closeLive();
        return;
      }
    }
    if (this.live()?.state() !== 'live') this.timer = setTimeout(() => this.poll(run), GUEST_FALLBACK_POLL_MS);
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
