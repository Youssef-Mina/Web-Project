import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService, LOGIN_ERROR } from './auth.service';

const KITCHEN = {
  user: { _id: 'u1', name: 'Nile Café Kitchen', email: 'kitchen@nile-cafe.test', role: 'kitchen' },
  restaurant: { name: 'Nile Café' },
};

describe('AuthService', () => {
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  });
  afterEach(() => vi.restoreAllMocks());

  const reply = (status: number, body: unknown) =>
    vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify(body), { status }));

  it('stores the user and restaurant after a good login', async () => {
    reply(200, KITCHEN);
    expect(await auth.login('kitchen@nile-cafe.test', 'pw')).toEqual({ ok: true, user: KITCHEN.user });
    expect(auth.user()).toEqual(KITCHEN.user);
    expect(auth.restaurantName()).toBe('Nile Café');
  });

  it('returns the server message for a wrong password, without redirecting', async () => {
    reply(401, { error: 'Wrong email or password' });
    expect(await auth.login('a@b.test', 'nope')).toEqual({ ok: false, message: 'Wrong email or password' });
    expect(auth.user()).toBeNull();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('gives a clear message when the server fails or is unreachable', async () => {
    const spy = reply(500, { error: 'Server error' });
    expect(await auth.login('a@b.test', 'pw')).toEqual({ ok: false, message: LOGIN_ERROR });
    spy.mockRejectedValue(new TypeError('offline'));
    expect(await auth.login('a@b.test', 'pw')).toEqual({ ok: false, message: LOGIN_ERROR });
  });

  it('restores the session from /me, asking only once', async () => {
    const spy = reply(200, KITCHEN);
    await Promise.all([auth.ready(), auth.ready()]);
    expect(auth.user()).toEqual(KITCHEN.user);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe('/api/v1/auth/me');
  });

  it('stays logged out on a 401 from /me without redirecting (guests)', async () => {
    reply(401, { error: 'Please log in' });
    await auth.ready();
    expect(auth.user()).toBeNull();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('asks /me again if the first try could not reach the server', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await auth.ready();
    spy.mockResolvedValue(new Response(JSON.stringify(KITCHEN), { status: 200 }));
    await auth.ready();
    expect(auth.user()).toEqual(KITCHEN.user);
  });

  it('clears the user and goes to /login on a 401 from any API call', async () => {
    const spy = reply(200, KITCHEN);
    await auth.ready();
    spy.mockResolvedValue(new Response('{"error":"Please log in"}', { status: 401 }));
    const response = await auth.apiFetch('/api/v1/staff/orders');
    expect(response.status).toBe(401);
    expect(auth.user()).toBeNull();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
  });

  it('logout forgets the user only when the server confirms', async () => {
    const spy = reply(200, KITCHEN);
    await auth.ready();
    spy.mockRejectedValue(new TypeError('offline'));
    expect(await auth.logout()).toBe(false);
    expect(auth.user()).toEqual(KITCHEN.user);
    spy.mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    expect(await auth.logout()).toBe(true);
    expect(auth.user()).toBeNull();
  });
});
