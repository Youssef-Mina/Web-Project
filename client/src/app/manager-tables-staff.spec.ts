import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from './auth.service';
import { ManagerTable, StaffMember } from './manager-api';
import { routes } from './app.routes';
import { StaffManagePage } from './staff-manage-page';
import { TableCardsPage } from './table-cards-page';
import { TablesPage } from './tables-page';

const table = (id: string, number: string, active = true): ManagerTable => ({
  _id: id,
  number,
  active,
  updatedAt: '2026-11-29T10:00:00.000Z',
});

const member = (id: string, name: string, role: StaffMember['role']): StaffMember => ({
  _id: id,
  name,
  email: `${id}@cafe.test`,
  role,
  active: true,
});

@Component({ template: '' })
class Blank {}

let tables: ManagerTable[];
let users: StaffMember[];
/** [method, url, body] of every request that changes something. */
let sent: [string, string, unknown][];
/** When set, every change is refused with this reply. */
let refuse: { status: number; error: string } | null;

beforeEach(() => {
  tables = [table('t2', '2'), table('t10', '10'), table('t3', '3', false), table('tr', 'Terrace 10')];
  users = [member('k', 'Karim', 'kitchen'), member('m', 'Mona', 'manager')];
  sent = [];
  refuse = null;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'login', component: Blank },
        { path: 'r/tables', component: TablesPage },
        { path: 'r/tables/print', component: TableCardsPage },
        { path: 'r/staff', component: StaffManagePage },
      ]),
    ],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (method === 'GET') {
      if (url === '/api/v1/auth/me') {
        return json({ user: users[1], restaurant: { name: 'Nile Café' } });
      }
      if (url === '/api/v1/manager/tables') return json({ tables });
      if (url === '/api/v1/manager/staff') return json({ users });
      return json({});
    }
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    sent.push([method, url, body]);
    if (refuse) return json({ error: refuse.error }, refuse.status);
    const id = url.split('/')[5];
    const status = method === 'POST' && !url.endsWith('rotate-token') ? 201 : 200;
    if (url.startsWith('/api/v1/manager/tables')) {
      const saved = { ...(tables.find((t) => t._id === id) ?? table('new', '')), ...body };
      return json({ table: saved }, status);
    }
    const { password: _, ...fields } = body;
    const saved = {
      ...(users.find((u) => u._id === id) ?? member('new', '', 'waiter')),
      ...fields,
    };
    return json({ user: saved }, status);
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
  find<HTMLFormElement>(selector).requestSubmit();
  await settle();
}
const texts = (selector: string) =>
  [...root().querySelectorAll(selector)].map((e) => (e.textContent ?? '').trim());

describe('tables screen', () => {
  it('lists tables in number order and marks the deactivated one', async () => {
    await open('/r/tables');
    expect(texts('.row-name')).toEqual(['Table 2', 'Table 3', 'Table 10', 'Terrace 10']);
    expect(text()).toContain('Not active');
  });

  it('shows the QR card of the picked table, the first one until then', async () => {
    await open('/r/tables');
    expect(find('.detail h2').textContent).toBe('Table 2');
    await click('Select Terrace 10');
    expect(find('.detail h2').textContent).toBe('Terrace 10');
    expect(find('.detail img').getAttribute('src')).toContain('/manager/tables/');
    expect(find('.detail a[download]')).toBeTruthy();
  });

  it('adds a table, and asks for a number', async () => {
    await open('/r/tables');
    await submit('.add-table');
    expect(text()).toContain('Enter a table number.');
    await type('#new-table', 'Terrace 12A');
    await submit('.add-table');
    expect(text()).toContain('Use 10 characters or fewer.');
    expect(sent).toEqual([]);

    await type('#new-table', ' 4 ');
    await submit('.add-table');
    expect(sent).toEqual([['POST', '/api/v1/manager/tables', { number: '4' }]]);
    expect(texts('.row-name')).toEqual([
      'Table 2',
      'Table 3',
      'Table 4',
      'Table 10',
      'Terrace 10',
    ]);
  });

  it("renames a table and shows the server's reason when the number is taken", async () => {
    await open('/r/tables');
    await click('Rename Table 2');
    refuse = { status: 409, error: 'Table 10 already exists' };
    await type('#rename-table', '10');
    await submit('.rename');
    expect(text()).toContain('Table 10 already exists');

    refuse = null;
    await type('#rename-table', '1');
    await submit('.rename');
    expect(sent.at(-1)).toEqual(['PATCH', '/api/v1/manager/tables/t2', { number: '1' }]);
    expect(texts('.row-name')[0]).toBe('Table 1');
  });

  it('deactivates and reactivates a table', async () => {
    await open('/r/tables');
    await click('Deactivate Table 2');
    await click('Select Table 3');
    await click('Reactivate Table 3');
    expect(sent).toEqual([
      ['PATCH', '/api/v1/manager/tables/t2', { active: false }],
      ['PATCH', '/api/v1/manager/tables/t3', { active: true }],
    ]);
  });

  it('warns before making a new QR code, and does nothing on Cancel', async () => {
    await open('/r/tables');
    await click('New QR code for Table 2');
    expect(text()).toContain('Printed codes for Table 2 will stop working');
    expect(sent).toEqual([]);

    find<HTMLButtonElement>('.confirm .cancel').click();
    await settle();
    expect(root().querySelector('.confirm')).toBeNull();
    expect(sent).toEqual([]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('New QR code for Table 2');

    await click('New QR code for Table 2');
    find<HTMLButtonElement>('.confirm .primary').click();
    await settle();
    expect(sent).toEqual([['POST', '/api/v1/manager/tables/t2/rotate-token', {}]]);
    expect(text()).toContain('Table 2 has a new QR code.');
  });
});

describe('table cards print page', () => {
  it('makes one card per active table with its QR image', async () => {
    await open('/r/tables/print');
    const cards = [...root().querySelectorAll('.card')];
    expect(cards.length).toBe(3);
    expect(texts('.card .bar')).toEqual(['Table 2', 'Table 10', 'Terrace 10']);
    expect(cards[0].textContent).toContain('Qflip');
    expect(cards[0].textContent).toContain('Table 2');
    expect(cards[0].textContent).toContain('Order and pay from your seat');
    expect(cards[0].querySelector('img')!.getAttribute('src')).toBe(
      '/api/v1/manager/tables/t2/qr.png?v=2026-11-29T10%3A00%3A00.000Z',
    );
  });

  it('prints only once every QR image has loaded', async () => {
    const print = vi.fn();
    window.print = print;
    await open('/r/tables/print');
    const button = find<HTMLButtonElement>('.print');
    expect(button.disabled).toBe(true);

    for (const image of root().querySelectorAll('img')) image.dispatchEvent(new Event('load'));
    await settle();
    expect(button.disabled).toBe(false);
    button.click();
    expect(print).toHaveBeenCalledOnce();
  });

  it('keeps Print off and says so when a QR image fails', async () => {
    await open('/r/tables/print');
    root().querySelector('img')!.dispatchEvent(new Event('error'));
    await settle();
    expect(text()).toContain('A QR code did not load.');
    expect(find<HTMLButtonElement>('.print').disabled).toBe(true);
  });

  it('is its own page, without the side menu', () => {
    const paths = routes.map((r) => r.path);
    expect(paths.indexOf('r/tables/print')).toBeGreaterThan(-1);
    expect(paths.indexOf('r/tables/print')).toBeLessThan(paths.indexOf('r'));
  });
});

describe('staff screen', () => {
  const row = (name: string) =>
    [...root().querySelectorAll('.rows > li')].find((li) => li.textContent?.includes(name))!;

  it('lists managers without any buttons', async () => {
    await open('/r/staff');
    expect(texts('.row-name')).toEqual(['Mona', 'Karim']);
    expect(row('Mona').querySelectorAll('button').length).toBe(0);
    expect(row('Karim').querySelectorAll('button').length).toBe(3);
  });

  it('shows a message for every invalid field of a new account', async () => {
    await open('/r/staff');
    await type('#staff-password', 'short');
    await submit('.add-staff');
    expect(text()).toContain('Enter their name');
    expect(text()).toContain('Enter an email address');
    expect(text()).toContain('Use 8 to 72 characters.');
    expect(text()).toContain('Choose a role.');
    expect(sent).toEqual([]);
  });

  it('adds a waiter and empties the form', async () => {
    await open('/r/staff');
    await type('#staff-name', 'Salma');
    await type('#staff-email', ' salma@cafe.test ');
    await type('#staff-password', 'secret-pass');
    await type('#staff-role', 'waiter');
    await submit('.add-staff');
    expect(sent).toEqual([
      [
        'POST',
        '/api/v1/manager/staff',
        { name: 'Salma', email: 'salma@cafe.test', password: 'secret-pass', role: 'waiter' },
      ],
    ]);
    expect(find<HTMLInputElement>('#staff-name').value).toBe('');
    expect(find<HTMLInputElement>('#staff-password').value).toBe('');
    expect(text()).toContain('Salma can now sign in');
  });

  it('keeps what was typed when the email is taken', async () => {
    await open('/r/staff');
    refuse = { status: 409, error: 'That email is already used by another account' };
    await type('#staff-name', 'Salma');
    await type('#staff-email', 'k@cafe.test');
    await type('#staff-password', 'secret-pass');
    await type('#staff-role', 'kitchen');
    await submit('.add-staff');
    expect(text()).toContain('That email is already used by another account');
    expect(find<HTMLInputElement>('#staff-name').value).toBe('Salma');
  });

  it('switches between kitchen and waiter', async () => {
    await open('/r/staff');
    await click('Make waiter: Karim');
    await click('Make kitchen: Karim');
    expect(sent).toEqual([
      ['PATCH', '/api/v1/manager/staff/k', { role: 'waiter' }],
      ['PATCH', '/api/v1/manager/staff/k', { role: 'kitchen' }],
    ]);
  });

  it('resets a password', async () => {
    await open('/r/staff');
    await click('Reset password for Karim');
    await type('#new-password', 'short');
    await submit('.reset');
    expect(text()).toContain('Use 8 to 72 characters.');
    expect(sent).toEqual([]);

    await type('#new-password', 'new-secret-pass');
    await submit('.reset');
    expect(sent).toEqual([['PATCH', '/api/v1/manager/staff/k', { password: 'new-secret-pass' }]]);
    expect(root().querySelector('.reset')).toBeNull();
    expect(text()).toContain('Password changed for Karim.');
  });

  it('deactivates and reactivates an account', async () => {
    await open('/r/staff');
    await click('Deactivate Karim');
    expect(text()).toContain('Deactivated');
    await click('Reactivate Karim');
    expect(sent).toEqual([
      ['PATCH', '/api/v1/manager/staff/k', { active: false }],
      ['PATCH', '/api/v1/manager/staff/k', { active: true }],
    ]);
  });
});
