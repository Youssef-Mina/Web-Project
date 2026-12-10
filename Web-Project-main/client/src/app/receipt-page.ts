import { Component, OnInit, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { EgpPipe } from './egp.pipe';
import { TableMenu } from './menu-api';
import { MENU_LOADER } from './menu-page';
import { TrackedOrder, fetchOrder, tableOfOrder } from './order-api';
import { tableLabel } from './table-label';
import { UiBadge } from './ui';

/** The receipt for one order, built from the order the server already sends. */
@Component({
  selector: 'app-receipt-page',
  imports: [EgpPipe, RouterLink, UiBadge],
  template: `
    <main class="page">
      <header class="bar">
        <a class="back" [routerLink]="['/orders', id()]" [queryParams]="{ t: t() }" aria-label="Back to order">&#8592;</a>
        <h1 class="page-title">Receipt</h1>
        @if (order(); as o) {
          <ui-badge [tone]="o.status === 'served' ? 'ok' : 'done'">{{ o.status === 'served' ? 'Served' : label(o.status) }}</ui-badge>
        }
      </header>

      @if (notFound()) {
        <p role="alert" class="msg">We couldn't find this order. Please ask staff.</p>
      } @else if (order(); as o) {
        <section class="paper">
          <div class="paper-head">
            <div>
              <h2>{{ venue()?.restaurant?.name ?? '' }}</h2>
            </div>
            <div class="meta">
              <b>Order {{ o.shortCode }}</b>
              <span>{{ tableText(o) }}</span>
            </div>
          </div>
          <ul class="lines">
            @for (item of o.items; track $index) {
              <li><span>{{ item.qty }}× {{ item.name }}</span><span class="money">{{ item.lineTotalPiastres | egp }}</span></li>
            }
          </ul>
          <div class="total"><span>Total</span><span class="money">{{ o.totalPiastres | egp }}</span></div>
        </section>
        <p class="small">No account needed.</p>
        <!-- Space kept for Save PDF and the rating stars. -->
        <div class="actions-slot"></div>
      } @else {
        <p role="status" class="msg" aria-busy="true">Loading your receipt…</p>
      }
    </main>
  `,
  styles: `
    :host { display: block; min-height: 100dvh; background: var(--cream); }
    .page { display: flex; flex-direction: column; gap: 14px; min-height: 100dvh; padding: 16px 18px 24px; }
    .bar { display: flex; align-items: center; gap: 12px; }
    .back { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 50%; background: var(--white);
      color: var(--ink); text-decoration: none; font-size: 1.2rem; box-shadow: 0 0 0 1px var(--line); }
    .page-title { flex: 1; margin: 0; font-size: 1.1rem; font-weight: 700; }
    .msg { margin: 32px 0; font-weight: 600; }
    .paper { overflow: hidden; border-radius: var(--radius-card); background: var(--white); box-shadow: 0 0 0 1px var(--line); }
    .paper-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 16px 18px; background: var(--mustard); }
    .paper-head h2 { margin: 0; font-size: 1.4rem; font-weight: 800; letter-spacing: -0.02em; }
    .meta { display: flex; flex-direction: column; align-items: flex-end; font-size: 0.75rem; text-align: right; }
    .lines { list-style: none; margin: 0; padding: 16px 18px 8px; display: flex; flex-direction: column; gap: 8px; font-size: 0.85rem; }
    .lines li, .total { display: flex; justify-content: space-between; gap: 12px; }
    .total { margin: 0 18px; padding: 12px 0 16px; border-top: 1px dashed var(--line2); font-weight: 800; font-size: 1rem; }
    .money { font-variant-numeric: tabular-nums; }
    .small { margin: 0; font-size: 0.72rem; color: var(--muted); }
    .actions-slot { min-height: 64px; }
  `,
})
export class ReceiptPage implements OnInit {
  readonly id = input.required<string>();
  readonly t = input<string>();

  protected readonly order = signal<TrackedOrder | null>(null);
  protected readonly venue = signal<TableMenu | null>(null);
  protected readonly notFound = signal(false);
  protected readonly label = (status: string) => status.charAt(0).toUpperCase() + status.slice(1);

  private readonly loadMenu = inject(MENU_LOADER);
  private readonly title = inject(Title);

  protected tableText(o: TrackedOrder): string {
    return tableLabel(o.table.number);
  }

  async ngOnInit(): Promise<void> {
    this.title.setTitle('Receipt');
    const token = this.t();
    if (!token) {
      this.notFound.set(true);
      return;
    }
    const result = await fetchOrder(this.id(), token);
    if (result.kind === 'not-found') this.notFound.set(true);
    else if (result.kind === 'ok') this.order.set(result.order);
    const qr = tableOfOrder(this.id());
    if (qr) {
      try {
        this.venue.set(await this.loadMenu(qr));
      } catch {
        // The receipt works without the restaurant's name.
      }
    }
  }
}
