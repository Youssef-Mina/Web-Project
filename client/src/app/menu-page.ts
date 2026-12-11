import {
  Component,
  InjectionToken,
  Injector,
  OnInit,
  afterNextRender,
  inject,
  input,
  signal,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { DishIcon } from './dish-icon';
import { QrInactive } from './qr-inactive';
import { UiBadge, UiChip } from './ui';
import { CartService } from './cart.service';
import { EgpPipe } from './egp.pipe';
import { GENERIC_ERROR, MenuItem, TableMenu, fetchMenu } from './menu-api';
import { STATUS_LABELS, SavedOrder, fetchOrder, forgetOrder, savedOrder } from './order-api';
import { sizedImage, sizedSrcset } from './image-url';
import { tableLabel } from './table-label';

// The loader is injectable so tests can swap in a fake one.
export const MENU_LOADER = new InjectionToken<(qrToken: string) => Promise<TableMenu>>('MENU_LOADER', {
  providedIn: 'root',
  factory: () => (qrToken: string) => fetchMenu(qrToken),
});

type MenuState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: TableMenu }
  | { kind: 'error'; message: string };

@Component({
  selector: 'app-menu-page',
  imports: [EgpPipe, RouterLink, DishIcon, QrInactive, UiBadge, UiChip],
  templateUrl: './menu-page.html',
  styleUrl: './menu-page.css',
})
export class MenuPage implements OnInit {
  /** From the URL /t/:qrToken (router input binding). */
  readonly qrToken = input.required<string>();

  protected readonly state = signal<MenuState>({ kind: 'loading' });
  protected readonly cart = inject(CartService);
  protected readonly label = tableLabel;
  protected readonly sized = sizedImage;
  protected readonly srcset = sizedSrcset;
  /** This table's latest order on this phone; status is '' until (or unless) the server answers. */
  protected readonly lastOrder = signal<(SavedOrder & { status: string }) | null>(null);

  /** Grid (2 columns) or list; remembered on this phone. */
  protected readonly view = signal<'grid' | 'list'>(readView());
  protected readonly activeCategory = signal('');
  private readonly loadMenu = inject(MENU_LOADER);
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);

  ngOnInit(): void {
    this.cart.open(this.qrToken());
    this.load();
    this.loadLastOrder();
  }

  private async loadLastOrder(): Promise<void> {
    const qrToken = this.qrToken();
    const saved = savedOrder(qrToken);
    if (!saved) return;
    this.lastOrder.set({ ...saved, status: '' });
    const result = await fetchOrder(saved.orderId, saved.trackingToken);
    if (result.kind === 'ok') {
      this.lastOrder.set({ ...saved, status: STATUS_LABELS[result.order.status] ?? '' });
    } else if (result.kind === 'not-found') {
      forgetOrder(qrToken);
      this.lastOrder.set(null);
    }
  }

  protected async load(): Promise<void> {
    this.state.set({ kind: 'loading' });
    try {
      const data = await this.loadMenu(this.qrToken());
      this.title.setTitle(`${data.restaurant.name} · ${tableLabel(data.table.number)}`);
      this.cart.setRestaurantInfo(data.restaurant.name, data.table.number);
      this.state.set({ kind: 'ready', data });
    } catch (err) {
      this.title.setTitle('Menu unavailable');
      this.state.set({ kind: 'error', message: (err as Error).message });
    }
  }

  protected add(item: MenuItem, button: EventTarget | null): void {
    const first = this.cart.quantityOf(item.id) === 0;
    const dish = (button as HTMLElement).closest('.dish');
    this.cart.add(item);
    // "Add" turns into the stepper: keyboard focus goes to its "+".
    if (first) this.focusIn(dish, '.stepper button:last-child');
  }

  protected removeOne(itemId: string, button: EventTarget | null): void {
    const quantity = this.cart.quantityOf(itemId) - 1;
    const dish = (button as HTMLElement).closest('.dish');
    this.cart.setQuantity(itemId, quantity);
    // The stepper turns back into "Add".
    if (quantity === 0) this.focusIn(dish, '.add');
  }

  private focusIn(dish: Element | null, selector: string): void {
    afterNextRender(() => dish?.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }

  protected toggleView(): void {
    const next = this.view() === 'grid' ? 'list' : 'grid';
    this.view.set(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage blocked: the choice lasts until the page closes.
    }
  }

  protected inactiveTitle(message: string): string {
    return message !== GENERIC_ERROR && /QR/i.test(message) ? "This QR code isn't active" : 'Menu unavailable';
  }

  protected jumpTo(categoryId: string): void {
    this.activeCategory.set(categoryId);
    document.getElementById(`cat-${categoryId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

const VIEW_KEY = 'menu-view';

function readView(): 'grid' | 'list' {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}
