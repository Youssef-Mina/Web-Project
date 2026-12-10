import { Component, input, model } from '@angular/core';

let nextId = 0;

@Component({
  selector: 'ui-input',
  template: `
    <label [for]="id">{{ label() }}</label>
    <input [id]="id" [type]="type()" [placeholder]="placeholder()" [value]="value()" [attr.autocomplete]="autocomplete()"
      [attr.aria-invalid]="error() ? 'true' : null" [attr.aria-describedby]="error() ? id + '-err' : null"
      (input)="value.set($any($event.target).value)" />
    @if (error()) { <p class="err" [id]="id + '-err'" role="alert">{{ error() }}</p> }
  `,
  styles: `
    :host { display: block; }
    label { display: block; margin-bottom: 6px; font-weight: 600; color: var(--ink); }
    input { width: 100%; box-sizing: border-box; min-height: 56px; padding: 0 16px; border: 2px solid var(--line2);
      border-radius: 16px; background: var(--white); color: var(--ink); font: inherit; font-size: 1rem; }
    input::placeholder { color: var(--muted); }
    input:focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; border-color: var(--ink); }
    input[aria-invalid='true'] { border-color: var(--bad-fg); }
    .err { margin: 6px 0 0; color: var(--bad-fg); font-weight: 600; }
  `,
})
export class UiInput {
  protected readonly id = `ui-input-${nextId++}`;
  readonly label = input.required<string>();
  readonly type = input('text');
  readonly placeholder = input('');
  readonly autocomplete = input<string | null>(null);
  readonly error = input('');
  readonly value = model('');
}
