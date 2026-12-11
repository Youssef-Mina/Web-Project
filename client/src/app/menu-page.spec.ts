import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MenuPage, MENU_LOADER } from './menu-page';
import { TableMenu } from './menu-api';

function sampleMenu(overrides: Partial<TableMenu> = {}): TableMenu {
  return {
    restaurant: { name: 'Nile Café', slug: 'nile-cafe', currency: 'EGP', orderingOpen: true },
    table: { number: '7' },
    menu: [
      {
        id: 'c1',
        name: 'Hot drinks',
        items: [
          { id: 'i1', name: 'Turkish coffee', description: 'Strong, with cardamom', pricePiastres: 4550, isAvailable: true },
          { id: 'i2', name: 'Sahlab', description: '', pricePiastres: 6000, isAvailable: false },
        ],
      },
    ],
    ...overrides,
  };
}

describe('MenuPage', () => {
  beforeEach(() => localStorage.clear());

  let fixture: ComponentFixture<MenuPage>;
  let calls: string[];
  let next: () => Promise<TableMenu>;

  async function render(loader: () => Promise<TableMenu>) {
    calls = [];
    next = loader;
    await TestBed.configureTestingModule({
      imports: [MenuPage],
      providers: [
        provideRouter([]),
        { provide: MENU_LOADER, useValue: (token: string) => { calls.push(token); return next(); } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(MenuPage);
    fixture.componentRef.setInput('qrToken', 'tok-1234567890abcdef');
    await settle();
  }

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('shows the loading text while the menu is on its way', async () => {
    await render(() => new Promise(() => {}));
    expect(text()).toContain('Loading menu…');
    expect(calls).toEqual(['tok-1234567890abcdef']);
  });

  it('shows restaurant, table, category, dishes and EGP prices', async () => {
    await render(async () => sampleMenu());
    expect(text()).toContain('Nile Café');
    expect(text()).toContain('Table 7');
    expect(text()).toContain('Hot drinks');
    expect(text()).toContain('Turkish coffee');
    expect(text()).toContain('Strong, with cardamom');
    expect(text()).toContain('45.50');
    expect(text()).not.toContain('Loading menu…');
  });

  it('marks a sold-out dish', async () => {
    await render(async () => sampleMenu());
    const rows = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.dish'));
    const sahlab = rows.find((row) => row.textContent?.includes('Sahlab'));
    expect(sahlab?.textContent).toContain('Sold out');
    expect(sahlab?.classList).toContain('sold-out');
    const coffee = rows.find((row) => row.textContent?.includes('Turkish coffee'));
    expect(coffee?.textContent).not.toContain('Sold out');
  });

  it('shows the closed banner only when ordering is not open', async () => {
    await render(async () => sampleMenu());
    expect(text()).not.toContain('Ordering is unavailable right now.');

    TestBed.resetTestingModule();
    await render(async () =>
      sampleMenu({ restaurant: { name: 'Cairo Grill', slug: 'cairo-grill', currency: 'EGP', orderingOpen: false } }),
    );
    expect(text()).toContain('Ordering is unavailable right now.');
  });

  it('shows an empty message when there are no dishes', async () => {
    await render(async () => sampleMenu({ menu: [] }));
    expect(text()).toContain('No dishes yet.');
  });

  it('shows the error message and a Retry button that loads again', async () => {
    let fail = true;
    await render(async () => {
      if (fail) throw new Error("This QR code isn't active. Please ask staff.");
      return sampleMenu();
    });
    expect(text()).toContain("This QR code isn't active. Please ask staff.");

    fail = false;
    const retry = (fixture.nativeElement as HTMLElement).querySelector('button.retry') as HTMLButtonElement;
    expect(retry.textContent?.trim()).toBe('Retry');
    retry.click();
    await settle();

    expect(calls.length).toBe(2);
    expect(text()).toContain('Turkish coffee');
  });

  it('shows menu text literally, never as HTML', async () => {
    const menu = sampleMenu();
    menu.menu[0].items[0].name = '<b>x</b>';
    await render(async () => menu);
    const html = (fixture.nativeElement as HTMLElement);
    expect(html.querySelector('.dish b')).toBeNull();
    expect(text()).toContain('<b>x</b>');
  });

  it('sets the page title to the restaurant and table', async () => {
    await render(async () => sampleMenu());
    expect(document.title).toBe('Nile Café · Table 7');
  });

  const root = () => fixture.nativeElement as HTMLElement;
  const row = (name: string) =>
    Array.from(root().querySelectorAll('.dish')).find((el) => el.textContent?.includes(name))!;
  const cartBar = () => root().querySelector<HTMLAnchorElement>('a.cart-bar');

  async function click(selector: string) {
    root().querySelector<HTMLButtonElement>(selector)!.click();
    await settle();
  }

  it('offers Add on available dishes only, and no cart bar while the cart is empty', async () => {
    await render(async () => sampleMenu());
    expect(row('Turkish coffee').querySelector('button.add')).not.toBeNull();
    expect(row('Sahlab').querySelector('button')).toBeNull();
    expect(cartBar()).toBeNull();
  });

  it('turns Add into a stepper and back again', async () => {
    await render(async () => sampleMenu());
    const quantity = () => row('Turkish coffee').querySelector('.quantity')?.textContent?.trim();

    await click('button.add');
    expect(root().querySelector('button.add')).toBeNull();
    expect(quantity()).toBe('1');

    await click('button[aria-label="Add one more Turkish coffee"]');
    expect(quantity()).toBe('2');

    await click('button[aria-label="Remove one Turkish coffee"]');
    await click('button[aria-label="Remove one Turkish coffee"]');
    expect(root().querySelector('button.add')).not.toBeNull();
    expect(cartBar()).toBeNull();
  });

  it('keeps keyboard focus on the dish when Add and the stepper swap places', async () => {
    await render(async () => sampleMenu());
    const focused = () => document.activeElement?.getAttribute('aria-label');

    await click('button.add');
    expect(focused()).toBe('Add one more Turkish coffee');

    await click('button[aria-label="Remove one Turkish coffee"]');
    expect(focused()).toBe('Add Turkish coffee');
  });

  it('shows a cart bar with the count and subtotal, linking to the cart of this table', async () => {
    await render(async () => sampleMenu());
    await click('button.add');
    await click('button[aria-label="Add one more Turkish coffee"]');

    expect(cartBar()?.textContent?.replace(/\s+/g, ' ').trim()).toBe('2 · View cart · EGP 91.00');
    expect(cartBar()?.getAttribute('href')).toBe('/t/tok-1234567890abcdef/cart');
  });

  it('shows the saved cart after a reload', async () => {
    await render(async () => sampleMenu());
    await click('button.add');

    TestBed.resetTestingModule();
    await render(async () => sampleMenu());
    expect(row('Turkish coffee').querySelector('.quantity')?.textContent?.trim()).toBe('1');
    expect(cartBar()).not.toBeNull();
  });

  it('offers no ordering controls while ordering is closed', async () => {
    await render(async () =>
      sampleMenu({ restaurant: { name: 'Cairo Grill', slug: 'cairo-grill', currency: 'EGP', orderingOpen: false } }),
    );
    expect(root().querySelector('button.add')).toBeNull();
    expect(cartBar()).toBeNull();
  });

  it('links to the saved order of this table with its status', async () => {
    localStorage.setItem(
      'order:tok-1234567890abcdef',
      JSON.stringify({ orderId: 'o1', trackingToken: 'track', shortCode: 'A7K2' }),
    );
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ status: 'preparing' })));
    await render(async () => sampleMenu());
    await settle();
    const banner = root().querySelector<HTMLAnchorElement>('a.order-banner')!;
    expect(banner.textContent).toContain('Your order A7K2 · Preparing');
    expect(banner.getAttribute('href')).toBe('/orders/o1?t=track');
    fetchSpy.mockRestore();
  });

  it('shows a named table without the word "Table"', async () => {
    await render(async () => ({ ...sampleMenu(), table: { number: 'Terrace 10' } }));
    const chip = (fixture.nativeElement as HTMLElement).querySelector('.table-chip');
    expect(chip?.textContent?.trim()).toBe('Terrace 10');
    expect(document.title).toBe('Nile Café · Terrace 10');
  });
});
