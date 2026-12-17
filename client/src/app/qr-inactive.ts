import { Component, input, output } from '@angular/core';
import { UiButton } from './ui';

/** "This QR code isn't active" (or any other reason the menu can't open), with a way to try again. */
@Component({
  selector: 'app-qr-inactive',
  imports: [UiButton],
  template: `
    <main class="screen mustard">
      <div class="top"><span>{{ venue() }}</span></div>
      <div class="disc" aria-hidden="true">?</div>
      <div role="alert">
        <h1 class="big">{{ title() }}</h1>
        <p class="lead">{{ message() }}</p>
      </div>
      <div class="spacer"></div>
      <button ui-button class="cta retry" type="button" (click)="retry.emit()">Retry</button>
    </main>
  `,
  styleUrl: './guest-screen.css',
  styles: `
    .screen { gap: 20px; }
    .disc { display: grid; place-items: center; width: 126px; height: 126px; margin-top: 56px; border-radius: 50%;
      background: var(--mustard-light); font-size: 5rem; font-weight: 800; }
    .big { font-size: 2.2rem; line-height: 1.05; margin-bottom: 14px; }
  `,
})
export class QrInactive {
  readonly title = input("This QR code isn't active");
  readonly message = input.required<string>();
  readonly venue = input('');
  readonly retry = output<void>();
}
