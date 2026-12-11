import { Component, computed, input } from '@angular/core';

export type BadgeTone = 'ok' | 'warn' | 'bad' | 'new' | 'done';

/** Order/payment status → tone, per the design: Paid/Ready/Live green; Preparing/Past due amber; Late/Failed red; New mustard; Served/Paused grey. */
export function badgeTone(status: string): BadgeTone {
  const s = status.toLowerCase().replace(/[\s_-]+/g, '');
  if (['paid', 'ready', 'live', 'active'].includes(s)) return 'ok';
  if (['preparing', 'pastdue'].includes(s)) return 'warn';
  if (['late', 'failed', 'paymentfailed', 'calledwaiter'].includes(s)) return 'bad';
  if (['new', 'info'].includes(s)) return 'new';
  return 'done'; // served, paused, anything else
}

@Component({
  selector: 'ui-badge',
  template: '<ng-content />',
  host: { '[class]': 'tone()' },
  styles: `
    :host { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 0.85rem; font-weight: 600; line-height: 1.4; }
    :host(.ok) { background: var(--ok-bg); color: var(--ok-fg); }
    :host(.warn) { background: var(--warn-bg); color: var(--warn-fg); }
    :host(.bad) { background: var(--bad-bg); color: var(--bad-fg); }
    :host(.new) { background: var(--new-bg); color: var(--new-fg); }
    :host(.done) { background: var(--done-bg); color: var(--done-fg); }
  `,
})
export class UiBadge {
  /** Either a status word (tone derived) or an explicit tone. */
  readonly status = input<string>('');
  readonly toneInput = input<BadgeTone | null>(null, { alias: 'tone' });
  protected readonly tone = computed(() => this.toneInput() ?? badgeTone(this.status()));
}
