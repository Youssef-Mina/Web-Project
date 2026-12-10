import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CartPage } from './cart-page';
import { CartService } from './cart.service';
import { TableMenu } from './menu-api';
import { MENU_LOADER } from './menu-page';
import { REDIRECT } from './redirect';

const TOKEN = 'tok-table-seven';
const PLACED = {
  orderId: 'o1',
  shortCode: 'A7K2',
  trackingToken: 'track',
  totalPiastres: 11600,
  status: 'pending_payment',
};

const MENU: TableMenu = {
  restaurant: { name: 'Nile Café', slug: 'nile-cafe', currency: 'EGP', orderingOpen: true },
  table: { number: '7' },
  menu: [],
};

// A refresh on /t/<token>/cart: the menu page never ran, so the cart page is on its own.
describe('CartPage header after a refresh', () => {
  beforeEach(() => localStorage.clear());

  async function openCartPage(loader: (qrToken: string) => Promise<TableMenu>, before?: (cart: CartService) => void) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: MENU_LOADER, useValue: loader }],
    });
    before?.(TestBed.inject(CartService));
    const fixture = TestBed.createComponent(CartPage);
    fixture.componentRef.setInput('qrToken', TOKEN);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    return {
      restaurant: () => root.querySelector('.restaurant')?.textContent?.trim(),
      table: () => root.querySelector('.table-chip')?.textContent?.trim(),
      text: () => root.textContent ?? '',
    };
  }
  const saveOneDish = (cart: CartService) => {
    cart.open(TOKEN);
    cart.add({ id: 'i1', name: 'Turkish coffee', pricePiastres: 4550 });
  };

  it('loads the restaurant and table from the qrToken', async () => {
    const asked: string[] = [];
    const page = await openCartPage((token) => (asked.push(token), Promise.resolve(MENU)), saveOneDish);
    expect(asked).toEqual([TOKEN]);
    expect(page.restaurant()).toBe('Nile Café');
    expect(page.table()).toBe('Table 7');
  });

  it('shows them above an empty cart too', async () => {
    const page = await openCartPage(() => Promise.resolve(MENU));
    expect(page.text()).toContain('Nothing here yet');
    expect(page.restaurant()).toBe('Nile Café');
    expect(page.table()).toBe('Table 7');
  });

  it('does not ask again when the menu page already loaded them', async () => {
    const asked: string[] = [];
    const page = await openCartPage(
      (token) => (asked.push(token), Promise.resolve(MENU)),
      (cart) => {
        cart.open(TOKEN);
        cart.setRestaurantInfo('Nile Café', '7');
      },
    );
    expect(asked).toEqual([]);
    expect(page.table()).toBe('Table 7');
  });

  it('keeps the cart usable, without a header venue, when loading fails', async () => {
    const page = await openCartPage(() => Promise.reject(new Error('offline')), saveOneDish);
    expect(page.restaurant()).toBeUndefined();
    expect(page.text()).toContain('Turkish coffee');
    expect(page.text().replace(/\s+/g, ' ')).toContain('Pay EGP 45.50');
  });
});

describe('CartPage payment', () => {
  let fixture: ComponentFixture<CartPage>;
  let redirects: string[];

  beforeEach(async () => {
    localStorage.clear();
    redirects = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: REDIRECT, useValue: (url: string) => redirects.push(url) },
        { provide: MENU_LOADER, useValue: () => Promise.resolve(MENU) },
      ],
    });
    const cart = TestBed.inject(CartService);
    cart.open(TOKEN);
    cart.add({ id: 'i1', name: 'Turkish coffee', pricePiastres: 4550 });
    cart.add({ id: 'i2', name: 'Om Ali', pricePiastres: 7050 });
    cart.setOrderNote('no sugar');
    fixture = TestBed.createComponent(CartPage);
    fixture.componentRef.setInput('qrToken', TOKEN);
    await settle();
  });
  afterEach(() => vi.restoreAllMocks());

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => (root().textContent ?? '').replace(/\s+/g, ' ');
  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }
  async function click(selector: string) {
    root().querySelector<HTMLButtonElement>(selector)!.click();
    await settle();
  }
  const replies = (...list: [number, unknown][]) => {
    const spy = vi.spyOn(globalThis, 'fetch');
    for (const [status, body] of list) {
      spy.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
    }
  };

  it('moves focus to a neighbouring line, then to the menu link, after removing', async () => {
    const focused = () => document.activeElement;
    await click('[aria-label="Remove Turkish coffee from cart"]');
    expect(focused()?.getAttribute('aria-label')).toBe('Remove one Om Ali');
    await click('[aria-label="Remove one Om Ali"]');
    expect(focused()?.textContent?.trim()).toBe('Back to menu');
  });

  it('creates the order and goes straight to checkout', async () => {
    replies([201, PLACED], [200, { checkoutUrl: 'https://pay.example.test/x' }]);
    await click('.place-order-btn');
    expect(redirects).toEqual(['https://pay.example.test/x']);
  });

  it('on sold out, returns the other dishes and the note to the cart', async () => {
    replies([201, PLACED], [409, { code: 'ITEMS_UNAVAILABLE', items: [{ id: 'i2', name: 'Om Ali' }] }]);
    await click('.place-order-btn');
    expect(text()).toContain('Sorry, Om Ali is no longer available. New total: EGP 45.50.');
    const cart = TestBed.inject(CartService);
    expect(cart.lines().map((line) => line.itemId)).toEqual(['i1']);
    expect(cart.orderNote()).toBe('no sugar');
    expect(localStorage.getItem(`order:${TOKEN}`)).toBeNull();
    expect(redirects).toEqual([]);
  });

  it('if payment cannot start, shows the failed screen and Try again reuses the same order', async () => {
    replies([201, PLACED], [500, { error: 'Card payment is unavailable right now. Please try again.' }], [200, { checkoutUrl: 'https://pay.example.test/y' }]);
    const spy = vi.spyOn(globalThis, 'fetch');
    await click('.place-order-btn');
    expect(text()).toContain("Payment didn't go through");
    expect(text()).toContain('Card payment is unavailable right now.');
    const btn = root().querySelector<HTMLButtonElement>('.pay-btn')!;
    expect(btn.textContent?.trim()).toBe('Try again');
    await click('.pay-btn');
    expect(redirects).toEqual(['https://pay.example.test/y']);
    const urls = spy.mock.calls.map((c) => String(c[0]));
    expect(urls.filter((u) => u === '/api/v1/public/orders')).toHaveLength(1); // one order only
  });
});
