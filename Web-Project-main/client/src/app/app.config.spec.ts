import { isGuestPage } from './app.config';

describe('isGuestPage', () => {
  it('is true for the menu, cart and order tracking pages', () => {
    expect(isGuestPage('/t/abcdefghijklmnopqrstuvwx')).toBe(true);
    expect(isGuestPage('/t/abcdefghijklmnopqrstuvwx/cart')).toBe(true);
    expect(isGuestPage('/orders/6b1192cd59de4ae7adff3001')).toBe(true);
  });

  it('is false for staff pages and anything else, so their session is restored', () => {
    for (const path of ['/', '/login', '/account', '/r/kitchen', '/r/menu', '/admin/restaurants', '/t', '/orders']) {
      expect(isGuestPage(path)).toBe(false);
    }
  });
});
