import { Component, input } from '@angular/core';

@Component({
  selector: 'ui-empty-state',
  template: `
    <div class="disc" aria-hidden="true"></div>
    <h2>{{ title() }}</h2>
    @if (text()) { <p>{{ text() }}</p> }
    <ng-content />
  `,
  styles: `
    :host { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px 20px; text-align: center; }
    .disc { width: 96px; height: 96px; border-radius: 50%; background: var(--mustard-light); }
    h2 { margin: 0; font-size: 1.4rem; font-weight: 800; color: var(--ink); }
    p { margin: 0; max-width: 32ch; color: var(--muted); }
  `,
})
export class UiEmptyState {
  readonly title = input.required<string>();
  readonly text = input('');
}
