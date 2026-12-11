import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AdminPayment, AdminRestaurant, AdminSubscription, AdminUser } from './admin-api';
import { AdminRefundsPage } from './admin-refunds-page';
import { AdminShell } from './admin-shell';
import { AdminRestaurantsPage } from './admin-restaurants-page';
import { AdminSubscriptionsPage, toPiastres } from './admin-subscriptions-page';
import { AuthService } from './auth.service';

const subscription = {
  _id: 's1',
  restaurantId: 'r1',
  plan: 'starter',
  pricePiastresPerMonth: 150000,
  status: 'active' as const,
  currentPeriodEnd: '2027-01-31T14:30:00.000Z',
};

const restaurant: AdminRestaurant = {
  _id: 'r1',
  name: 'Nile Café',
  slug: 'nile-cafe',
  status: 'active',
  subscription,
};

const manager: AdminUser = {
  _id: 'u1',
  name: 'Mona',
  email: 'mona@nile.test',
  role: 'manager',
  active: true,
};

const refund: AdminPayment = {
  _id: 'p1',
  orderCode: 'AB23',
  restaurant: { _id: 'r1', name: 'Nile Café' },
  amountPiastres: 4500,
  needsRefund: true,
  reason: 'Order had expired',
  refundNote: null,
  refundedAt: null,
  receivedAt: '2027-01-31T14:30:00.000Z',
};

@Component({ template: '' })
class Blank {}

/** [method, url, body] of every request that changes something. */
let sent: [string, string, unknown][];
/** When set, every change is refused with this reply. */
let refuse: { status: number; error: string } | null;

beforeEach(() => {
  sent = [];
  refuse = null;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'login', component: Blank },
        { path: 'admin/refunds', component: AdminRefundsPage },
        { path: 'shell', component: AdminShell, children: [{ path: 'refunds', component: AdminRefundsPage }] },
        { path: 'admin/restaurants', component: AdminRestaurantsPage },
        { path: 'admin/subscriptions', component: AdminSubscriptionsPage },
      ]),
    ],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (method === 'GET') {
      if (url === '/api/v1/admin/payments/summary') return json({ needsRefund: 1 });
      if (url === '/api/v1/admin/payments?needsRefund=true') return json({ payments: [refund] });
      if (url === '/api/v1/admin/payments') return json({ payments: [refund, { ...refund, _id: 'p2', orderCode: 'ZZ99', needsRefund: false, reason: null }] });
      if (url === '/api/v1/admin/restaurants') return json({ restaurants: [restaurant] });
      if (url === '/api/v1/admin/restaurants/r1/users') return json({ users: [manager] });
      if (url === '/api/v1/admin/subscriptions') {
        const row: AdminSubscription = {
          ...subscription,
          restaurant: { name: 'Nile Café', slug: 'nile-cafe', status: 'active' },
        };
        return json({ subscriptions: [row] });
      }
      return json({ user: { ...manager, role: 'platform_admin' }, restaurant: null });
    }
    const body = JSON.parse(String(init!.body));
    sent.push([method, url, body]);
    if (refuse) return json({ error: refuse.error }, refuse.status);
    if (url.endsWith('/managers')) {
      const { password: _, ...fields } = body;
      return json({ user: { ...manager, _id: 'u2', ...fields } }, 201);
    }
    if (url.startsWith('/api/v1/admin/users/')) {
      const { password: _, ...fields } = body;
      return json({ user: { ...manager, ...fields } });
    }
    if (url.startsWith('/api/v1/admin/payments/')) {
      return json({ payment: { ...refund, needsRefund: false, refundNote: body.refundNote, refundedAt: 'now' } });
    }
    if (url.startsWith('/api/v1/admin/subscriptions/')) {
      return json({ subscription: { ...subscription, ...body } });
    }
    const created = method === 'POST';
    const saved = created
      ? { ...restaurant, _id: 'r2', ...body, subscription: { ...subscription, status: 'trial' } }
      : { ...restaurant, ...body };
    return json({ restaurant: saved }, created ? 201 : 200);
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
async function open(url: string) {
  await TestBed.inject(AuthService).ready();
  harness = await RouterTestingHarness.create(url);
  await settle();
}
const find = <T extends HTMLElement>(selector: string) => {
  const element = root().querySelector<T>(selector);
  if (!element) throw new Error(`Not on the page: ${selector}`);
  return element;
};
async function click(label: string) {
  find<HTMLButtonElement>(`[aria-label="${label}"]`).click();
  await settle();
}
async function type(selector: string, value: string) {
  const field = find<HTMLInputElement>(selector);
  field.value = value;
  field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
  await settle();
}
async function submit(selector: string) {
  find<HTMLFormElement>(selector).dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
}

describe('admin restaurants', () => {
  beforeEach(() => open('/admin/restaurants'));

  it('lists each restaurant with its status and subscription', () => {
    expect(text()).toContain('Nile Café');
    expect(text()).toContain('nile-cafe');
    for (const part of ['starter', 'Live', '31 Jan 2027']) expect(find('tbody tr').textContent).toContain(part);
  });

  it('filters by status and searches by name', async () => {
    expect(text()).toContain('All 1');
    expect(text()).toContain('Live 1');
    const chip = (label: string) =>
      [...root().querySelectorAll<HTMLButtonElement>('.chips button')].find((b) => b.textContent!.includes(label))!;
    chip('Past due').click();
    await settle();
    expect(text()).toContain('No restaurant matches.');
    chip('All').click();
    await settle();
    await type('input[type="search"]', 'zzz');
    expect(text()).toContain('No restaurant matches.');
    await type('input[type="search"]', 'nile');
    expect(text()).toContain('Nile Café');
  });

  it('creates a restaurant', async () => {
    await type('#restaurant-name', ' Cairo Grill ');
    await type('#restaurant-slug', 'Cairo-Grill');
    await submit('.add-restaurant');

    expect(sent).toEqual([
      ['POST', '/api/v1/admin/restaurants', { name: 'Cairo Grill', slug: 'cairo-grill' }],
    ]);
    expect(text()).toContain('Cairo Grill added');
  });

  it('does not send a restaurant with a bad slug', async () => {
    await type('#restaurant-name', 'Cairo Grill');
    await type('#restaurant-slug', 'cairo grill');
    await submit('.add-restaurant');

    expect(sent).toEqual([]);
    expect(text()).toContain('Use only a-z, 0-9 and -');
  });

  it("shows the server's reason when a change is refused", async () => {
    refuse = { status: 409, error: 'That slug is already used by another restaurant' };
    await type('#restaurant-name', 'Nile Two');
    await type('#restaurant-slug', 'nile-cafe');
    await submit('.add-restaurant');

    expect(text()).toContain('That slug is already used by another restaurant');
    expect(find<HTMLInputElement>('#restaurant-name').value).toBe('Nile Two');
  });

  it('suspends only after the confirm step, then can reactivate', async () => {
    await click('Suspend Nile Café');
    expect(sent).toEqual([]);

    find<HTMLButtonElement>('.confirm .cancel').click();
    await settle();
    expect(root().querySelector('.confirm')).toBeNull();
    expect(sent).toEqual([]);

    await click('Suspend Nile Café');
    find<HTMLButtonElement>('.confirm .primary').click();
    await settle();
    await click('Reactivate Nile Café');
    find<HTMLButtonElement>('.confirm .primary').click();
    await settle();

    expect(sent).toEqual([
      ['PATCH', '/api/v1/admin/restaurants/r1', { status: 'suspended' }],
      ['PATCH', '/api/v1/admin/restaurants/r1', { status: 'active' }],
    ]);
  });

  it('adds a manager with a temporary password', async () => {
    await click('Accounts of Nile Café');
    await type('#manager-name', 'Hany');
    await type('#manager-email', 'hany@nile.test');
    await type('#manager-password', 'temp-pass-123');
    await submit('.add-manager');

    expect(sent).toEqual([
      [
        'POST',
        '/api/v1/admin/restaurants/r1/managers',
        { name: 'Hany', email: 'hany@nile.test', password: 'temp-pass-123' },
      ],
    ]);
    expect(text()).toContain('hany@nile.test');
    expect(find<HTMLInputElement>('#manager-password').value).toBe('');
  });

  it("resets a user's password", async () => {
    await click('Accounts of Nile Café');
    await click('Reset password for Mona');

    find<HTMLInputElement>('#new-password').value = 'short';
    await submit('.reset');
    expect(sent).toEqual([]);

    find<HTMLInputElement>('#new-password').value = 'brand-new-pass';
    await submit('.reset');
    expect(sent).toEqual([['PATCH', '/api/v1/admin/users/u1', { password: 'brand-new-pass' }]]);
    expect(text()).toContain('Password changed for Mona');
  });

  it('deactivates a user', async () => {
    await click('Accounts of Nile Café');
    await click('Deactivate Mona');

    expect(sent).toEqual([['PATCH', '/api/v1/admin/users/u1', { active: false }]]);
    expect(text()).toContain('Deactivated');
  });
});

describe('admin subscriptions', () => {
  beforeEach(() => open('/admin/subscriptions'));

  it('shows plan, price in EGP, status and period end', () => {
    const row = find('tbody tr').textContent!.replace(/\s+/g, ' ');
    for (const part of ['Nile Café', 'starter', 'EGP', '1,500.00', 'Active', '31 Jan 2027']) {
      expect(row).toContain(part);
    }
  });

  it('saves the price as piastres and leaves an unchanged date alone', async () => {
    await click('Edit subscription of Nile Café');
    await type('#sub-plan', 'pro');
    await type('#sub-price', '1999.9');
    await type('#sub-status', 'past_due');
    await submit('#sub-form');

    expect(sent).toEqual([
      [
        'PATCH',
        '/api/v1/admin/subscriptions/s1',
        { plan: 'pro', pricePiastresPerMonth: 199990, status: 'past_due' },
      ],
    ]);
    expect(find('tbody tr').textContent).toContain('Past due');
    expect(root().querySelector('#sub-form')).toBeNull();
  });

  it('sends a changed period end', async () => {
    await click('Edit subscription of Nile Café');
    await type('#sub-end', '2027-02-28');
    await submit('#sub-form');

    expect(sent[0][2]).toMatchObject({ currentPeriodEnd: '2027-02-28' });
  });

  it('does not send a bad price', async () => {
    await click('Edit subscription of Nile Café');
    await type('#sub-price', '10.999');
    await submit('#sub-form');

    expect(sent).toEqual([]);
    expect(text()).toContain('at most 2 decimals');
  });

  it('turns typed EGP into whole piastres without float errors', () => {
    expect(toPiastres('1.15')).toBe(115);
    expect(toPiastres('70.5')).toBe(7050);
    expect(toPiastres('0')).toBe(0);
    expect(toPiastres('1000000')).toBe(100000000);
    for (const bad of ['', '-1', '1,500', '1.234', '1000000.01', 'abc']) {
      expect(toPiastres(bad)).toBeNull();
    }
  });
});

describe('admin refunds', () => {
  beforeEach(() => open('/admin/refunds'));

  it('shows the Needs refund count and lists the flagged payments', () => {
    expect(find('.tile-count').textContent).toBe('1');
    const row = find('tbody tr').textContent!.replace(/\s+/g, ' ');
    for (const part of ['AB23', 'Nile Café', 'EGP', '45.00', 'Order had expired']) {
      expect(row).toContain(part);
    }
    expect(root().querySelectorAll('tbody tr').length).toBe(1);
  });

  it('the filter switches between flagged and recent payments', async () => {
    find<HTMLButtonElement>('.tile:last-child').click();
    await settle();
    expect(root().querySelectorAll('tbody tr').length).toBe(2);
    find<HTMLButtonElement>('.tile:first-child').click();
    await settle();
    expect(root().querySelectorAll('tbody tr').length).toBe(1);
  });

  it('Mark refunded needs a note, sends it, and takes the payment off the list', async () => {
    await click('Mark order AB23 refunded');
    await submit('form.mark');
    expect(sent).toEqual([]);
    expect(text()).toContain('Write a short note');

    await type('#refund-note', 'Paymob refund 123');
    await submit('form.mark');
    expect(sent).toEqual([['PATCH', '/api/v1/admin/payments/p1', { needsRefund: false, refundNote: 'Paymob refund 123' }]]);
    expect(root().querySelectorAll('tbody tr').length).toBe(0);
    expect(text()).toContain('No refunds needed.');
  });
});

describe('admin menu', () => {
  it('has a Refunds item with the Needs refund count, and Overview is the first item', async () => {
    await open('/shell/refunds');
    expect(find('nav a[href="/admin/refunds"] .badge').textContent).toContain('1');
    expect(find('nav a').getAttribute('href')).toBe('/admin/dashboard');
  });
});
