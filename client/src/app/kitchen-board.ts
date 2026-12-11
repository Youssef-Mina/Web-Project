import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { AuthService } from './auth.service';
import { Chime } from './chime';
import { FALLBACK_POLL_MS, Live, LiveFeed } from './live';
import { LiveBadge } from './live-badge';
import { UiBadge, UiButton, UiChip } from './ui';
import { StaffOrder } from './staff-order-api';
import { isTableNumber, tableLabel } from './table-label';

/** How long a new ticket stays highlighted. */
const HIGHLIGHT_MS = 20_000;
/** Minutes after payment at which a ticket that isn't ready counts as late. */
const LATE_MINUTES = 15;
const NOTICE_MS = 8000;
const TIMEOUT_MS = 10_000;

const paidTime = (order: StaffOrder) => Date.parse(order.paidAt ?? order.createdAt);

@Component({
  selector: 'app-kitchen-board',
  imports: [LiveBadge, UiBadge, UiButton, UiChip],
  templateUrl: './kitchen-board.html',
  styleUrl: './kitchen-board.css',
})
export class KitchenBoard implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly isTableNumber = isTableNumber;
  private readonly chime = inject(Chime);
  private readonly title = inject(Title);
  private readonly liveUpdates = inject(Live);

  /** null until the first reply. */
  protected readonly orders = signal<StaffOrder[] | null>(null);
  protected readonly offline = signal(false);
  protected readonly notice = signal('');
  protected readonly soundOn = signal(false);
  /** Which column shows on narrow screens (all three show side by side on wide ones). */
  protected readonly tab = signal<'paid' | 'preparing' | 'ready'>('paid');
  /** Tickets whose status change is being saved. */
  protected readonly saving = signal<ReadonlySet<string>>(new Set());
  private readonly now = signal(Date.now());
  /** The live connection; null until opened. */
  protected readonly live = signal<LiveFeed | null>(null);

  protected readonly columns = computed<{ status: 'paid' | 'preparing' | 'ready'; title: string; action: string; empty: string; orders: StaffOrder[] }[]>(() => {
    const oldestFirst = [...(this.orders() ?? [])].sort((a, b) => paidTime(a) - paidTime(b));
    const withStatus = (status: StaffOrder['status']) => oldestFirst.filter((o) => o.status === status);
    return [
      { status: 'paid', title: 'New', action: 'Start preparing', empty: 'No new tickets.', orders: withStatus('paid') },
      { status: 'preparing', title: 'Preparing', action: 'Mark ready', empty: 'Nothing being prepared.', orders: withStatus('preparing') },
      { status: 'ready', title: 'Ready', action: '', empty: 'Nothing waiting for the waiter.', orders: withStatus('ready') },
    ];
  });

  /** Ids already on the board once; null until the first load, whose tickets aren't "new". */
  private seen: Set<string> | null = null;
  private readonly freshUntil = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped on every restart, so a reply that arrives afterwards is ignored. */
  private run = 0;
  private destroyed = false;

  ngOnInit(): void {
    this.title.setTitle('Kitchen');
    // Every update and every (re)connect refetches the board; a lost connection falls back to polling.
    this.live.set(
      this.liveUpdates.staff({
        update: () => this.refresh(),
        connected: () => this.refresh(),
        disconnected: () => this.refresh(),
      }),
    );
    this.refresh();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.run++;
    clearTimeout(this.timer);
    clearTimeout(this.noticeTimer);
    this.live()?.close();
  }

  protected minutes(order: StaffOrder): number {
    return Math.max(0, Math.floor((this.now() - paidTime(order)) / 60_000));
  }

  protected isLate(order: StaffOrder): boolean {
    return order.status !== 'ready' && this.minutes(order) >= LATE_MINUTES;
  }

  protected isFresh(order: StaffOrder): boolean {
    return order.status === 'paid' && this.now() < (this.freshUntil.get(order._id) ?? 0);
  }

  private refresh(): void {
    if (this.destroyed) return;
    clearTimeout(this.timer);
    this.poll(++this.run);
  }

  // While live, the socket says when to refetch. Otherwise the next request is scheduled after
  // the last one answers (every FALLBACK_POLL_MS), so slow requests never pile up.
  private async poll(run: number): Promise<void> {
    let orders: StaffOrder[] | null = null;
    try {
      const response = await this.auth.apiFetch('/api/v1/staff/orders?status=paid,preparing,ready', {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) orders = ((await response.json()) as { orders: StaffOrder[] }).orders;
    } catch {
      // Shown as offline below.
    }
    if (run !== this.run) return;

    this.now.set(Date.now()); // minutes keep counting while offline
    this.offline.set(!orders);
    if (orders) this.show(orders);
    if (this.live()?.state() !== 'live') this.timer = setTimeout(() => this.poll(run), FALLBACK_POLL_MS);
  }

  private show(orders: StaffOrder[]): void {
    const seen = this.seen;
    if (seen) {
      const arrived = orders.filter((o) => o.status === 'paid' && !seen.has(o._id));
      for (const order of arrived) this.freshUntil.set(order._id, Date.now() + HIGHLIGHT_MS);
      if (arrived.length) this.chime.play();
    }
    this.seen = new Set([...(seen ?? []), ...orders.map((o) => o._id)]);
    this.orders.set(orders);
  }

  protected async advance(order: StaffOrder): Promise<void> {
    if (this.saving().has(order._id)) return;
    const status = order.status === 'paid' ? 'preparing' : 'ready';
    const failed = `${tableLabel(order.tableNumber)} was not updated. Check the connection and try again.`;
    this.saving.update((ids) => new Set(ids).add(order._id));
    this.say('');

    try {
      const response = await this.auth.apiFetch(`/api/v1/staff/orders/${order._id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) {
        // Move the ticket now; the refresh below confirms it.
        this.orders.update((all) => all?.map((o) => (o._id === order._id ? { ...o, status } : o)) ?? all);
      } else if (response.status === 409 || response.status === 404) {
        this.say('Another screen already changed that ticket. The board is refreshed.');
      } else {
        this.say(failed);
      }
    } catch {
      this.say(failed);
    }

    this.saving.update((ids) => new Set([...ids].filter((id) => id !== order._id)));
    this.refresh();
  }

  private say(message: string): void {
    clearTimeout(this.noticeTimer);
    this.notice.set(message);
    if (message) this.noticeTimer = setTimeout(() => this.notice.set(''), NOTICE_MS);
  }

  protected async enableSound(): Promise<void> {
    if (await this.chime.enable()) this.soundOn.set(true);
    else this.say('This browser could not turn sound on.');
  }
}
