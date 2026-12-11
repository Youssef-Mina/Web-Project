import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/** Mobile frame for every guest page: cream background, one column that is at most phone-wide. */
@Component({
  selector: 'app-guest-shell',
  imports: [RouterOutlet],
  template: '<div class="phone"><router-outlet /></div>',
  styles: `
    :host { display: block; min-height: 100vh; min-height: 100dvh; background: var(--cream); }
    .phone { width: 100%; max-width: 480px; min-height: 100vh; min-height: 100dvh; margin: 0 auto; overflow-x: clip; }
    @media (min-width: 600px) { .phone { box-shadow: 0 0 0 1px var(--line); background: var(--cream); } }
  `,
})
export class GuestShell {}
