import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { EgpPipe } from './egp.pipe';
import { TrackedOrder, fetchOrder } from './order-api';
import { ShareResult, shareLink } from './share-receipt';
import { tableLabel } from './table-label';
import { UiBadge } from './ui';

/** The receipt for one order, built from the order the server already sends. */
@Component({
  selector: 'app-receipt-page',
  imports: [DatePipe, EgpPipe, RouterLink, UiBadge],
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
              <h2>{{ o.restaurant.name }}</h2>
            </div>
            <div class="meta">
              <b>Order {{ o.shortCode }}</b>
              <span>{{ tableText(o) }}</span>
              <span>{{ (o.paidAt ?? o.placedAt) | date: 'd MMM y, HH:mm' : 'Africa/Cairo' }}</span>
            </div>
          </div>
          <ul class="lines">
            @for (item of o.items; track $index) {
              <li><span>{{ item.qty }}× {{ item.name }}</span><span class="money">{{ item.lineTotalPiastres | egp }}</span></li>
            }
          </ul>
          <div class="total"><span>Total</span><span class="money">{{ o.totalPiastres | egp }}</span></div>
        </section>
        <p class="paid-by">Paid by card via Paymob</p>
        <p class="small">No account needed. This receipt link works for 30 days.</p>
        <div class="actions-slot"></div>
        @if (shareNote()) {
          <p class="small" role="status">{{ shareNote() }}</p>
        }
        <div class="actions">
          <button type="button" class="solid" (click)="savePdf()">Save PDF</button>
          <button type="button" class="outline" (click)="share(o)">Share</button>
        </div>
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
    .paid-by { margin: 0; font-size: 0.8rem; font-weight: 600; }
    .actions-slot { flex: 1; }
    .actions { display: flex; gap: 10px; }
    .actions button { flex: 1; min-height: 60px; padding: 0 20px; border-radius: var(--radius-btn); font: inherit; font-weight: 700;
      cursor: pointer; border: 2px solid var(--ink); touch-action: manipulation; }
    .solid { background: var(--ink); color: var(--mustard); }
    .outline { background: transparent; color: var(--ink); }

    /* "Save PDF" is the browser's print dialog: this makes the page one clean receipt. */
    @media print {
      :host { background: #fff; min-height: 0; }
      .page { min-height: 0; padding: 0; gap: 8px; }
      .bar, .actions, .actions-slot, .small, [role='status'] { display: none !important; }
      .paper { box-shadow: none; border: 1px solid #000; break-inside: avoid; }
      .paper-head { background: #fff; border-bottom: 1px solid #000; }
      .paid-by { font-size: 0.9rem; }
    }
  `,
})
export class ReceiptPage implements OnInit {
  readonly id = input.required<string>();
  readonly t = input<string>();

  protected readonly order = signal<TrackedOrder | null>(null);
  protected readonly shareNote = signal('');
  protected readonly notFound = signal(false);
  protected readonly label = (status: string) => status.charAt(0).toUpperCase() + status.slice(1);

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
  }

  protected savePdf(): void {
    window.print();
  }

  protected async share(o: TrackedOrder): Promise<void> {
    const result: ShareResult = await shareLink(window.location.href, `Receipt from ${o.restaurant.name}`);
    this.shareNote.set(
      result === 'copied' ? 'Link copied.' : result === 'failed' ? "Couldn't share. Copy the address from your browser instead." : '',
    );
  }
}
