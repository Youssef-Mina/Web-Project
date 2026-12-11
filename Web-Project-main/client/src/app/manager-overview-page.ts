import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { DailySale } from './admin-api';
import { AuthService } from './auth.service';
import { cairoToday, changeOf, countText } from './dashboard-math';
import { egpText } from './egp.pipe';
import { HourBars } from './hour-bars';
import { LineChart } from './line-chart';
import { ManagerAnalytics, ManagerApi } from './manager-api';
import { STATUS_LABELS } from './order-api';
import { OrderRow, listOrders } from './orders-api';
import { UiBadge, UiButton, UiCard } from './ui';

const RECENT = 6;

const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
const dateLine = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'Africa/Cairo' });
const cairoHour = () =>
  Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Cairo' }).format(new Date()));

/**
 * The manager's home. Every figure comes from GET /api/v1/manager/analytics (one aggregation on the server);
 * only the "recent orders" list is a plain orders request (GET /api/v1/manager/orders, newest 6).
 */
@Component({
  selector: 'app-manager-overview-page',
  imports: [HourBars, LineChart, RouterLink, UiBadge, UiButton, UiCard],
  templateUrl: './manager-overview-page.html',
  styleUrl: './manager-overview-page.css',
})
export class ManagerOverviewPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ManagerApi);
  private readonly title = inject(Title);

  protected readonly today = cairoToday();
  protected readonly dateText = dateLine.format(new Date());
  protected readonly nowHour = cairoHour();
  protected readonly greeting = this.nowHour < 12 ? 'Good morning' : this.nowHour < 18 ? 'Good afternoon' : 'Good evening';
  protected readonly labels = STATUS_LABELS;
  protected readonly firstName = computed(() => this.auth.user()?.name.split(' ')[0] ?? '');
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly stats = signal<ManagerAnalytics | null>(null);
  protected readonly recent = signal<OrderRow[]>([]);

  protected readonly tiles = computed(() => {
    const a = this.stats();
    return [
      { label: "Today's revenue", value: a ? egpText(a.todayRevenuePiastres) : '', note: `${countText(a?.paidOrdersToday ?? 0)} paid`, accent: true },
      { label: 'Orders today', value: countText(a?.ordersToday ?? 0), note: 'All statuses', accent: false },
      { label: 'Average order', value: a?.paidOrdersToday ? egpText(a.averageOrderPiastres) : '–', note: 'Paid orders only', accent: false },
      { label: 'Live orders', value: countText(a?.liveOrders ?? 0), note: 'Paid, not yet served', accent: false },
    ];
  });

  protected readonly days = computed<DailySale[]>(() =>
    (this.stats()?.last7Days ?? []).map((d) => ({ day: d.day, salesPiastres: d.revenuePiastres, paidOrders: d.paidOrders })),
  );

  /** "+12.5% vs the 7 days before", or a dash when there is nothing to compare with. */
  protected readonly change = computed(() => {
    const c = changeOf(this.stats()?.changePercent ?? null);
    return { ...c, text: c.text.replace('last month', 'the 7 days before'), spoken: c.spoken.replace('last month', 'the 7 days before') };
  });

  ngOnInit(): void {
    this.title.setTitle('Overview');
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    const [analytics, orders] = await Promise.all([
      this.api.analytics(),
      listOrders(this.auth, false, {}, RECENT),
    ]);
    if (!analytics.ok) {
      this.error.set(analytics.message);
    } else {
      this.stats.set(analytics.data);
      // The recent list is a nice-to-have: if only it fails, the figures still show.
      this.recent.set(orders.ok ? orders.data.items : []);
    }
    this.loading.set(false);
  }

  /** "4.5 average · 6 ratings today", or a note when nobody has rated yet today. */
  protected readonly ratingText = computed(() => {
    const r = this.stats()?.ratings;
    if (!r || r.averageToday === null) return 'No ratings today';
    return `${r.averageToday} average · ${r.countToday} ${r.countToday === 1 ? 'rating' : 'ratings'} today`;
  });

  protected starsText(stars: number): string {
    return '★'.repeat(stars) + '☆'.repeat(5 - stars);
  }

  protected at(iso: string): string {
    return time.format(new Date(iso));
  }

  protected itemCount(o: OrderRow): number {
    return (o.items ?? []).reduce((n, i) => n + i.qty, 0);
  }
}
