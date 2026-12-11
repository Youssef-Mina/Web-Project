import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Chime } from './chime';
import { KitchenBoard } from './kitchen-board';
import { FALLBACK_POLL_MS, Live } from './live';
import { FakeLive } from './live.fake';
import { StaffOrder } from './staff-order-api';

const order = (id: string, status: StaffOrder['status'], minutesAgo: number): StaffOrder => ({
  _id: id,
  tableNumber: id,
  shortCode: `A${id}K2`,
  status,
  items: [{ name: 'Om Ali', qty: 2 }],
  note: id === '1' ? 'no nuts' : '',
  paidAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  createdAt: new Date(Date.now() - 90 * 60_000).toISOString(),
});

describe('KitchenBoard', () => {
  let fixture: ComponentFixture<KitchenBoard>;
  let orders: StaffOrder[];
  let patchStatus: number;
  let chime: { enable: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> };
  let live: FakeLive;

  beforeEach(() => {
    vi.useFakeTimers();
    orders = [];
    patchStatus = 200;
    chime = { enable: vi.fn(async () => true), play: vi.fn() };
    live = new FakeLive();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: Chime, useValue: chime }, { provide: Live, useValue: live }],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const server = () =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (init?.method !== 'PATCH') return json({ orders });
      if (patchStatus !== 200) return json({ error: 'Order is preparing' }, patchStatus);
      const id = String(url).split('/')[5];
      const { status } = JSON.parse(String(init.body));
      orders = orders.map((o) => (o._id === id ? { ...o, status } : o));
      return json({ order: orders.find((o) => o._id === id) });
    });

  async function wait(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  async function render() {
    fixture = TestBed.createComponent(KitchenBoard);
    fixture.detectChanges();
    await wait(0);
  }

  const root = () => fixture.nativeElement as HTMLElement;
  const columns = () => Array.from(root().querySelectorAll('section'));
  const tables = (column: number) =>
    Array.from(columns()[column].querySelectorAll('.table b'), (b) => b.textContent?.trim());
  const button = (label: string) =>
    Array.from(root().querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!;

  it('shows paid and preparing tickets in two columns, oldest first', async () => {
    const fetchSpy = server();
    orders = [order('3', 'paid', 2), order('2', 'preparing', 9), order('1', 'paid', 6)];
    await render();
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/staff/orders?status=paid,preparing,ready');
    expect(tables(0)).toEqual(['1', '3']);
    expect(tables(1)).toEqual(['2']);
    const text = columns()[0].textContent!.replace(/\s+/g, ' ');
    for (const part of ['New', 'A1K2', '2× Om Ali', 'no nuts', '6 min']) {
      expect(text).toContain(part);
    }
  });

  it('shows ready tickets in a third column and marks late ones', async () => {
    server();
    orders = [order('1', 'ready', 4), order('2', 'preparing', 20)];
    await render();
    expect(tables(2)).toEqual(['1']);
    expect(columns()[2].textContent).toContain('Waiting for waiter');
    expect(columns()[1].textContent).toContain('Late');
    expect(columns()[2].textContent).not.toContain('Late');
  });

  it('without a live connection, polls every 30 seconds and stops when the page is left', async () => {
    const fetchSpy = server();
    await render();
    await wait(FALLBACK_POLL_MS - 1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS * 3);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('while live: refetches at once on an update, never polls, and shows Live', async () => {
    const fetchSpy = server();
    await render();
    expect(live.opened).toEqual([{ namespace: 'staff' }]);
    expect(root().querySelector('[role="status"]')?.textContent).toContain('Connecting…');

    live.connect(); // a (re)connect catches up once
    await wait(0);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(root().textContent).toContain('Live');

    await wait(FALLBACK_POLL_MS * 3);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    orders = [order('9', 'paid', 0)];
    live.push({ orderId: '9', status: 'paid', at: new Date().toISOString() });
    await wait(0);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(tables(0)).toEqual(['9']);
    expect(chime.play).toHaveBeenCalledTimes(1);
  });

  it('when the connection drops: says Reconnecting…, checks at once, then polls every 30 seconds', async () => {
    const fetchSpy = server();
    await render();
    live.connect();
    await wait(0);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    live.drop();
    await wait(0);
    expect(root().textContent).toContain('Reconnecting…');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    await wait(FALLBACK_POLL_MS);
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    fixture.destroy();
    expect(live.closed).toBe(1);
  });

  it('highlights and chimes once for a new ticket, not for ones already there', async () => {
    server();
    orders = [order('1', 'paid', 6)];
    await render();
    expect(chime.play).not.toHaveBeenCalled();
    expect(root().querySelector('.fresh')).toBeNull();

    orders = [...orders, order('2', 'paid', 0)];
    await wait(FALLBACK_POLL_MS);
    expect(chime.play).toHaveBeenCalledTimes(1);
    expect(root().querySelector('.fresh .table b')?.textContent?.trim()).toBe('2');
  });

  it('enables sound on a tap', async () => {
    server();
    await render();
    button('Enable sound').click();
    await wait(0);
    expect(chime.enable).toHaveBeenCalled();
    expect(root().textContent).toContain('Sound on');
  });

  it('moves a ticket along with its one button', async () => {
    const fetchSpy = server();
    orders = [order('1', 'paid', 6)];
    await render();
    button('Start preparing').click();
    await wait(0);
    expect(tables(1)).toEqual(['1']);
    const [url, init] = fetchSpy.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(url).toBe('/api/v1/staff/orders/1/status');
    expect(init!.body).toBe('{"status":"preparing"}');

    button('Mark ready').click();
    await wait(0);
    expect(tables(1)).toEqual([]);
  });

  it('refreshes the board on 409', async () => {
    const fetchSpy = server();
    orders = [order('1', 'paid', 6)];
    await render();
    patchStatus = 409;
    orders = [order('1', 'preparing', 6)]; // another screen got there first
    button('Start preparing').click();
    await wait(0);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(tables(0)).toEqual([]);
    expect(tables(1)).toEqual(['1']);
    expect(root().textContent).toContain('already changed');
  });

  it('keeps the last tickets and says so when the server is unreachable', async () => {
    const fetchSpy = server();
    orders = [order('1', 'paid', 6)];
    await render();
    fetchSpy.mockRejectedValue(new Error('offline'));
    await wait(FALLBACK_POLL_MS);
    expect(tables(0)).toEqual(['1']);
    expect(root().textContent).toContain('Can’t reach the server');
  });

  it('shows a named table without the word "Table"', async () => {
    server();
    orders = [order('Terrace 10', 'paid', 3), order('7', 'paid', 1)];
    await render();
    const labels = Array.from(root().querySelectorAll('p.table'), (p) =>
      p.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(labels).toEqual(['Terrace 10', 'Table 7']);
  });
});
