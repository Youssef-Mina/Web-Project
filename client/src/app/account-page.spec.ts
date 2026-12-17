import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AccountPage } from './account-page';
import { routes } from './app.routes';
import { AuthService, PASSWORD_ERROR } from './auth.service';
import { ManagerShell } from './manager-shell';

@Component({ template: '' })
class Blank {}

const WAITER = {
  user: { _id: 'w1', name: 'Wael', email: 'waiter@nile.test', role: 'waiter' },
  restaurant: { name: 'Nile Café' },
};

/** [method, url, body] of every password change sent. */
let sent: [string, string, unknown][];
/** The reply to a password change. */
let reply: () => Response;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  sent = [];
  reply = () => json(WAITER);
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'login', component: Blank },
        { path: 'account', component: AccountPage },
        { path: 'r/waiter', component: Blank },
        { path: 'r', component: ManagerShell, children: [{ path: 'menu', component: Blank }] },
      ]),
    ],
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if ((init?.method ?? 'GET') === 'GET') return json(WAITER);
    sent.push([init!.method!, url, JSON.parse(String(init!.body))]);
    return reply();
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
const input = (id: string) => root().querySelector<HTMLInputElement>(`#${id}`)!;
async function fill(current: string, next: string, confirm = next) {
  input('current').value = current;
  input('next').value = next;
  input('confirm').value = confirm;
  root().querySelector('form')!.requestSubmit();
  await settle();
}

describe('/account', () => {
  it('is open to any logged-in role and shows who is signed in', async () => {
    expect(routes.find((r) => r.path === 'account')?.canActivate?.length).toBe(1); // authGuard only
    await open('/account');
    expect(text()).toContain('waiter@nile.test');
    expect(text()).toContain('Waiter · Nile Café');
    expect(root().querySelector('a.back')!.getAttribute('href')).toBe('/r/waiter');
  });

  it('checks the form before sending anything', async () => {
    await open('/account');
    await fill('', 'new-password-2');
    expect(text()).toContain('Enter your current password.');
    await fill('old-password-1', 'short');
    expect(text()).toContain('Use 8 to 72 characters.');
    await fill('old-password-1', 'new-password-2', 'new-password-3');
    expect(text()).toContain('are not the same');
    await fill('old-password-1', 'old-password-1');
    expect(text()).toContain('must be different');
    expect(sent).toEqual([]);
  });

  it('changes the password and clears the form', async () => {
    await open('/account');
    await fill('old-password-1', 'new-password-2');
    expect(sent).toEqual([
      ['PUT', '/api/v1/auth/me/password', { currentPassword: 'old-password-1', newPassword: 'new-password-2' }],
    ]);
    expect(text()).toContain('Password changed.');
    expect(input('current').value).toBe('');
  });

  it("shows the server's message for a wrong current password and stays logged in", async () => {
    reply = () => json({ error: 'Current password is wrong' }, 400);
    await open('/account');
    await fill('not-it-at-all', 'new-password-2');
    expect(text()).toContain('Current password is wrong');
    expect(TestBed.inject(AuthService).user()).not.toBeNull();
    expect(input('next').value).toBe('new-password-2'); // kept, so it can be retried
  });

  it('gives a clear message when the server fails or is unreachable', async () => {
    reply = () => json({ error: 'Server error' }, 500);
    await open('/account');
    await fill('old-password-1', 'new-password-2');
    expect(text()).toContain(PASSWORD_ERROR);
    reply = () => {
      throw new TypeError('offline');
    };
    await fill('old-password-1', 'new-password-2');
    expect(text()).toContain(PASSWORD_ERROR);
  });
});

it('the side menu links to My account', async () => {
  await open('/r/menu');
  const link = [...root().querySelectorAll('nav a')].find((a) => a.textContent?.trim() === 'My account');
  expect(link?.getAttribute('href')).toBe('/account');
});
