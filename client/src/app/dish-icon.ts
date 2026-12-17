import { Component } from '@angular/core';

/** The picture for a dish that has no photo: a cup in ink line art. */
@Component({
  selector: 'app-dish-icon',
  template: `
    <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M22 8c-3 3 3 5 0 9M32 8c-3 3 3 5 0 9" />
      <path d="M12 26h34v10c0 8-6 14-14 14h-6c-8 0-14-6-14-14V26z" />
      <path d="M46 29h4a6 6 0 0 1 0 12h-5" />
    </svg>
  `,
  styles: `:host { display: block; color: var(--ink); } svg { display: block; width: 100%; height: 100%; }`,
})
export class DishIcon {}
