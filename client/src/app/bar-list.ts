import { Component, computed, input } from '@angular/core';

export interface Bar {
  key: string;
  label: string;
  value: number;
  /** The value as people read it: "EGP 1,200.00", "14 orders". */
  valueText: string;
}

/**
 * Horizontal bars as an HTML list. Every bar carries its name and value as text, so it reads
 * the same with a screen reader; the bar itself is decoration. Bars are scaled to the largest value.
 */
@Component({
  selector: 'app-bar-list',
  template: `
    <ul>
      @for (bar of scaled(); track bar.key) {
        <li>
          <span class="name">{{ bar.label }}</span>
          <span class="value">{{ bar.valueText }}</span>
          <span class="track" aria-hidden="true"><span class="bar" [style.width.%]="bar.percent"></span></span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    ul { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
    li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; }
    .name { overflow-wrap: anywhere; }
    .value { font-weight: 600; font-variant-numeric: tabular-nums; text-align: right; }
    .track { grid-column: 1 / -1; height: 14px; border-radius: 6px; background: var(--done-bg); }
    .bar { display: block; height: 100%; border-radius: 6px; background: var(--mustard); }
    @container (min-width: 560px) {
      li { grid-template-columns: 180px minmax(0, 1fr) 130px; align-items: center; }
      .track { grid-area: 1 / 2; }
      .value { grid-column: 3; }
    }
  `,
})
export class BarList {
  readonly bars = input.required<Bar[]>();

  protected readonly scaled = computed(() => {
    const bars = this.bars();
    const max = Math.max(0, ...bars.map((b) => b.value));
    // A value above 0 always shows at least a sliver, so it isn't mistaken for 0.
    return bars.map((b) => ({ ...b, percent: max && b.value ? Math.max((b.value / max) * 100, 1) : 0 }));
  });
}
