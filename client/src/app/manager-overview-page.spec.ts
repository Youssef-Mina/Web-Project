import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from './auth.service';
import { ManagerAnalytics } from './manager-api';
import { ManagerOverviewPage } from './manager-overview-page';

@Component({ template: '' })
class Blank {}

const analytics: ManagerAnalytics = {
  day: '2026-12-12',
  todayRevenuePiastres: 150_000,
  paidOrdersToday: 3,
  ordersToday: 4,
  averageOrderPiastres: 50_000,
  liveOrders: 1,
  ordersPerHour: Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 })),
  last7Days: [],
  last7DaysRevenuePiastres: 0,
  previous7DaysRevenuePiastres: 0,
  changePercent: null,
  ratings: {
    averageToday: 4,
    countToday: 2,
    latest: [
      { stars: 3, comment: '', createdAt: '2026-12-12T10:30:00.000Z' },
      { stars: 5, comment: '<b>Lovely</b>', createdAt: '2026-12-12T09:00:00.000Z' },
    ],
  },
};

beforeEach(() => {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'login', component: Blank },
        { path: 'manager/overview', component: ManagerOverviewPage },
      ]),
    ],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = String(input).split('?')[0];
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (path === '/api/v1/manager/analytics') return json(analytics);
    if (path === '/api/v1/manager/orders') return json({ items: [], page: 1, limit: 6, total: 0, pages: 0 });
    return json({
      user: { _id: 'm', name: 'Mona Adel', email: 'm@x.test', role: 'manager', active: true, restaurantId: 'r1' },
      restaurant: { _id: 'r1', name: 'Nile Café' },
    });
  });
});
afterEach(() => vi.restoreAllMocks());

describe('manager overview guest ratings', () => {
  it('lists star-only ratings with "No comment" and labels the stars', async () => {
    await TestBed.inject(AuthService).ready();
    const harness = await RouterTestingHarness.create('/manager/overview');
    await new Promise((resolve) => setTimeout(resolve));
    harness.detectChanges();
    await harness.fixture.whenStable();
    const card = harness.routeNativeElement!.querySelector('.ratings')!;

    expect(card.textContent).toContain('4 average · 2 ratings today');
    const rows = [...card.querySelectorAll('li')];
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('.no-comment')?.textContent?.trim()).toBe('No comment');
    expect(rows[0].querySelector('ui-stars')?.getAttribute('aria-label')).toBe('3 out of 5 stars');
    // comments are printed as text, never as HTML
    expect(rows[1].querySelector('strong')?.textContent).toBe('<b>Lovely</b>');
    expect(rows[1].querySelector('b')).toBeNull();
    expect(rows[1].querySelector('.no-comment')).toBeNull();
    expect(rows[1].querySelector('ui-stars')?.getAttribute('aria-label')).toBe('5 out of 5 stars');
  });
});
