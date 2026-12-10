import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { DailySale } from './admin-api';
import { AuthService } from './auth.service';
import { cairoToday, countText } from './dashboard-math';
import { egpText } from './egp.pipe';
import { LineChart } from './line-chart';
import { STATUS_LABELS } from './order-api';
import { OrderRow, listOrders } from './orders-api';
import { UiBadge, UiButton, UiCard } from './ui';

const DAYS = 7;
const PAGE = 50; // the most the API returns at once
const MOST_PAGES = 10;
/** Orders that count as sales: paid by the guest and verified by Paymob. */
const SOLD = ['paid', 'preparing', 'ready', 'served'];
const LIVE = ['paid', 'preparing', 'ready'];

const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' });
const cairoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });
const dateLine = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'Africa/Cairo' });

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The manager's home: today's figures and the last week, built from this restaurant's own orders (GET /api/manager/orders). */
@Component({
  selector: 'app-manager-overview-page',
  imports: [LineChart, RouterLink, UiBadge, UiButton, UiCard],
  templateUrl: './manager-overview-page.html',
  styleUrl: './manager-overview-page.css',
})
export class ManagerOverviewPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly title = inject(Title);

  protected readonly today = cairoToday();
  protected readonly dateText = dateLine.format(new Date());
  protected readonly greeting = (() => {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Cairo' }).format(new Date()));
    return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  })();
  protected readonly labels = STATUS_LABELS;
  protected readonly firstName = computed(() => this.auth.user()?.name.split(' ')[0] ?? '');
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  private readonly orders = signal<OrderRow[]>([]);

  private readonly todays = computed(() => this.orders().filter((o) => cairoDay.format(new Date(o.createdAt)) === this.today));
  private readonly sold = computed(() => this.todays().filter((o) => SOLD.includes(o.status)));
  protected readonly live = computed(() => this.todays().filter((o) => LIVE.includes(o.status)));
  protected readonly recent = computed(() => this.orders().slice(0, 6));

  protected readonly tiles = computed(() => {
    const sold = this.sold();
    const sales = sold.reduce((sum, o) => sum + o.totalPiastres, 0);
    return [
      { label: "Today's revenue", value: egpText(sales), note: `${countText(sold.length)} paid`, accent: true },
      { label: 'Orders today', value: countText(this.todays().length), note: 'All statuses', accent: false },
      { label: 'Average order', value: sold.length ? egpText(Math.round(sales / sold.length)) : '–', note: 'Paid orders only', accent: false },
      { label: 'Live orders', value: countText(this.live().length), note: 'Paid, not yet served', accent: false },
    ];
  });

  protected readonly days = computed<DailySale[]>(() => {
    const out: DailySale[] = [];
    for (let i = DAYS - 1; i >= 0; i--) {
      const day = addDays(this.today, -i);
      const rows = this.orders().filter((o) => SOLD.includes(o.status) && cairoDay.format(new Date(o.createdAt)) === day);
      out.push({ day, salesPiastres: rows.reduce((s, o) => s + o.totalPiastres, 0), paidOrders: rows.length });
    }
    return out;
  });

  ngOnInit(): void {
    this.title.setTitle('Overview');
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    const filters = { from: addDays(this.today, -(DAYS - 1)), to: this.today };
    const first = await listOrders(this.auth, false, filters, PAGE);
    if (!first.ok) {
      this.error.set(first.message);
      this.loading.set(false);
      return;
    }
    let items = first.data.items;
    const last = Math.min(first.data.pages, MOST_PAGES);
    const rest = await Promise.all(
      Array.from({ length: Math.max(0, last - 1) }, (_, i) => listOrders(this.auth, false, { ...filters, page: String(i + 2) }, PAGE)),
    );
    for (const r of rest) if (r.ok) items = items.concat(r.data.items);
    this.orders.set(items);
    this.loading.set(false);
  }

  protected at(iso: string): string {
    return time.format(new Date(iso));
  }

  protected itemCount(o: OrderRow): number {
    return (o.items ?? []).reduce((n, i) => n + i.qty, 0);
  }
}
