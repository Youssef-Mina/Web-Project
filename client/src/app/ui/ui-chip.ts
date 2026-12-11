import { Component, input } from '@angular/core';

/** A filter/category chip. Use as <button ui-chip [selected]="x">. */
@Component({
  selector: 'button[ui-chip]',
  template: '<ng-content />',
  host: { '[class.selected]': 'selected()', '[attr.aria-pressed]': 'selected()' },
  styles: `
    :host { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border: 1px solid var(--line2);
      border-radius: 999px; background: var(--white); color: var(--ink); font: inherit; font-weight: 600; cursor: pointer;
      touch-action: manipulation; white-space: nowrap; }
    :host(.selected) { background: var(--mustard); border-color: var(--ink); }
    :host(:focus-visible) { outline: 3px solid var(--ink); outline-offset: 2px; }
  `,
})
export class UiChip {
  readonly selected = input(false);
}
