import { Component, input } from '@angular/core';

// Placeholder for the Tables & QR and Staff screens (later M6 steps).
@Component({
  selector: 'app-coming-soon-page',
  template: `<h1>{{ heading() }}</h1><p>This screen is not built yet.</p>`,
  styles: `
    h1 { margin: 0 0 8px; font-family: var(--serif); font-size: 1.8rem; line-height: 1.2; }
    p { margin: 0; color: var(--quiet); }
  `,
})
export class ComingSoonPage {
  readonly heading = input(''); // from the route's data
}
