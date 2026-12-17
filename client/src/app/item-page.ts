import { Component, OnInit, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { CartService, MAX_QTY } from './cart.service';
import { DishIcon } from './dish-icon';
import { EgpPipe } from './egp.pipe';
import { sizedImage, sizedSrcset } from './image-url';
import { MenuItem, TableMenu } from './menu-api';
import { MENU_LOADER } from './menu-page';
import { QrInactive } from './qr-inactive';
import { UiButton, UiStepper } from './ui';

const NOTE_MAX = 200; // same limit as the order note on the server

type State = { kind: 'loading' } | { kind: 'ready'; data: TableMenu; item: MenuItem; similar: MenuItem | null } | { kind: 'missing' } | { kind: 'error'; message: string };

/** One dish: photo or icon, price, description, a note for the kitchen, quantity, Add to order. */
@Component({
  selector: 'app-item-page',
  imports: [EgpPipe, RouterLink, DishIcon, QrInactive, UiButton, UiStepper],
  template: `
    @let s = state();
    @if (s.kind === 'error') {
      <app-qr-inactive title="Menu unavailable" [message]="s.message" (retry)="load()" />
    } @else if (s.kind === 'missing') {
      <main class="screen cream">
        <div class="top"><a class="back" [routerLink]="['/t', qrToken(), 'menu']" aria-label="Back to menu">&#8592;</a></div>
        <h1 class="big small">We couldn't find this dish</h1>
        <a ui-button class="cta" [routerLink]="['/t', qrToken(), 'menu']">Back to menu</a>
      </main>
    } @else if (s.kind === 'ready') {
      @let item = s.item;
      @let open = s.data.restaurant.orderingOpen;
      @if (!item.isAvailable) {
        <main class="screen mustard">
          <div class="top"><a class="back" [routerLink]="['/t', qrToken(), 'menu']" aria-label="Back to menu">&#8592;</a></div>
          <div class="disc sold">
            <app-dish-icon class="ico" />
            <span class="stamp">Sold out today</span>
          </div>
          <h1 class="big dim">{{ item.name }}</h1>
          <p class="lead">This dish ran out. Pick something else from the menu.</p>
          @if (s.similar; as other) {
            <a class="try" [routerLink]="['/t', qrToken(), 'item', other.id]">
              <span>Try instead<b>{{ other.name }}, {{ other.pricePiastres | egp }}</b></span>
              <span class="plus" aria-hidden="true">&#8594;</span>
            </a>
          }
          <div class="spacer"></div>
          <button ui-button class="cta" type="button" disabled>Not available right now</button>
        </main>
      } @else {
        <main class="item">
          <div class="hero">
            <a class="back" [routerLink]="['/t', qrToken(), 'menu']" aria-label="Back to menu">&#8592;</a>
            @if (item.imageUrl) {
              <img class="photo" [src]="sized(item.imageUrl, 780)" [attr.srcset]="srcset(item.imageUrl, 780)" alt="" />
            } @else {
              <app-dish-icon class="ico big-ico" />
            }
          </div>
          <div class="sheet">
            <div class="head">
              <h1>{{ item.name }}</h1>
              <span class="price">{{ item.pricePiastres | egp }}</span>
            </div>
            @if (item.description) { <p class="desc">{{ item.description }}</p> }
            @if (open) {
              <label class="note-label" for="item-note">Note for the kitchen</label>
              <input id="item-note" class="note" type="text" maxlength="100" placeholder="e.g. extra hot" [value]="note()" (input)="note.set($any($event.target).value)" />
            } @else {
              <p class="desc" role="status">Ordering is unavailable right now.</p>
            }
          </div>
          @if (open) {
            <div class="bar">
              <ui-stepper [(value)]="quantity" [min]="1" [max]="maxQty" [label]="item.name" />
              <button ui-button class="add-btn" type="button" (click)="addToOrder(item)">
                Add to order <span>{{ item.pricePiastres * quantity() | egp }}</span>
              </button>
            </div>
          }
        </main>
      }
    } @else {
      <main class="screen mustard" aria-busy="true"><h1 class="big">Loading…</h1></main>
    }
  `,
  styleUrl: './guest-screen.css',
  styles: `
    .small { font-size: 1.8rem; margin: 40px 0 20px; }
    .disc.sold { position: relative; display: grid; place-items: center; align-self: center; width: 200px; height: 200px; margin: 24px 0 8px;
      border-radius: 50%; background: var(--mustard-light); }
    .sold .ico { width: 90px; height: 90px; opacity: 0.55; }
    .stamp { position: absolute; padding: 6px 14px; border-radius: 6px; background: var(--ink); color: var(--mustard); font-weight: 800;
      transform: rotate(-8deg); white-space: nowrap; }
    .dim { color: var(--warn-fg); margin-top: 12px; }
    .try { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 20px 0; padding: 12px 16px;
      border-radius: 18px; background: var(--mustard-light); color: var(--ink); text-decoration: none; }
    .try > span:first-child { display: flex; flex-direction: column; font-size: 0.78rem; } .try b { font-size: 0.95rem; }
    .plus { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--ink); color: var(--mustard); font-size: 1.2rem; }

    .item { display: flex; flex-direction: column; min-height: 100dvh; background: var(--cream); }
    .hero { position: relative; display: grid; place-items: center; height: 280px; padding: 20px; background: var(--mustard); overflow: hidden; }
    .hero .back { position: absolute; top: 20px; left: 20px; z-index: 1; }
    .big-ico { width: 120px; height: 120px; }
    .photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .sheet { flex: 1; padding: 20px 22px; }
    .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
    h1 { margin: 0; font-size: 1.7rem; font-weight: 800; letter-spacing: -0.02em; overflow-wrap: anywhere; }
    .price { font-weight: 700; white-space: nowrap; }
    .desc { margin: 6px 0 22px; color: var(--muted); line-height: 1.4; }
    .note-label { display: block; margin-bottom: 8px; font-size: 0.85rem; font-weight: 700; }
    .note { width: 100%; min-height: 52px; padding: 0 16px; border: 2px solid var(--line2); border-radius: 16px; background: var(--white); font: inherit; }
    .bar { position: sticky; bottom: 0; display: flex; align-items: center; gap: 12px; padding: 14px 22px calc(14px + env(safe-area-inset-bottom));
      border-top: 1px solid var(--line); background: var(--cream); }
    .add-btn { flex: 1; white-space: nowrap; justify-content: space-between; min-height: 56px; padding: 0 20px; font-size: 0.95rem; }
  `,
})
export class ItemPage implements OnInit {
  readonly qrToken = input.required<string>();
  readonly itemId = input.required<string>();

  protected readonly state = signal<State>({ kind: 'loading' });
  protected readonly quantity = signal(1);
  protected readonly note = signal('');
  protected readonly maxQty = MAX_QTY;
  protected readonly sized = sizedImage;
  protected readonly srcset = sizedSrcset;

  private readonly cart = inject(CartService);
  private readonly loadMenu = inject(MENU_LOADER);
  private readonly router = inject(Router);
  private readonly title = inject(Title);

  ngOnInit(): void {
    this.load();
  }

  protected async load(): Promise<void> {
    this.cart.open(this.qrToken());
    this.state.set({ kind: 'loading' });
    try {
      const data = await this.loadMenu(this.qrToken());
      this.cart.setRestaurantInfo(data.restaurant.name, data.table.number);
      const category = data.menu.find((c) => c.items.some((i) => i.id === this.itemId()));
      const item = category?.items.find((i) => i.id === this.itemId());
      if (!category || !item) {
        this.state.set({ kind: 'missing' });
        return;
      }
      this.title.setTitle(item.name);
      const similar = category.items.find((i) => i.isAvailable && i.id !== item.id) ?? null;
      this.state.set({ kind: 'ready', data, item, similar });
    } catch (err) {
      this.state.set({ kind: 'error', message: (err as Error).message });
    }
  }

  protected addToOrder(item: MenuItem): void {
    const have = this.cart.quantityOf(item.id);
    this.cart.add(item);
    this.cart.setQuantity(item.id, Math.min(MAX_QTY, have + this.quantity()));
    const note = this.note().trim();
    if (note) {
      // The server takes one note per order, so a dish's note is added to it with the dish's name.
      const joined = [this.cart.orderNote(), `${item.name}: ${note}`].filter(Boolean).join('; ');
      this.cart.setOrderNote(joined.slice(0, NOTE_MAX));
    }
    this.router.navigate(['/t', this.qrToken(), 'menu']);
  }
}
