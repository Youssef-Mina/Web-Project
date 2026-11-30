import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Role } from './auth.service';
import { authGuard, roleGuard } from './auth.guards';

@Component({ template: '' })
class Blank {}

const page = (path: string, role: Role) => ({
  path,
  component: Blank,
  canActivate: [authGuard, roleGuard(role)],
});

describe('auth guards', () => {
  let router: Router;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', component: Blank },
          page('r/kitchen', 'kitchen'),
          page('admin', 'platform_admin'),
        ]),
      ],
    });
    router = TestBed.inject(Router);
  });
  afterEach(() => vi.restoreAllMocks());

  const me = (status: number, role?: Role) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify(role ? { user: { _id: 'u', name: 'n', email: 'e', role }, restaurant: null } : {}),
          { status },
        ),
    );

  it('sends a visitor without a session to /login', async () => {
    me(401);
    await router.navigateByUrl('/r/kitchen');
    expect(router.url).toBe('/login');
  });

  it('lets a user into their own page', async () => {
    me(200, 'kitchen');
    await router.navigateByUrl('/r/kitchen');
    expect(router.url).toBe('/r/kitchen');
  });

  it("blocks another role's page and sends the user home", async () => {
    me(200, 'kitchen');
    await router.navigateByUrl('/admin');
    expect(router.url).toBe('/r/kitchen');
  });
});
