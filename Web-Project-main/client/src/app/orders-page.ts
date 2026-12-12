import { Component, DestroyRef, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { AdminApi, AdminRestaurant } from './admin-api';
import { AuthService } from './auth.service';
import { EgpPipe } from './egp.pipe';
import { OrderStatus, STATUS_LABELS } from './order-api';
import { UiBadge, UiButton, UiCard, UiChip } from './ui';
import { downloadCsv, exportParams } from './csv-download';
import { OrderFilters, OrderPage, OrderRow, OrderSort, SORT_LABELS, listOrders } from './orders-api';

const SEARCH_DELAY_MS = 350;
const KEYS = ['restaurantId', 'status', 'from', 'to', 'minTotal', 'maxTotal', 'q', 'sort', 'page'] as const;

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Africa/Cairo',
});

/** One page for /admin/orders (every restaurant) and /r/orders (the manager's own). Filters and page live in the URL. */
@Component({
  selector: 'app-orders-page',
  imports: [EgpPipe, UiBadge, UiButton, UiCard, UiChip],
  templateUrl: './orders-page.html',
  styleUrl: './orders-page.css',
})
export class OrdersPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly adminApi = inject(AdminApi);
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly admin = this.route.snapshot.data['admin'] === true;
  protected readonly statusOptions = Object.entries(STATUS_LABELS) as [OrderStatus, string][];
  protected readonly sortOptions = Object.entries(SORT_LABELS) as [OrderSort, string][];
  protected readonly labels = STATUS_LABELS;

  /** The URL's filters: the single source of truth. */
  protected readonly filters = signal<OrderFilters>({});
  protected readonly selectedStatuses = computed(() => (this.filters().status ?? '').split(',').filter(Boolean));
  protected readonly hasFilters = computed(() => KEYS.some((k) => k !== 'page' && !!this.filters()[k]));

  /** The search box shows what is typed, before the URL catches up. */
  protected readonly search = signal('');
  protected readonly result = signal<OrderPage | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly restaurants = signal<AdminRestaurant[]>([]);
  /** The order whose details panel is open. */
  protected readonly selected = signal<OrderRow | null>(null);
  protected readonly showMore = signal(false);

  protected readonly page = computed(() => this.result()?.page ?? 1);
  protected readonly pages = computed(() => Math.max(1, this.result()?.pages ?? 1));

  protected readonly exporting = signal(false);
  protected readonly exportMessage = signal('');

  /** The file has the same filters as the list on screen. */
  protected async exportCsv(): Promise<void> {
    this.exporting.set(true);
    this.exportMessage.set('');
    const base = this.admin ? '/api/v1/admin/orders' : '/api/v1/manager/orders';
    const result = await downloadCsv(this.auth, `${base}/export.csv${exportParams(this.filters())}`, 'orders.csv');
    this.exportMessage.set(result.ok ? result.note : result.message);
    this.exporting.set(false);
  }

  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private requestId = 0;

  ngOnInit(): void {
    this.title.setTitle('Orders');
    this.destroyRef.onDestroy(() => clearTimeout(this.searchTimer));
    if (this.admin) {
      this.adminApi.restaurants().then((reply) => {
        if (reply.ok) this.restaurants.set(reply.data);
      });
    }
    // Refresh, back and forward all arrive here: the URL decides what is shown.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const filters: OrderFilters = {};
      for (const key of KEYS) {
        const value = params.get(key);
        if (value) filters[key] = value;
      }
      this.filters.set(filters);
      this.search.set(filters.q ?? '');
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const id = ++this.requestId;
    this.loading.set(true);
    this.loadError.set('');
    const reply = await listOrders(this.auth, this.admin, this.filters());
    if (id !== this.requestId) return; // a newer request replaced this one
    this.loading.set(false);
    if (reply.ok) this.result.set(reply.data);
    else {
      this.result.set(null);
      this.loadError.set(reply.message);
    }
  }

  protected restaurantName(row: OrderRow): string {
    if (!this.admin) return this.auth.restaurantName() ?? 'This restaurant';
    return this.restaurants().find((r) => r._id === row.restaurantId)?.name ?? 'Unknown restaurant';
  }

  protected when(iso: string): string {
    return dateFormat.format(new Date(iso));
  }

  protected setFilter(key: (typeof KEYS)[number], value: string, replaceUrl = false): void {
    this.go({ ...this.filters(), [key]: value.trim(), page: '' }, replaceUrl);
  }

  protected onInput(key: (typeof KEYS)[number], event: Event): void {
    this.setFilter(key, (event.target as HTMLInputElement).value);
  }

  protected onSearch(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.setFilter('q', value, true), SEARCH_DELAY_MS);
  }

  protected toggleStatus(status: string, event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    const next = this.selectedStatuses().filter((s) => s !== status);
    if (on) next.push(status);
    this.setFilter('status', next.join(','));
  }

  protected toggleChip(status: string): void {
    const next = this.selectedStatuses().filter((s) => s !== status);
    if (next.length === this.selectedStatuses().length) next.push(status);
    this.setFilter('status', next.join(','));
  }

  protected open(row: OrderRow): void {
    this.selected.set(row);
  }

  @HostListener('document:keydown.escape')
  protected closeDetails(): void {
    this.selected.set(null);
  }

  protected goToPage(page: number): void {
    this.go({ ...this.filters(), page: page > 1 ? String(page) : '' });
  }

  protected clear(): void {
    clearTimeout(this.searchTimer);
    this.go({});
  }

  private go(filters: OrderFilters, replaceUrl = false): void {
    const queryParams: Record<string, string> = {};
    for (const [key, value] of Object.entries(filters)) if (value) queryParams[key] = value;
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl });
  }
}
