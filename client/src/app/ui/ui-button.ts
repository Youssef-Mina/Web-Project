import { Component, input } from '@angular/core';

/** <button ui-button> or <a ui-button>. variant: primary (ink + mustard), secondary, ghost. */
@Component({
  selector: 'button[ui-button], a[ui-button]',
  template: '<ng-content />',
  host: { class: 'ui-btn', '[class.secondary]': "variant() === 'secondary'", '[class.ghost]': "variant() === 'ghost'" },
  styles: `
    :host { display: inline-flex; align-items: center; justify-content: center; gap: 8px; box-sizing: border-box;
      min-height: 64px; padding: 0 28px; border: 2px solid transparent; border-radius: var(--radius-btn);
      background: var(--ink); color: var(--mustard); font: inherit; font-size: 1.05rem; font-weight: 600;
      text-decoration: none; cursor: pointer; touch-action: manipulation; max-width: 100%; }
    :host(.secondary) { background: var(--mustard); border-color: var(--ink); color: var(--ink); }
    :host(.ghost) { background: transparent; color: var(--ink); }
    :host(.ghost:hover) { background: var(--mustard-light); }
    :host([disabled]), :host(:disabled) { opacity: 0.55; cursor: not-allowed; }
    :host(:focus-visible) { outline: 3px solid var(--ink); outline-offset: 3px; }
  `,
})
export class UiButton {
  readonly variant = input<'primary' | 'secondary' | 'ghost'>('primary');
}
