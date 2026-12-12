import { Component } from '@angular/core';

@Component({
  selector: 'ui-card',
  template: '<ng-content />',
  styles: `:host { display: block; padding: 20px; border: 1px solid var(--line); border-radius: var(--radius-card);
    background: var(--white); color: var(--ink); }`,
})
export class UiCard {}
