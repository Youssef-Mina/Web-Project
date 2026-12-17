import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { DishFormPage } from './dish-form-page';
import { ManagerCategory, ManagerDish } from './manager-api';
import { ManagerShell } from './manager-shell';
import { MenuManagePage } from './menu-manage-page';

const category = (id: string, name: string, sortOrder: number, active = true): ManagerCategory => ({
  _id: id,
  name,
  sortOrder,
  active,
});

const dish = (id: string, name: string, categoryId: string): ManagerDish => ({
  _id: id,
  categoryId,
  name,
  description: '',
  pricePiastres: 7050,
  isAvailable: true,
  active: true,
  sortOrder: 0,
});

@Component({ template: '' })
class Blank {}

describe('manager menu screens', () => {
  let categories: ManagerCategory[];
  let dishes: ManagerDish[];
  /** [method, url, body] of every request that changes something. */
  let sent: [string, string, unknown][];
  /** When set, every change is refused with this reply. */
  let refuse: { status: number; error: string } | null;

  beforeEach(() => {
    categories = [category('c1', 'Hot drinks', 0), category('c2', 'Desserts', 1)];
    dishes = [dish('d2', 'Om Ali', 'c2'), dish('d1', 'Turkish coffee', 'c1')];
    sent = [];
    refuse = null;
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'login', component: Blank },
            { path: 'r/menu', component: MenuManagePage },
            { path: 'r/menu/dishes/new', component: DishFormPage },
            { path: 'r/menu/dishes/:dishId', component: DishFormPage },
          ],
          withComponentInputBinding(),
        ),
      ],
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (method === 'GET') {
        if (url === '/api/v1/manager/categories') return json({ categories });
        if (url === '/api/v1/manager/menu-items') return json({ menuItems: dishes });
        return json({});
      }
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push([method, url, body]);
      if (refuse) return json({ error: refuse.error }, refuse.status);
      const id = url.split('/')[5];
      if (url.startsWith('/api/v1/manager/categories')) {
        const saved = {
          ...(categories.find((c) => c._id === id) ?? category('c3', '', 9)),
          ...body,
        };
        return json({ category: saved }, method === 'POST' ? 201 : 200);
      }
      const saved = { ...(dishes.find((d) => d._id === id) ?? dish('d3', '', 'c1')), ...body };
      return json({ menuItem: saved }, method === 'POST' ? 201 : 200);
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

  it('lists dishes by category with the price in EGP', async () => {
    await open('/r/menu');
    const rows = [...root().querySelectorAll('tbody tr')].map((r) =>
      (r.textContent ?? '').replace(/\s+/g, ' '),
    );
    expect(rows.length).toBe(2);
    expect(rows[0]).toContain('Turkish coffee');
    expect(rows[0]).toContain('Hot drinks');
    expect(rows[0]).toContain('EGP 70.50');
    expect(rows[1]).toContain('Om Ali');
  });

  it('keeps "sold out" and "on the menu" as separate switches', async () => {
    await open('/r/menu');
    await click('Available: Om Ali');
    await click('On menu: Turkish coffee');
    expect(sent).toEqual([
      ['PATCH', '/api/v1/manager/menu-items/d2/availability', { isAvailable: false }],
      ['PATCH', '/api/v1/manager/menu-items/d1', { active: false }],
    ]);
    expect(find('[aria-label="Available: Om Ali"]').getAttribute('aria-checked')).toBe('false');
    expect(find('[aria-label="On menu: Om Ali"]').getAttribute('aria-checked')).toBe('true');
  });

  it('leaves a switch as it was and says why when saving fails', async () => {
    await open('/r/menu');
    refuse = { status: 404, error: 'Menu item not found' };
    await click('Available: Om Ali');
    expect(find('[aria-label="Available: Om Ali"]').getAttribute('aria-checked')).toBe('true');
    expect(text()).toContain('Menu item not found');
  });

  it('adds a category after the last one, and asks for a name', async () => {
    await open('/r/menu');
    await submit('.add-category');
    expect(text()).toContain('Enter a category name.');
    expect(sent).toEqual([]);

    await type('#new-category', '  Juices ');
    await submit('.add-category');
    expect(sent).toEqual([['POST', '/api/v1/manager/categories', { name: 'Juices', sortOrder: 2 }]]);
    expect(find<HTMLInputElement>('#new-category').value).toBe('');
    expect(text()).toContain('Juices');
  });

  it('renames a category', async () => {
    await open('/r/menu');
    await click('Rename Desserts');
    await type('#rename-category', 'Sweets');
    await submit('.rename');
    expect(sent).toEqual([['PATCH', '/api/v1/manager/categories/c2', { name: 'Sweets' }]]);
    expect(text()).toContain('Sweets');
    expect(root().querySelector('.rename')).toBeNull();
  });

  it('moves a category up by saving the new order', async () => {
    await open('/r/menu');
    await click('Move Desserts up');
    expect(sent).toEqual([
      ['PATCH', '/api/v1/manager/categories/c2', { sortOrder: 0 }],
      ['PATCH', '/api/v1/manager/categories/c1', { sortOrder: 1 }],
    ]);
    const names = [...root().querySelectorAll('.category-name')].map((n) => n.textContent?.trim());
    expect(names).toEqual(['Desserts', 'Hot drinks']);
  });

  it('hides a category from guests', async () => {
    await open('/r/menu');
    await click('Hide Desserts');
    expect(sent).toEqual([['PATCH', '/api/v1/manager/categories/c2', { active: false }]]);
    expect(text()).toContain('Hidden from guests');
    expect(find('[aria-label="Show Desserts"]')).toBeTruthy();
  });

  it('shows a message for every missing field of a new dish', async () => {
    await open('/r/menu/dishes/new');
    await submit('.dish-form');
    expect(text()).toContain('Enter a name.');
    expect(text()).toContain('Choose a category.');
    expect(text()).toContain('Enter a price in EGP.');
    expect(find('#dish-name').getAttribute('aria-invalid')).toBe('true');
    expect(sent).toEqual([]);
  });

  it('refuses a price with more than 2 decimals', async () => {
    await open('/r/menu/dishes/new');
    await type('#dish-price', '70.505');
    await submit('.dish-form');
    expect(text()).toContain('Use a number like 70 or 70.50');
    expect(sent).toEqual([]);
  });

  it('adds a dish and returns to the menu', async () => {
    await open('/r/menu/dishes/new');
    await type('#dish-name', 'Mango juice');
    await type('#dish-category', 'c1');
    await type('#dish-price', '55.5');
    await submit('.dish-form');
    expect(sent).toEqual([
      [
        'POST',
        '/api/v1/manager/menu-items',
        { name: 'Mango juice', description: '', categoryId: 'c1', priceEgp: 55.5 },
      ],
    ]);
    expect(TestBed.inject(Router).url).toBe('/r/menu');
  });

  it('edits a dish, starting from its saved values', async () => {
    await open('/r/menu/dishes/d2');
    expect(find<HTMLInputElement>('#dish-name').value).toBe('Om Ali');
    expect(find<HTMLInputElement>('#dish-price').value).toBe('70.50');
    expect(find<HTMLSelectElement>('#dish-category').value).toBe('c2');
    await type('#dish-price', '80');
    await submit('.dish-form');
    expect(sent).toEqual([
      [
        'PATCH',
        '/api/v1/manager/menu-items/d2',
        { name: 'Om Ali', description: '', categoryId: 'c2', priceEgp: 80 },
      ],
    ]);
  });

  it("says so when the dish isn't on this menu", async () => {
    await open('/r/menu/dishes/nope');
    expect(text()).toContain('That dish was not found.');
  });

  it("keeps the form and shows the server's reason when saving fails", async () => {
    await open('/r/menu/dishes/d2');
    refuse = { status: 404, error: 'Category not found' };
    await submit('.dish-form');
    expect(text()).toContain('Category not found');
    expect(TestBed.inject(Router).url).toBe('/r/menu/dishes/d2');
  });
});

describe('ManagerShell', () => {
  let fixture: ComponentFixture<ManagerShell>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'login', component: Blank }])],
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response('{}', { status: 200 }),
    );
    fixture = TestBed.createComponent(ManagerShell);
    await fixture.whenStable();
  });
  afterEach(() => vi.restoreAllMocks());

  it('has a side menu with the manager pages and Logout', async () => {
    const root = fixture.nativeElement as HTMLElement;
    const links = [...root.querySelectorAll('nav a')].map((a) => [
      a.textContent?.trim(),
      a.getAttribute('href'),
    ]);
    expect(links).toEqual([
      ['Overview', '/r/overview'],
      ['Menu', '/r/menu'],
      ['Orders', '/r/orders'],
      ['Tables & QR', '/r/tables'],
      ['Staff', '/r/staff'],
      ['My account', '/account'],
    ]);

    root.querySelector<HTMLButtonElement>('.logout')!.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(TestBed.inject(Router).url).toBe('/login');
  });
});
