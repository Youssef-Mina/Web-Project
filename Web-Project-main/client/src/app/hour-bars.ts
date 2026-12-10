import { Component, computed, input } from '@angular/core';

export interface HourCount {
  hour: number;
  orders: number;
}

/**
 * Orders per hour as bars (HTML + CSS, no chart library). The current hour is the dark bar.
 * It shows the hours from opening time (8:00, or earlier if orders came earlier) to the latest
 * of now and the last order, so a quiet morning doesn't push the busy hours off to the side.
 * Every bar carries its hour and count as text for screen readers.
 */
@Component({
  selector: 'app-hour-bars',
  template: `
    @if (bars().length) {
      <ol>
        @for (bar of bars(); track bar.hour) {
          <li [class.now]="bar.now" [attr.aria-label]="bar.spoken">
            <span class="count" aria-hidden="true">{{ bar.orders || '' }}</span>
            <span class="bar" aria-hidden="true" [style.height.%]="bar.percent"></span>
            <span class="hour" aria-hidden="true">{{ bar.hour }}</span>
          </li>
        }
      </ol>
    }
  `,
  styles: `
    :host { display: block; }
    ol { display: flex; align-items: flex-end; gap: 6px; height: 220px; margin: 0; padding: 0; list-style: none; }
    li { display: flex; flex: 1; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px;
      height: 100%; min-width: 0; font-size: 0.75rem; font-variant-numeric: tabular-nums; color: var(--quiet); }
    .bar { display: block; width: 100%; min-height: 4px; max-height: calc(100% - 40px); border-radius: 8px 8px 0 0;
      background: var(--mustard); }
    li.now .bar { background: var(--ink); }
    li.now .hour { color: var(--ink); font-weight: 700; }
  `,
})
export class HourBars {
  readonly hours = input.required<HourCount[]>();
  /** The Cairo hour now, 0-23. */
  readonly nowHour = input.required<number>();

  protected readonly bars = computed(() => {
    const hours = this.hours();
    if (!hours.length) return [];
    const busy = hours.filter((h) => h.orders > 0).map((h) => h.hour);
    const first = Math.min(8, ...busy);
    const last = Math.max(this.nowHour(), ...busy);
    const max = Math.max(1, ...hours.map((h) => h.orders));
    return hours
      .filter((h) => h.hour >= first && h.hour <= last)
      .map((h) => ({
        ...h,
        percent: h.orders ? Math.max(4, (h.orders / max) * 100) : 0,
        now: h.hour === this.nowHour(),
        spoken: `${String(h.hour).padStart(2, '0')}:00, ${h.orders} ${h.orders === 1 ? 'order' : 'orders'}`,
      }));
  });
}
