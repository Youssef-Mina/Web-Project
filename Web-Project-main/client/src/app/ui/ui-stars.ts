import { Component, computed, input } from '@angular/core';

/** Label read by screen readers: "4 out of 5 stars" (decimals kept, e.g. "4.3 out of 5 stars"). */
export function starsLabel(value: number): string {
  return `${value} out of 5 ${value === 1 ? 'star' : 'stars'}`;
}

/** How many of the 5 stars are filled: the value rounded to a whole star, kept between 0 and 5. */
export function filledStars(value: number): number {
  return Math.min(5, Math.max(0, Math.round(value)));
}

/** Five stars: filled ones mustard with an ink outline, empty ones light grey. One label for the whole row. */
@Component({
  selector: 'ui-stars',
  host: { role: 'img', '[attr.aria-label]': 'label()' },
  template: `
    @for (on of slots(); track $index) {
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" [class.on]="on">
        <path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" />
      </svg>
    }
  `,
  styles: `
    :host { display: inline-flex; flex: none; gap: 2px; vertical-align: middle; }
    svg { width: 1em; height: 1em; fill: #D6D3CD; stroke: #D6D3CD; stroke-width: 1.5; stroke-linejoin: round; }
    svg.on { fill: var(--mustard); stroke: var(--ink); }
  `,
})
export class UiStars {
  /** 1–5 for one rating, or an average such as 4.3. */
  readonly value = input.required<number>();
  protected readonly label = computed(() => starsLabel(this.value()));
  protected readonly slots = computed(() => {
    const filled = filledStars(this.value());
    return [0, 1, 2, 3, 4].map((i) => i < filled);
  });
}
