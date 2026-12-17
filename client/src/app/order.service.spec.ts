import { TestBed } from '@angular/core/testing';
import { CartService } from './cart.service';
import { ORDER_ERROR, OrderService } from './order.service';

const TOKEN = 'tok-table-seven';
const COFFEE = { id: 'i1', name: 'Turkish coffee', pricePiastres: 4550 };
const OM_ALI = { id: 'i2', name: 'Om Ali', pricePiastres: 7050 };
const PLACED = {
  orderId: 'o1',
  shortCode: 'A7K2',
  trackingToken: 'track',
  totalPiastres: 11600,
  status: 'pending_payment',
};

describe('OrderService', () => {
  let cart: CartService;
  let orders: OrderService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
    cart = TestBed.inject(CartService);
    orders = TestBed.inject(OrderService);
    cart.open(TOKEN);
    cart.add(COFFEE);
    cart.add(OM_ALI);
  });
  afterEach(() => vi.restoreAllMocks());

  const reply = (status: number, body: unknown) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

  it('sends ids and quantities only, never prices', async () => {
    cart.setOrderNote('no sugar');
    const clientRequestId = cart.clientRequestId();
    const fetchSpy = reply(201, PLACED);
    await orders.placeOrder(TOKEN);
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/public/orders');
    expect(JSON.parse(fetchSpy.mock.calls[0][1]!.body as string)).toEqual({
      qrToken: TOKEN,
      items: [
        { menuItemId: 'i1', qty: 1 },
        { menuItemId: 'i2', qty: 1 },
      ],
      note: 'no sugar',
      clientRequestId,
    });
  });

  it.each([201, 200])('on %i saves the order and clears the cart', async (status) => {
    reply(status, PLACED);
    expect(await orders.placeOrder(TOKEN)).toEqual({ kind: 'placed', order: PLACED });
    expect(JSON.parse(localStorage.getItem(`order:${TOKEN}`)!)).toEqual({
      orderId: 'o1',
      trackingToken: 'track',
      shortCode: 'A7K2',
    });
    expect(cart.lines()).toEqual([]);
    expect(localStorage.getItem(`cart:${TOKEN}`)).toBeNull();
  });

  it('removes sold-out dishes and keeps the rest', async () => {
    reply(409, { code: 'ITEMS_UNAVAILABLE', items: [{ id: 'i2', name: 'Om Ali' }] });
    expect(await orders.placeOrder(TOKEN)).toEqual({ kind: 'sold-out', names: ['Om Ali'] });
    expect(cart.lines().map((line) => line.itemId)).toEqual(['i1']);
    expect(cart.subtotalPiastres()).toBe(4550);
  });

  it('shows the server message for a refused order and keeps the cart', async () => {
    reply(403, { error: 'Not taking orders.' });
    expect(await orders.placeOrder(TOKEN)).toEqual({ kind: 'error', message: 'Not taking orders.' });
    expect(cart.itemCount()).toBe(2);
  });

  it('gives a clear message when the server fails or is unreachable', async () => {
    const fetchSpy = reply(500, { error: 'Server error' });
    expect(await orders.placeOrder(TOKEN)).toEqual({ kind: 'error', message: ORDER_ERROR });
    fetchSpy.mockRejectedValue(new TypeError('offline'));
    expect(await orders.placeOrder(TOKEN)).toEqual({ kind: 'error', message: ORDER_ERROR });
    expect(cart.itemCount()).toBe(2);
  });

  it('retries an unchanged cart with the same id, and a changed cart with a new one', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await orders.placeOrder(TOKEN);
    await orders.placeOrder(TOKEN);
    cart.add(COFFEE);
    await orders.placeOrder(TOKEN);
    cart.setOrderNote('extra hot');
    await orders.placeOrder(TOKEN);
    const ids = fetchSpy.mock.calls.map((call) => JSON.parse(call[1]!.body as string).clientRequestId);
    expect(ids[1]).toBe(ids[0]);
    expect(new Set(ids).size).toBe(3);
  });

  it('never goes above 20 of one dish', () => {
    cart.setQuantity('i1', 20);
    cart.add(COFFEE);
    expect(cart.quantityOf('i1')).toBe(20);
  });
});
