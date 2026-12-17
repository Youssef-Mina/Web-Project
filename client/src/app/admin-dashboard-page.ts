import { Component, OnInit, WritableSignal, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import {
  AdminApi,
  AdminRestaurant,
  AnalyticsSummary,
  DailySale,
  RestaurantRating,
  RestaurantSales,
  StatusCount,
  SummaryField,
  SUBSCRIPTION_LABELS,
  periodEndLabel,
} from './admin-api';
import { downloadCsv, exportParams } from './csv-download';
import { AuthService } from './auth.service';
import { Bar, BarList } from './bar-list';
import {
  cairoToday,
  changeOf,
  countText,
  longDayLabel,
  monthDays,
  monthLabel,
  recentMonths,
} from './dashboard-math';
import { EgpPipe, egpText } from './egp.pipe';
import { LineChart } from './line-chart';
import { Reply } from './manager-api';
import { STATUS_LABELS } from './order-api';
import { UiBadge, UiButton, UiStars } from './ui';

/** One part of the page: each loads, fails and retries on its own. */
type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: T };

const MONTHS_TO_PICK = 24;
/** More restaurants than this are added up into one "Other" bar (the table lists them all). */
const MOST_BARS = 8;

const TILES: { field: SummaryField; label: string; money: boolean; note?: string }[] = [
  { field: 'salesPiastres', label: 'QR sales', money: true },
  { field: 'paidOrders', label: 'Paid orders', money: false },
  { field: 'averageOrderPiastres', label: 'Average order', money: true },
  // Restaurants with at least one sale, not restaurants whose status is active.
  { field: 'activeRestaurants', label: 'Restaurants with sales', money: false },
  {
    field: 'subscriptionIncomePiastres',
    label: 'Subscription income',
    money: true,
    note: 'Monthly prices of the subscriptions active today',
  },
];

const orders = (n: number) => `${countText(n)} ${n === 1 ? 'order' : 'orders'}`;

@Component({
  selector: 'app-admin-dashboard-page',
  imports: [BarList, EgpPipe, LineChart, RouterLink, UiBadge, UiButton, UiStars],
  templateUrl: './admin-dashboard-page.html',
  styleUrls: ['./manager-forms.css', './manager-list.css', './admin-common.css', './admin-dashboard-page.css'],
})
export class AdminDashboardPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly title = inject(Title);
  private readonly auth = inject(AuthService);
  protected readonly exporting = signal(false);
  protected readonly exportMessage = signal('');

  /** Every order placed in the month on screen, all restaurants. */
  protected async exportCsv(): Promise<void> {
    this.exporting.set(true);
    this.exportMessage.set('');
    const range = monthDays(this.month(), this.today);
    const url = `/api/v1/admin/orders/export.csv${exportParams(range)}`;
    const result = await downloadCsv(this.auth, url, 'orders.csv');
    this.exportMessage.set(result.ok ? result.note : result.message);
    this.exporting.set(false);
  }

  private readonly today = cairoToday();
  protected readonly months = recentMonths(this.today, MONTHS_TO_PICK);
  protected readonly monthLabel = monthLabel;
  protected readonly orders = orders;
  protected readonly month = signal(this.months[0]);
  protected readonly monthName = computed(() => monthLabel(this.month()));

  /** Payments waiting for a refund (not tied to the month picker); null until loaded. */
  protected readonly needsRefund = this.api.needsRefund;

  protected readonly summary = signal<Load<AnalyticsSummary>>({ state: 'loading' });
  protected readonly daily = signal<Load<DailySale[]>>({ state: 'loading' });
  protected readonly restaurants = signal<Load<RestaurantSales[]>>({ state: 'loading' });
  protected readonly statuses = signal<Load<StatusCount[]>>({ state: 'loading' });
  protected readonly ratings = signal<Load<RestaurantRating[]>>({ state: 'loading' });
  /** Every restaurant, for "Needs attention"; not tied to the month picker. */
  protected readonly allRestaurants = signal<Load<AdminRestaurant[]>>({ state: 'loading' });

  /** Restaurants that are suspended or behind on their subscription. */
  protected readonly attention = computed(() => {
    const r = this.allRestaurants();
    if (r.state !== 'ready' || !Array.isArray(r.data)) return [];
    const items: { id: string; name: string; note: string; tone: 'warn' | 'bad'; action: string }[] = [];
    for (const rest of r.data) {
      const sub = rest.subscription;
      if (rest.status === 'suspended') {
        items.push({ id: rest._id, name: rest.name, note: 'Suspended by the platform', tone: 'bad', action: 'Open' });
      } else if (sub?.status === 'suspended') {
        items.push({ id: rest._id, name: rest.name, note: 'Subscription suspended, not taking orders', tone: 'bad', action: 'Open' });
      } else if (sub?.status === 'past_due') {
        items.push({
          id: rest._id,
          name: rest.name,
          note: `${SUBSCRIPTION_LABELS.past_due}: period ended ${periodEndLabel(sub.currentPeriodEnd)}`,
          tone: 'warn',
          action: 'Open',
        });
      }
    }
    return items;
  });

  protected readonly tiles = computed(() => {
    const s = this.summary();
    if (s.state !== 'ready') return [];
    return TILES.map((tile) => {
      const value = s.data.month[tile.field];
      return {
        ...tile,
        value: tile.money ? egpText(value) : countText(value),
        change: changeOf(s.data.changePercent[tile.field]),
        // Last month's figure, so this month reads against it.
        previous: tile.money
          ? egpText(s.data.previousMonth[tile.field])
          : countText(s.data.previousMonth[tile.field]),
      };
    });
  });

  protected readonly dailySummary = computed(() => {
    const d = this.daily();
    if (d.state !== 'ready') return null;
    const total = d.data.reduce((sum, day) => sum + day.salesPiastres, 0);
    if (!total) return null;
    const best = d.data.reduce((a, b) => (b.salesPiastres > a.salesPiastres ? b : a));
    const days = d.data.length;
    return (
      `${egpText(total)} over ${days} ${days === 1 ? 'day' : 'days'}. ` +
      `Best day: ${longDayLabel(best.day)}, ${egpText(best.salesPiastres)}.`
    );
  });

  protected readonly restaurantBars = computed<Bar[]>(() => {
    const r = this.restaurants();
    if (r.state !== 'ready') return [];
    const bars = r.data.map((row) => ({
      key: row.restaurantId,
      label: row.name,
      value: row.salesPiastres,
      valueText: egpText(row.salesPiastres),
    }));
    if (bars.length <= MOST_BARS) return bars;
    const rest = bars.slice(MOST_BARS - 1);
    const other = rest.reduce((sum, b) => sum + b.value, 0);
    return [
      ...bars.slice(0, MOST_BARS - 1),
      { key: 'other', label: `Other ${rest.length} restaurants`, value: other, valueText: egpText(other) },
    ];
  });

  protected readonly totalOrders = computed(() => {
    const s = this.statuses();
    return s.state === 'ready' ? s.data.reduce((sum, row) => sum + row.orders, 0) : 0;
  });

  protected readonly statusBars = computed<Bar[]>(() => {
    const s = this.statuses();
    const total = this.totalOrders();
    if (s.state !== 'ready' || !total) return [];
    return s.data.map((row) => ({
      key: row.status,
      label: STATUS_LABELS[row.status],
      value: row.orders,
      valueText: `${countText(row.orders)} (${Math.round((row.orders / total) * 100)}%)`,
    }));
  });

  ngOnInit(): void {
    this.title.setTitle('Dashboard');
    this.api.needsRefundCount();
    this.loadAttention();
    this.loadAll();
  }

  protected pick(event: Event): void {
    this.month.set((event.target as HTMLSelectElement).value);
    this.loadAll();
  }

  protected loadAll(): void {
    this.loadSummary();
    this.loadDaily();
    this.loadRestaurants();
    this.loadStatuses();
    this.loadRatings();
  }

  protected async loadAttention(): Promise<void> {
    this.allRestaurants.set({ state: 'loading' });
    const reply = await this.api.restaurants();
    this.allRestaurants.set(reply.ok ? { state: 'ready', data: reply.data } : { state: 'error', message: reply.message });
  }

  protected loadSummary(): void {
    this.load(this.summary, (month) => this.api.analyticsSummary(month));
  }

  protected loadDaily(): void {
    this.load(this.daily, (month) => this.api.dailySales(monthDays(month, this.today)));
  }

  protected loadRestaurants(): void {
    this.load(this.restaurants, (month) => this.api.salesByRestaurant(monthDays(month, this.today)));
  }

  protected loadRatings(): void {
    this.load(this.ratings, (month) => this.api.ratingsByRestaurant(monthDays(month, this.today)));
  }

  protected loadStatuses(): void {
    this.load(this.statuses, (month) => this.api.ordersByStatus(monthDays(month, this.today)));
  }

  private async load<T>(target: WritableSignal<Load<T>>, request: (month: string) => Promise<Reply<T>>) {
    const month = this.month();
    target.set({ state: 'loading' });
    const reply = await request(month);
    if (month !== this.month()) return; // another month was picked meanwhile; its own reply will come
    target.set(reply.ok ? { state: 'ready', data: reply.data } : { state: 'error', message: reply.message });
  }
}
