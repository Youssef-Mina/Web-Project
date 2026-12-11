import { Component, input, model } from '@angular/core';

@Component({
  selector: 'ui-stepper',
  template: `
    <button type="button" (click)="change(-1)" [disabled]="value() <= min()" [attr.aria-label]="'Decrease ' + label()">−</button>
    <output aria-live="polite">{{ value() }}</output>
    <button type="button" (click)="change(1)" [disabled]="value() >= max()" [attr.aria-label]="'Increase ' + label()">+</button>
  `,
  styles: `
    :host { display: inline-flex; align-items: center; gap: 4px; padding: 4px; border-radius: 999px; background: var(--mustard-light); }
    button { width: 44px; height: 44px; border: 0; border-radius: 50%; background: var(--ink); color: var(--mustard);
      font: inherit; font-size: 1.4rem; font-weight: 600; line-height: 1; cursor: pointer; touch-action: manipulation; }
    button:disabled { opacity: 0.4; cursor: not-allowed; }
    button:focus-visible { outline: 3px solid var(--ink); outline-offset: 2px; }
    output { min-width: 2.2ch; text-align: center; font-weight: 800; color: var(--ink); }
  `,
})
export class UiStepper {
  readonly value = model(1);
  readonly min = input(0);
  readonly max = input(99);
  readonly label = input('quantity');
  protected change(by: number): void {
    this.value.set(Math.min(this.max(), Math.max(this.min(), this.value() + by)));
  }
}
