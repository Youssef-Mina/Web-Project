import { Component, OnInit, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { MENU_LOADER } from './menu-page';
import { GENERIC_ERROR, TableMenu } from './menu-api';
import { QrInactive } from './qr-inactive';
import { isTableNumber, tableLabel } from './table-label';
import { UiButton } from './ui';

type State = { kind: 'loading' } | { kind: 'ready'; data: TableMenu } | { kind: 'error'; message: string };

/** First screen after scanning: where you are, which table, and one big button. */
@Component({
  selector: 'app-welcome-page',
  imports: [RouterLink, UiButton, QrInactive],
  template: `
    @let s = state();
    @if (s.kind === 'error') {
      <app-qr-inactive [title]="inactiveTitle(s.message)" [message]="s.message" (retry)="load()" />
    } @else {
      <main class="screen mustard" [attr.aria-busy]="s.kind === 'loading'">
        @if (s.kind === 'ready') {
          <div class="top">
            <span>{{ area(s.data) }}</span>
            @if (s.data.restaurant.orderingOpen) { <span>Open now</span> }
          </div>
          <h1 class="big name">{{ s.data.restaurant.name }}</h1>
          <div class="disc">
            @if (isNumber(s.data.table.number)) {
              <span class="your">Your table</span>
              <span class="num">{{ s.data.table.number }}</span>
            } @else {
              <span class="your">Your table</span>
              <span class="word">{{ s.data.table.number }}</span>
            }
          </div>
          <p class="lead">Order and pay from your seat. A waiter brings it to you.</p>
          <a ui-button class="cta" [routerLink]="['/t', qrToken(), 'menu']">Start order</a>
          <div class="foot">
            <button type="button" class="link" [attr.aria-expanded]="help()" (click)="help.set(!help())">
              Not {{ label(s.data.table.number) }}? Tell a waiter
            </button>
          </div>
          @if (help()) {
            <p class="help" role="status">Please ask any waiter. They will move your order to the right table.</p>
          }
        } @else {
          <h1 class="big name">Loading…</h1>
        }
      </main>
    }
  `,
  styleUrl: './guest-screen.css',
  styles: `
    .screen { gap: 18px; }
    .name { margin-top: 8px; font-size: clamp(3rem, 15vw, 3.8rem); }
    .disc { display: flex; flex-direction: column; align-items: center; justify-content: center; align-self: center; flex: none;
      width: 232px; height: 232px; margin: auto 0; border-radius: 50%; background: var(--mustard-light); }
    .your { font-weight: 700; font-size: 1.05rem; }
    .num { font-size: 8.5rem; font-weight: 800; line-height: 1; letter-spacing: -0.04em; }
    .word { font-size: 2.4rem; font-weight: 800; text-align: center; padding: 0 20px; overflow-wrap: anywhere; }
    .foot { display: flex; justify-content: flex-end; margin-top: -8px; }
    .help { margin: 0; font-size: 0.9rem; }
  `,
})
export class WelcomePage implements OnInit {
  readonly qrToken = input.required<string>();
  protected readonly state = signal<State>({ kind: 'loading' });
  protected readonly help = signal(false);
  protected readonly label = tableLabel;
  protected readonly isNumber = isTableNumber;
  private readonly loadMenu = inject(MENU_LOADER);
  private readonly title = inject(Title);

  ngOnInit(): void {
    this.load();
  }

  /** The API sends an area when the restaurant has one. */
  protected area(data: TableMenu): string {
    return (data.restaurant as { area?: string }).area ?? '';
  }

  protected inactiveTitle(message: string): string {
    return message === GENERIC_ERROR ? 'Menu unavailable' : /QR/i.test(message) ? "This QR code isn't active" : 'Menu unavailable';
  }

  protected async load(): Promise<void> {
    this.state.set({ kind: 'loading' });
    try {
      const data = await this.loadMenu(this.qrToken());
      this.title.setTitle(`${data.restaurant.name} · ${tableLabel(data.table.number)}`);
      this.state.set({ kind: 'ready', data });
    } catch (err) {
      this.title.setTitle('Menu unavailable');
      this.state.set({ kind: 'error', message: (err as Error).message });
    }
  }
}
