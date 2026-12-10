import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from './auth.service';
import { FALLBACK_POLL_MS, Live, LiveFeed } from './live';
import { LiveBadge } from './live-badge';
import { StaffOrder } from './staff-order-api';
import { isTableNumber, tableLabel } from './table-label';

const NOTICE_MS = 8000;
const TIMEOUT_MS = 10_000;

/** When the kitchen marked it ready; the payment time if the history doesn't say. */
const readyTime = (order: StaffOrder) =>
  Date.parse(order.statusHistory?.find((h) => h.status === 'ready')?.at ?? order.paidAt ?? order.createdAt);

@Component({
  selector: 'app-waiter-board',
  imports: [RouterLink, LiveBadge],
  templateUrl: './waiter-board.html',
  styleUrl: './waiter-board.css',
})
export class WaiterBoard implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly isTableNumber = isTableNumber;
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly liveUpdates = inject(Live);

  /** null until the first reply. */
  protected readonly orders = signal<StaffOrder[] | null>(null);
  protected readonly offline = signal(false);
  protected readonly notice = signal('');
  protected readonly leaving = signal(false);
  /** Orders being saved as served. */
  protected readonly saving = signal<ReadonlySet<string>>(new Set());
  private readonly now = signal(Date.now());
  /** The live connection; null until opened. */
  protected readonly live = signal<LiveFeed | null>(null);

  /** One group per table; the table waiting longest comes first, and so do its oldest orders. */
  protected readonly tables = computed(() => {
    const oldestFirst = [...(this.orders() ?? [])].sort((a, b) => readyTime(a) - readyTime(b));
    const byTable = new Map<string, StaffOrder[]>();
    for (const order of oldestFirst) {
      byTable.set(order.tableNumber, [...(byTable.get(order.tableNumber) ?? []), order]);
    }
    return [...byTable].map(([number, orders]) => ({ number, orders }));
  });

  private timer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped on every restart, so a reply that arrives afterwards is ignored. */
  private run = 0;
  private destroyed = false;

  ngOnInit(): void {
    this.title.setTitle('Waiter');
    // Every update and every (re)connect refetches the list; a lost connection falls back to polling.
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
    return Math.max(0, Math.floor((this.now() - readyTime(order)) / 60_000));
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
      const response = await this.auth.apiFetch('/api/v1/staff/orders?status=ready', {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) orders = ((await response.json()) as { orders: StaffOrder[] }).orders;
    } catch {
      // Shown as offline below.
    }
    if (run !== this.run) return;

    this.now.set(Date.now()); // minutes keep counting while offline
    this.offline.set(!orders);
    if (orders) this.orders.set(orders);
    if (this.live()?.state() !== 'live') this.timer = setTimeout(() => this.poll(run), FALLBACK_POLL_MS);
  }

  protected async serve(order: StaffOrder): Promise<void> {
    if (this.saving().has(order._id)) return;
    const failed = `${tableLabel(order.tableNumber)} was not updated. Check the connection and try again.`;
    this.saving.update((ids) => new Set(ids).add(order._id));
    this.say('');

    try {
      const response = await this.auth.apiFetch(`/api/v1/staff/orders/${order._id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'served' }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) {
        // Remove it now; the refresh below confirms it.
        this.orders.update((all) => all?.filter((o) => o._id !== order._id) ?? all);
      } else if (response.status === 409 || response.status === 404) {
        this.say('Someone else already changed that order. The list is refreshed.');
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

  protected async logout(): Promise<void> {
    this.leaving.set(true);
    if (await this.auth.logout()) await this.router.navigateByUrl('/login');
    else this.say('Could not log out. Check the connection and try again.');
    this.leaving.set(false);
  }
}
