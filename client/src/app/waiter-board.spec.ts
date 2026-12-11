import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { StaffOrder } from './staff-order-api';
import { WaiterBoard } from './waiter-board';
import { FALLBACK_POLL_MS, Live } from './live';
import { FakeLive } from './live.fake';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const order = (id: string, tableNumber: string, readyMinutesAgo: number): StaffOrder => ({
  _id: id,
  tableNumber,
  shortCode: `A${id}K2`,
  status: 'ready',
  items: [{ name: 'Om Ali', qty: 2 }],
  note: id === '1' ? 'no nuts' : '',
  createdAt: ago(90),
  statusHistory: [{ status: 'ready', at: ago(readyMinutesAgo) }],
});

describe('WaiterBoard', () => {
  let fixture: ComponentFixture<WaiterBoard>;
  let orders: StaffOrder[];
  let patchStatus: number;
  let live: FakeLive;

  beforeEach(() => {
    vi.useFakeTimers();
    orders = [];
    patchStatus = 200;
    live = new FakeLive();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: Live, useValue: live }] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const server = () =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (init?.method !== 'PATCH') return json({ orders });
      if (patchStatus !== 200) return json({ error: 'Order is served' }, patchStatus);
      const id = String(url).split('/')[5];
      orders = orders.filter((o) => o._id !== id);
      return json({ order: {} });
    });

  async function wait(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  async function render() {
    fixture = TestBed.createComponent(WaiterBoard);
    fixture.detectChanges();
    await wait(0);
  }

  const root = () => fixture.nativeElement as HTMLElement;
  const tables = () => Array.from(root().querySelectorAll('.table b'), (b) => b.textContent?.trim());
  const codes = () => Array.from(root().querySelectorAll('.code'), (c) => c.textContent?.trim());
  const served = () =>
    Array.from(root().querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'Mark served');

  it('groups ready orders by table, longest waiting first', async () => {
    const fetchSpy = server();
    orders = [order('3', '4', 2), order('2', '7', 5), order('1', '4', 9)];
    await render();
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/staff/orders?status=ready,served');
    expect(tables()).toEqual(['4', '7']);
    expect(codes()).toEqual(['A1K2', 'A3K2', 'A2K2']);
    const text = root().textContent!.replace(/\s+/g, ' ');
    for (const part of ['2× Om Ali', 'no nuts', 'Ready 9 min ago']) {
      expect(text).toContain(part);
    }
  });

  it('lists the latest served orders apart from the ready ones', async () => {
    server();
    orders = [order('1', '4', 9), { ...order('2', '7', 20), status: 'served' }];
    await render();
    expect(tables()).toEqual(['4']);
    expect(root().querySelector('.recent')?.textContent).toContain('A2K2');
  });

  it('says when nothing is ready', async () => {
    server();
    await render();
    expect(root().textContent).toContain('Nothing to serve');
  });

  it('without a live connection, polls every 30 seconds and stops when the page is left', async () => {
    const fetchSpy = server();
    await render();
    await wait(FALLBACK_POLL_MS - 1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(FALLBACK_POLL_MS).toBe(30_000);
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS * 3);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('while live: a ready order appears at once and nothing polls; a drop falls back to polling', async () => {
    const fetchSpy = server();
    await render();
    live.connect();
    await wait(0);
    expect(root().textContent).toContain('Live');
    await wait(FALLBACK_POLL_MS * 2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    orders = [order('1', '4', 0)];
    live.push({ orderId: '1', status: 'ready', at: new Date().toISOString() });
    await wait(0);
    expect(tables()).toEqual(['4']);

    live.drop();
    await wait(0);
    expect(root().textContent).toContain('Reconnecting…');
    const afterDrop = fetchSpy.mock.calls.length;
    await wait(FALLBACK_POLL_MS);
    expect(fetchSpy).toHaveBeenCalledTimes(afterDrop + 1);
  });

  it('marks one order served and removes it', async () => {
    const fetchSpy = server();
    orders = [order('1', '4', 9), order('2', '7', 5)];
    await render();
    served()[0].click();
    await wait(0);
    const [url, init] = fetchSpy.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(url).toBe('/api/v1/staff/orders/1/status');
    expect(init!.body).toBe('{"status":"served"}');
    expect(tables()).toEqual(['7']);
  });

  it('sends one request for a double tap', async () => {
    const fetchSpy = server();
    orders = [order('1', '4', 9)];
    await render();
    served()[0].click();
    served()[0].click();
    await wait(0);
    expect(fetchSpy.mock.calls.filter(([, i]) => i?.method === 'PATCH')).toHaveLength(1);
  });

  it('refreshes the list on 409', async () => {
    const fetchSpy = server();
    orders = [order('1', '4', 9)];
    await render();
    patchStatus = 409;
    orders = []; // another phone got there first
    served()[0].click();
    await wait(0);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(tables()).toEqual([]);
    expect(root().textContent).toContain('already changed');
  });

  it('keeps the order and says so when saving fails', async () => {
    server();
    orders = [order('1', '4', 9)];
    await render();
    patchStatus = 500;
    served()[0].click();
    await wait(0);
    expect(tables()).toEqual(['4']);
    expect(served()[0].disabled).toBe(false);
    expect(root().textContent).toContain('was not updated');
  });

  it('keeps the last orders and says so when the server is unreachable', async () => {
    const fetchSpy = server();
    orders = [order('1', '4', 9)];
    await render();
    fetchSpy.mockRejectedValue(new Error('offline'));
    await wait(FALLBACK_POLL_MS);
    expect(tables()).toEqual(['4']);
    expect(root().textContent).toContain('Can’t reach the server');
  });

  it('shows a named table without the word "Table"', async () => {
    server();
    orders = [order('1', 'Terrace 10', 3), order('2', '7', 1)];
    await render();
    const headings = Array.from(root().querySelectorAll('h2.table'), (h) =>
      h.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(headings).toEqual(['Terrace 10', 'Table 7']);
  });
});
