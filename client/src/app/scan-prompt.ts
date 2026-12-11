import { Component } from '@angular/core';

@Component({
  selector: 'app-scan-prompt',
  template: `
    <main class="prompt">
      <h1>Scan the QR code on your table to see the menu.</h1>
    </main>
  `,
  styles: `
    .prompt { max-width: 420px; margin: 0 auto; padding: 96px 24px; }
    h1 { margin: 0; font-size: 2rem; line-height: 1.1; letter-spacing: -0.02em; }
  `,
})
export class ScanPrompt {}
