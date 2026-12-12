import { TestBed } from '@angular/core/testing';
import { CartService } from './cart.service';

const TOKEN = 'tok-table-seven';
const COFFEE = { id: 'i1', name: 'Turkish coffee', pricePiastres: 4550 };
const JUICE = { id: 'i2', name: 'Mango juice', pricePiastres: 2400 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('CartService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  /** A fresh service, as after a page reload. */
  function openCart(qrToken = TOKEN): CartService {
    TestBed.resetTestingModule();
    const cart = TestBed.inject(CartService);
    cart.open(qrToken);
    return cart;
  }

  it('starts empty, with no request id', () => {
    const cart = openCart();
    expect(cart.lines()).toEqual([]);
    expect(cart.itemCount()).toBe(0);
    expect(cart.subtotalPiastres()).toBe(0);
    expect(cart.clientRequestId()).toBeNull();
  });

  it('counts items and adds up the subtotal in whole piastres', () => {
    const cart = openCart();
    cart.add(COFFEE);
    cart.add(COFFEE);
    cart.add(JUICE);
    expect(cart.quantityOf('i1')).toBe(2);
    expect(cart.quantityOf('i2')).toBe(1);
    expect(cart.itemCount()).toBe(3);
    expect(cart.subtotalPiastres()).toBe(11500);
  });

  it('changes a quantity, and removes the line at zero', () => {
    const cart = openCart();
    cart.add(COFFEE);
    cart.setQuantity('i1', 5);
    expect(cart.quantityOf('i1')).toBe(5);
    cart.setQuantity('i1', 0);
    expect(cart.lines()).toEqual([]);
  });

  it('ignores quantities that are not whole numbers of zero or more', () => {
    const cart = openCart();
    cart.add(COFFEE);
    cart.setQuantity('i1', 1.5);
    cart.setQuantity('i1', -1);
    cart.setQuantity('i1', Number.NaN);
    expect(cart.quantityOf('i1')).toBe(1);
  });

  it('removes one line and keeps the others', () => {
    const cart = openCart();
    cart.add(COFFEE);
    cart.add(JUICE);
    cart.remove('i1');
    expect(cart.lines().map((line) => line.itemId)).toEqual(['i2']);
  });

  it('keeps a note per item', () => {
    const cart = openCart();
    cart.add(COFFEE);
    cart.add(JUICE);
    cart.setNote('i1', 'no sugar');
    cart.add(COFFEE);
    expect(cart.lines().map((line) => line.note)).toEqual(['no sugar', '']);
  });

  it('restores the cart and its request id after a reload', () => {
    const first = openCart();
    first.add(COFFEE);
    first.setNote('i1', 'no sugar');
    const id = first.clientRequestId();

    const reloaded = openCart();
    expect(reloaded.lines()).toEqual([{ itemId: 'i1', name: 'Turkish coffee', pricePiastres: 4550, quantity: 1, note: 'no sugar' }]);
    expect(reloaded.clientRequestId()).toBe(id);
  });

  it('keeps a separate cart for each qrToken', () => {
    const cart = openCart();
    cart.add(COFFEE);
    cart.open('tok-other-table');
    expect(cart.itemCount()).toBe(0);
    cart.add(JUICE);
    cart.open(TOKEN);
    expect(cart.lines().map((line) => line.itemId)).toEqual(['i1']);
  });

  it("never shows one table's restaurant and number on another table's cart", () => {
    const cart = openCart();
    cart.setRestaurantInfo('Nile Café', '7');
    cart.open(TOKEN);
    expect(cart.restaurantName()).toBe('Nile Café');
    cart.open('tok-other-table');
    expect(cart.restaurantName()).toBe('');
    expect(cart.tableNumber()).toBe('');
  });

  it('creates one request id per cart, and a new one for the next cart', () => {
    const cart = openCart();
    cart.add(COFFEE);
    const id = cart.clientRequestId();
    expect(id).toMatch(UUID);
    cart.add(JUICE);
    cart.setQuantity('i1', 3);
    expect(cart.clientRequestId()).toBe(id);

    cart.remove('i1');
    cart.remove('i2');
    expect(cart.clientRequestId()).toBeNull();
    cart.add(COFFEE);
    expect(cart.clientRequestId()).toMatch(UUID);
    expect(cart.clientRequestId()).not.toBe(id);
  });

  // Phones open the app over plain http://192.168.x.x, where crypto.randomUUID does not exist.
  it('still creates a request id when crypto.randomUUID is unavailable', () => {
    const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      const cart = openCart();
      cart.add(COFFEE);
      expect(cart.clientRequestId()).toMatch(UUID);
    } finally {
      if (original) Object.defineProperty(crypto, 'randomUUID', original);
      else delete (crypto as { randomUUID?: unknown }).randomUUID;
    }
  });

  it.each([
    'not json',
    'null',
    '{"clientRequestId":"x"}',
    '{"clientRequestId":"x","lines":[{"itemId":"i1","name":"A","pricePiastres":45.5,"quantity":1,"note":""}]}',
    '{"clientRequestId":"x","lines":[null]}',
  ])('starts empty when the saved cart is damaged: %s', (saved) => {
    localStorage.setItem(`cart:${TOKEN}`, saved);
    expect(openCart().lines()).toEqual([]);
  });

  it('keeps working when the browser refuses to use storage', () => {
    const refuse = () => {
      throw new Error('storage blocked');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(refuse);
    const cart = openCart();
    cart.add(COFFEE);
    expect(cart.itemCount()).toBe(1);
    cart.remove('i1');
    expect(cart.itemCount()).toBe(0);
  });
});
