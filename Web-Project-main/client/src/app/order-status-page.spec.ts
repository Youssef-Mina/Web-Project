import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OrderStatus } from './order-api';
import { FALLBACK_POLL_MS, Live } from './live';
import { FakeLive } from './live.fake';
import { GUEST_FALLBACK_POLL_MS as POLL_MS, OrderStatusPage, PAY_NOW_AFTER_MS } from './order-status-page';
import { REDIRECT } from './redirect';

const order = (status: OrderStatus) => ({
  orderId: 'o1',
  shortCode: 'A7K2',
  status,
  table: { number: '7' },
  items: [{ name: 'Om Ali', qty: 2, unitPricePiastres: 7050, lineTotalPiastres: 14100 }],
  totalPiastres: 14100,
});

describe('OrderStatusPage', () => {
  let fixture: ComponentFixture<OrderStatusPage>;
  let redirects: string[];
  let live: FakeLive;

  beforeEach(() => {
    localStorage.clear();
    redirects = [];
    live = new FakeLive();
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: REDIRECT, useValue: (url: string) => redirects.push(url) },
        { provide: Live, useValue: live },
      ],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const server = (...statuses: OrderStatus[]) => {
    let i = 0;
    return vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => json(order(statuses[Math.min(i++, statuses.length - 1)])));
  };

  async function render() {
    fixture = TestBed.createComponent(OrderStatusPage);
    fixture.componentRef.setInput('id', 'o1');
    fixture.componentRef.setInput('t', 'track');
    fixture.detectChanges();
    await wait(0);
  }

  async function wait(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    fixture.detectChanges();
  }

  const root = () => fixture.nativeElement as HTMLElement;
  // EGP amounts contain a non-breaking space; \s+ turns it into an ordinary one.
  const text = () => (root().textContent ?? '').replace(/\s+/g, ' ');
  const current = () =>
    root().querySelector('[aria-current="step"] .step-name')?.textContent?.trim();

  it('shows code, table, items and total while checking the payment', async () => {
    const fetchSpy = server('pending_payment');
    await render();
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/v1/public/orders/o1?t=track');
    for (const part of ['A7K2', 'Table 7', '2 × Om Ali', 'EGP 141.00', 'Checking your payment…']) {
      expect(text()).toContain(part);
    }
  });

  it('without a live connection, polls every 10 seconds (boards: 30), follows the steps and stops once served', async () => {
    expect(POLL_MS).toBe(10_000);
    expect(FALLBACK_POLL_MS).toBe(30_000);
    const fetchSpy = server('paid', 'preparing', 'ready', 'served');
    await render();
    expect(current()).toBe('Paid');
    await wait(POLL_MS - 1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(current()).toBe('Preparing');
    await wait(POLL_MS);
    await wait(POLL_MS);
    expect(current()).toBe('Served');
    await wait(POLL_MS * 5);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('says in words which steps are done, current and still to come', async () => {
    const words = () =>
      Array.from(root().querySelectorAll('.steps .step-state'), (el) => el.textContent?.trim());
    server('preparing', 'served');
    await render();
    expect(words()).toEqual(['Done', 'Now', 'Not yet', 'Not yet']);
    await wait(POLL_MS);
    expect(words()).toEqual(['Done', 'Done', 'Done', 'Done']);
  });

  it('stops polling when the page is left', async () => {
    const fetchSpy = server('preparing');
    await render();
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('stops polling when the browser page is closed', async () => {
    const fetchSpy = server('preparing');
    await render();
    window.dispatchEvent(new Event('pagehide'));
    await wait(POLL_MS * 3);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps the order on screen and keeps trying when a poll fails', async () => {
    const fetchSpy = server('preparing');
    await render();
    fetchSpy.mockRejectedValueOnce(new TypeError('offline'));
    await wait(POLL_MS);
    expect(text()).toContain('Connection lost');
    expect(text()).toContain('A7K2');
    await wait(POLL_MS);
    expect(text()).not.toContain('Connection lost');
  });

  it('says so, and stops, when the order is not found', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({}, 404));
    await render();
    expect(text()).toContain("We couldn't find this order");
    await wait(POLL_MS * 3);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('offers Pay now only after 8 seconds of pending_payment, and reopens checkout', async () => {
    const fetchSpy = server('pending_payment');
    await render();
    await wait(PAY_NOW_AFTER_MS - 1);
    expect(root().querySelector('button.pay-again')).toBeNull();
    await wait(1);
    const button = root().querySelector<HTMLButtonElement>('button.pay-again')!;
    expect(button.textContent?.trim()).toBe('Pay now');

    fetchSpy.mockResolvedValueOnce(json({ checkoutUrl: 'https://pay.example.test/x' }));
    button.click();
    await wait(0);
    expect(fetchSpy.mock.calls.at(-1)![0]).toBe('/api/v1/public/orders/o1/pay');
    expect(redirects).toEqual(['https://pay.example.test/x']);
  });

  it('never shows Pay now if the payment arrives within 8 seconds', async () => {
    server('pending_payment', 'paid');
    await render();
    live.connect();
    await wait(PAY_NOW_AFTER_MS - 1000);
    live.push({ orderId: 'o1', status: 'paid', at: new Date().toISOString() });
    await wait(PAY_NOW_AFTER_MS);
    expect(current()).toBe('Paid');
    expect(root().querySelector('button.pay-again')).toBeNull();
  });

  it('joins only its own order, follows live updates without polling, and disconnects once served', async () => {
    const fetchSpy = server('paid', 'paid', 'preparing', 'served');
    await render();
    expect(live.opened).toEqual([{ namespace: 'guest', orderId: 'o1', trackingToken: 'track' }]);

    live.connect(); // catch-up refetch
    await wait(0);
    expect(text()).toContain('Live');
    await wait(POLL_MS * 2);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    live.push({ orderId: 'o1', status: 'preparing', at: new Date().toISOString() });
    await wait(0);
    expect(current()).toBe('Preparing');

    live.push({ orderId: 'o1', status: 'served', at: new Date().toISOString() });
    await wait(0);
    expect(current()).toBe('Served');
    expect(live.closed).toBe(1);
    expect(text()).not.toContain('Live');
  });

  it('shows Reconnecting… and falls back to polling when the connection drops', async () => {
    const fetchSpy = server('preparing');
    await render();
    live.connect();
    await wait(0);
    live.drop();
    await wait(0);
    expect(text()).toContain('Reconnecting…');
    const afterDrop = fetchSpy.mock.calls.length;
    await wait(POLL_MS);
    expect(fetchSpy).toHaveBeenCalledTimes(afterDrop + 1);
  });

  it('says an expired order expired, offers no payment, and stops listening', async () => {
    const fetchSpy = server('pending_payment', 'expired');
    await render();
    live.connect();
    await wait(0);
    live.push({ orderId: 'o1', status: 'expired', at: new Date().toISOString() });
    await wait(0);
    expect(text()).toContain('This order expired. Please order again.');
    expect(root().querySelector('button.pay-again')).toBeNull();
    expect(live.closed).toBe(1);
    const calls = fetchSpy.mock.calls.length;
    await wait(PAY_NOW_AFTER_MS + POLL_MS * 3);
    expect(fetchSpy).toHaveBeenCalledTimes(calls);
    expect(text()).not.toContain('Pay now');
  });

  it('offers Try again after a failed payment and goes to checkout', async () => {
    const fetchSpy = server('payment_failed');
    await render();
    expect(text()).toContain("Payment didn't go through");
    fetchSpy.mockResolvedValueOnce(json({ checkoutUrl: 'https://pay.example.test/x' }));
    root().querySelector<HTMLButtonElement>('button.pay-again')!.click();
    await wait(0);
    const [url, init] = fetchSpy.mock.calls.at(-1)!;
    expect(url).toBe('/api/v1/public/orders/o1/pay');
    expect(JSON.parse(init!.body as string)).toEqual({ trackingToken: 'track' });
    expect(redirects).toEqual(['https://pay.example.test/x']);
  });
  describe('rating', () => {
    const stars = () => Array.from(root().querySelectorAll<HTMLButtonElement>('.rating button.star'));

    it('shows no stars until the order is served', async () => {
      server('ready');
      await render();
      expect(root().querySelector('.rating')).toBeNull();
    });

    it('lets the guest pick stars, add a comment and send once; then shows thanks', async () => {
      const fetchSpy = server('served');
      await render();
      expect(text()).toContain('How was everything?');
      expect(root().querySelector('textarea')).toBeNull(); // the comment box appears after a star is picked
      stars()[3].click();
      await wait(0);
      const box = root().querySelector<HTMLTextAreaElement>('textarea')!;
      expect(box.getAttribute('maxlength')).toBe('300');
      box.value = '<b>Great</b> food';
      box.dispatchEvent(new Event('input'));
      fetchSpy.mockResolvedValueOnce(json({ rating: { stars: 4 } }, 201));
      root().querySelector<HTMLButtonElement>('.rate-send')!.click();
      await wait(0);
      const [url, init] = fetchSpy.mock.calls.at(-1)!;
      expect(url).toBe('/api/v1/public/orders/o1/rating');
      expect(JSON.parse(init!.body as string)).toEqual({ trackingToken: 'track', stars: 4, comment: '<b>Great</b> food' });
      expect(text()).toContain('Thanks for rating!');
      expect(root().querySelector('.stars')!.getAttribute('aria-label')).toBe('4 out of 5 stars');
      expect(stars().length).toBe(0); // no second try, no editing
    });

    it('shows an order that was already rated as thanks, without the form', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ ...order('served'), rating: { stars: 5 } }));
      await render();
      expect(text()).toContain('Thanks for rating!');
      expect(root().querySelector('textarea')).toBeNull();
    });

    it('keeps the form and says what went wrong when sending fails', async () => {
      const fetchSpy = server('served');
      await render();
      stars()[0].click();
      await wait(0);
      fetchSpy.mockResolvedValueOnce(json({ error: 'comment must be plain text of at most 300 characters' }, 400));
      root().querySelector<HTMLButtonElement>('.rate-send')!.click();
      await wait(0);
      expect(root().querySelector('[role="alert"].rate-error')?.textContent).toContain('comment must be plain text');
      expect(root().querySelector('.rate-send')).not.toBeNull();
    });
  });
});
