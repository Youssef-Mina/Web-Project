import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AdminDashboardPage } from './admin-dashboard-page';
import { AuthService } from './auth.service';
import { changeOf, monthDays, niceScale, previousMonth, recentMonths } from './dashboard-math';

describe('dashboard helpers', () => {
  it('walks months across years', () => {
    expect(previousMonth('2026-01')).toBe('2025-12');
    expect(recentMonths('2026-02-14', 3)).toEqual(['2026-02', '2026-01', '2025-12']);
  });

  it('asks for whole past months and stops this month at today', () => {
    expect(monthDays('2024-02', '2026-12-09')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(monthDays('2026-11', '2026-12-09')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthDays('2026-12', '2026-12-09')).toEqual({ from: '2026-12-01', to: '2026-12-09' });
  });

  it('words the change against last month', () => {
    expect(changeOf(12)).toMatchObject({ text: '+12% vs last month', direction: 'up' });
    expect(changeOf(-3.5)).toMatchObject({ text: '-3.5% vs last month', spoken: 'Down 3.5% from last month' });
    expect(changeOf(0)).toMatchObject({ text: '0% vs last month', direction: 'flat' });
    expect(changeOf(null)).toMatchObject({ text: '—', direction: 'none' });
  });

  it('rounds the value axis up to a tidy top', () => {
    expect(niceScale(870_000)).toEqual({ top: 1_000_000, ticks: [0, 250_000, 500_000, 750_000, 1_000_000] });
    expect(niceScale(0)).toEqual({ top: 1, ticks: [0] });
  });
});

@Component({ template: '' })
class Blank {}

const figures = {
  salesPiastres: 1_250_000,
  paidOrders: 50,
  averageOrderPiastres: 25_000,
  activeRestaurants: 2,
  subscriptionIncomePiastres: 300_000,
};

/** Paths that answer 500 instead. */
let failing: string[];
let empty: boolean;

beforeEach(() => {
  failing = [];
  empty = false;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'login', component: Blank },
        { path: 'admin/dashboard', component: AdminDashboardPage },
      ]),
    ],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const path = url.split('?')[0];
    if (failing.includes(path)) return json({ error: 'Something went wrong' }, 500);
    const zero = (n: number) => (empty ? 0 : n);
    if (path === '/api/v1/admin/payments/summary') return json({ needsRefund: 3 });
    if (path.endsWith('/summary')) {
      return json({
        month: { month: '2026-12', ...figures },
        previousMonth: { month: '2026-11', ...figures },
        changePercent: {
          salesPiastres: 12,
          paidOrders: -4.5,
          averageOrderPiastres: 0,
          activeRestaurants: null,
          subscriptionIncomePiastres: 0,
        },
      });
    }
    if (path.endsWith('/daily-sales')) {
      return json({
        days: [
          { day: '2026-12-01', salesPiastres: zero(500_000), paidOrders: zero(20) },
          { day: '2026-12-02', salesPiastres: zero(750_000), paidOrders: zero(30) },
        ],
      });
    }
    if (path.endsWith('/sales-by-restaurant')) {
      const row = { restaurantId: 'r1', name: 'Nile Café', slug: 'nile-cafe', paidOrders: 50 };
      return json({
        restaurants: empty ? [] : [{ ...row, salesPiastres: 1_250_000, averageOrderPiastres: 25_000 }],
      });
    }
    if (path.endsWith('/analytics/ratings')) {
      return json({ restaurants: empty ? [] : [{ restaurantId: 'r1', name: 'Nile Café', average: 4.5, count: 12 }] });
    }
    if (path.endsWith('/orders-by-status')) {
      return json({
        statuses: [
          { status: 'served', orders: zero(45) },
          { status: 'payment_failed', orders: zero(5) },
        ],
      });
    }
    return json({ user: { _id: 'a', name: 'Admin', email: 'a@x.test', role: 'platform_admin', active: true }, restaurant: null });
  });
});
afterEach(() => vi.restoreAllMocks());

let harness: RouterTestingHarness;
const root = () => harness.routeNativeElement!;
const text = () => (root().textContent ?? '').replace(/\s+/g, ' ');

async function settle() {
  await new Promise((resolve) => setTimeout(resolve));
  harness.detectChanges();
  await harness.fixture.whenStable();
}
async function open() {
  await TestBed.inject(AuthService).ready();
  harness = await RouterTestingHarness.create('/admin/dashboard');
  await settle();
}

describe('admin dashboard', () => {
  it('shows the tiles in EGP with the change against last month', async () => {
    await open();
    expect(text()).toContain('QR sales');
    expect(text()).toContain('EGP 12,500.00');
    expect(text()).toContain('+12% vs last month');
    expect(text()).toContain('-4.5% vs last month');
    expect(text()).toContain('Restaurants with sales');
    expect(text()).toContain('—');
    expect(text()).toContain('No data for last month to compare with');
  });

  it('links the Needs refund tile to the refunds page', async () => {
    await open();
    const tile = root().querySelector<HTMLAnchorElement>('a.refund-tile')!;
    expect(tile.textContent).toContain('Needs refund');
    expect(tile.textContent).toContain('3');
    expect(tile.getAttribute('href')).toBe('/admin/refunds');
  });

  it('gives every chart a summary and a table', async () => {
    await open();
    expect(text()).toContain('Best day: Wed 2 Dec, EGP 7,500.00.');
    expect(text()).toContain('Nile Café');
    expect(text()).toContain('50 orders placed');
    expect(text()).toContain('Payment failed');
    expect(root().querySelectorAll('details table').length).toBe(3);
  });

  it('says so when the month has no sales or orders', async () => {
    empty = true;
    await open();
    expect(text()).toContain('No paid orders in');
    expect(text()).toContain('No restaurant had a sale in');
    expect(text()).toContain('No orders were placed in');
  });

  it('shows an error with a retry for the part that failed only', async () => {
    failing = ['/api/v1/admin/analytics/daily-sales'];
    await open();
    expect(root().querySelectorAll('[role="alert"]').length).toBe(1);
    expect(text()).toContain('Could not load this page');
    expect(text()).toContain('Nile Café');

    failing = [];
    root().querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    await settle();
    expect(root().querySelector('[role="alert"]')).toBeNull();
    expect(text()).toContain('Best day');
  });

  it('shows the average rating per restaurant', async () => {
    await open();
    expect(text()).toContain('Guest ratings');
    const row = [...root().querySelectorAll('#dash-ratings ~ table tbody tr')].map((tr) =>
      [...tr.children].map((c) => c.textContent?.trim()),
    );
    expect(row).toEqual([['Nile Café', '4.5', '12']]);
    const stars = root().querySelector('#dash-ratings ~ table tbody ui-stars');
    expect(stars?.getAttribute('aria-label')).toBe('4.5 out of 5 stars');
  });

  it('loads the picked month', async () => {
    await open();
    const select = root().querySelector<HTMLSelectElement>('#dash-month')!;
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change'));
    await settle();
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    expect(urls).toContain(`/api/v1/admin/analytics/summary?month=${select.options[1].value}`);
  });
});
