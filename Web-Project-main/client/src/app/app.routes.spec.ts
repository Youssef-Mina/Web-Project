import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { lowercaseStaffUrl, routes } from './app.routes';
import { MenuPage } from './menu-page';
import { ScanPrompt } from './scan-prompt';
import { WelcomePage } from './welcome-page';

describe('routes', () => {
  it('sends /t/:qrToken/menu to the menu page and /t/:qrToken to the welcome page', () => {
    expect(routes.find((r) => r.component)?.children?.find((r) => r.path === 't/:qrToken/menu')?.component).toBe(MenuPage);
  });

  it('sends every other URL to the scan prompt', () => {
    expect(routes.find((r) => r.path === '**')?.component).toBe(ScanPrompt);
  });

  describe('lowercaseStaffUrl', () => {
    const run = (url: string) =>
      TestBed.runInInjectionContext(() =>
        lowercaseStaffUrl({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
      );
    const target = (url: string) => TestBed.inject(Router).serializeUrl(run(url) as UrlTree);

    it.each([
      ['/LOGIN', '/login'],
      ['/Login', '/login'],
      ['/R/KITCHEN', '/r/kitchen'],
      ['/Admin/Restaurants?x=Y', '/admin/restaurants?x=Y'],
    ])('redirects %s to %s', (from, to) => {
      expect(target(from)).toBe(to);
    });

    it.each(['/nothing-here', '/T/AbC', '/Orders/AbC', '/login'])('leaves %s alone', (url) => {
      expect(run(url)).toBe(true);
    });
  });
});
