import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { DailySale } from './admin-api';
import { countText, dayLabel, longDayLabel, niceScale } from './dashboard-math';
import { egpShort, egpText } from './egp.pipe';

const HEIGHT = 240;
const PAD = { top: 14, right: 14, bottom: 30, left: 70 };
/** Room each date label on the bottom axis needs. */
const LABEL_WIDTH = 60;

/**
 * Hand-drawn SVG line of daily sales, sized in real pixels to its box (so text never stretches).
 * Pointer hover shows the day's figures. The SVG is hidden from screen readers: the page gives
 * them the same numbers as a summary sentence and a table.
 */
@Component({
  selector: 'app-line-chart',
  template: `
    @if (plot(); as p) {
      <svg [attr.width]="p.width" [attr.height]="height" aria-hidden="true"
        (pointermove)="point($event)" (pointerdown)="point($event)" (pointerleave)="hover.set(null)">
        @for (tick of p.yTicks; track tick.value) {
          <line class="grid" [attr.x1]="pad.left" [attr.x2]="p.width - pad.right" [attr.y1]="tick.y" [attr.y2]="tick.y" />
          <text class="y" [attr.x]="pad.left - 8" [attr.y]="tick.y">{{ tick.label }}</text>
        }
        @for (tick of p.xTicks; track tick.x) {
          <text class="x" [attr.x]="tick.x" [attr.y]="height - 8">{{ tick.label }}</text>
        }
        <path class="line" [attr.d]="p.path" />
        @if (hovered(); as h) {
          <line class="cross" [attr.x1]="h.x" [attr.x2]="h.x" [attr.y1]="pad.top" [attr.y2]="height - pad.bottom" />
          <circle class="dot" [attr.cx]="h.x" [attr.cy]="h.y" r="5" />
        }
      </svg>
      @if (hovered(); as h) {
        <div class="tip" aria-hidden="true" [style.left.px]="h.x" [class.flip]="h.x > p.width / 2">
          <strong>{{ h.day }}</strong>
          <span>{{ h.sales }}</span>
          <span>{{ h.orders }}</span>
        </div>
      }
    }
  `,
  styles: `
    :host { position: relative; display: block; height: 240px; touch-action: pan-y; }
    svg { display: block; overflow: visible; }
    text { fill: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    .y { text-anchor: end; dominant-baseline: middle; }
    .x { text-anchor: middle; }
    .grid { stroke: var(--line); stroke-width: 1; }
    .line { fill: none; stroke: var(--ink); stroke-width: 3; stroke-linejoin: round; stroke-linecap: round; }
    .cross { stroke: var(--line2); stroke-width: 1; }
    .dot { fill: var(--mustard); stroke: var(--ink); stroke-width: 2; }
    .tip { position: absolute; top: 0; display: grid; gap: 2px; min-width: 150px; padding: 8px 12px;
      border: 1px solid var(--line2); border-radius: 14px; background: #fff; box-shadow: 0 4px 14px #1e1b161f;
      font-size: 0.9rem; font-variant-numeric: tabular-nums; pointer-events: none; transform: translateX(12px); }
    .tip.flip { transform: translateX(calc(-100% - 12px)); }
  `,
})
export class LineChart {
  readonly days = input.required<DailySale[]>();

  protected readonly height = HEIGHT;
  protected readonly pad = PAD;
  /** The box's width in pixels, once it is known. */
  private readonly width = signal(0);
  protected readonly hover = signal<number | null>(null);

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.width.set(host.clientWidth || 600);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => this.width.set(entry.contentRect.width));
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected readonly plot = computed(() => {
    const width = this.width();
    const days = this.days();
    if (!width || !days.length) return null;

    const plotWidth = width - PAD.left - PAD.right;
    const plotHeight = HEIGHT - PAD.top - PAD.bottom;
    const { top, ticks } = niceScale(Math.max(...days.map((d) => d.salesPiastres)));
    const step = days.length > 1 ? plotWidth / (days.length - 1) : 0;
    const x = (i: number) => PAD.left + (days.length > 1 ? i * step : plotWidth / 2);
    const y = (piastres: number) => PAD.top + plotHeight * (1 - piastres / top);

    const every = Math.max(1, Math.ceil((days.length * LABEL_WIDTH) / plotWidth));
    return {
      width,
      step,
      x,
      y,
      path: days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.salesPiastres).toFixed(1)}`).join(''),
      yTicks: ticks.map((value) => ({ value, y: y(value), label: egpShort(value) })),
      xTicks: days
        .map((d, i) => ({ i, x: x(i), label: dayLabel(d.day) }))
        .filter(({ i }) => i % every === 0),
    };
  });

  protected readonly hovered = computed(() => {
    const p = this.plot();
    const i = this.hover();
    const day = i === null ? undefined : this.days()[i];
    if (!p || !day) return null;
    return {
      x: p.x(i!),
      y: p.y(day.salesPiastres),
      day: longDayLabel(day.day),
      sales: egpText(day.salesPiastres),
      orders: `${countText(day.paidOrders)} paid ${day.paidOrders === 1 ? 'order' : 'orders'}`,
    };
  });

  /** The day nearest to the pointer. */
  protected point(event: PointerEvent): void {
    const p = this.plot();
    if (!p) return;
    const left = (event.currentTarget as SVGElement).getBoundingClientRect().left;
    const i = p.step ? Math.round((event.clientX - left - PAD.left) / p.step) : 0;
    this.hover.set(Math.min(Math.max(i, 0), this.days().length - 1));
  }
}
