import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OrderStatus } from './order-api';
import { OrderStatusPage, PAY_NOW_AFTER_MS, POLL_MS } from './order-status-page';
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

  beforeEach(() => {
    localStorage.clear();
    redirects = [];
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: REDIRECT, useValue: (url: string) => redirects.push(url) }],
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
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/public/orders/o1?t=track');
    for (const part of ['A7K2', 'Table 7', '2 × Om Ali', 'EGP 141.00', 'Checking your payment…']) {
      expect(text()).toContain(part);
    }
  });

  it('polls every 4 seconds, follows the steps and stops once served', async () => {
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
    expect(fetchSpy.mock.calls.at(-1)![0]).toBe('/api/public/orders/o1/pay');
    expect(redirects).toEqual(['https://pay.example.test/x']);
  });

  it('never shows Pay now if the payment arrives within 8 seconds', async () => {
    server('pending_payment', 'paid');
    await render();
    await wait(POLL_MS);
    await wait(PAY_NOW_AFTER_MS);
    expect(root().querySelector('button.pay-again')).toBeNull();
  });

  it('offers Try again after a failed payment and goes to checkout', async () => {
    const fetchSpy = server('payment_failed');
    await render();
    expect(text()).toContain('Payment failed');
    fetchSpy.mockResolvedValueOnce(json({ checkoutUrl: 'https://pay.example.test/x' }));
    root().querySelector<HTMLButtonElement>('button.pay-again')!.click();
    await wait(0);
    const [url, init] = fetchSpy.mock.calls.at(-1)!;
    expect(url).toBe('/api/public/orders/o1/pay');
    expect(JSON.parse(init!.body as string)).toEqual({ trackingToken: 'track' });
    expect(redirects).toEqual(['https://pay.example.test/x']);
  });
});
