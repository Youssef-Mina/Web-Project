import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { EgpPipe } from './egp.pipe';
import { ManagerApi, ManagerCategory, ManagerDish, Reply } from './manager-api';

const NAME_MAX = 50;
const MAX_SORT_ORDER = 10_000; // the server's limit

const nameError = (name: string) => {
  if (!name) return 'Enter a category name.';
  return name.length > NAME_MAX ? `Use ${NAME_MAX} characters or fewer.` : '';
};

/** The same order as the guest menu: sortOrder, then name. */
const byOrder = (a: { sortOrder: number; name: string }, b: { sortOrder: number; name: string }) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

@Component({
  selector: 'app-menu-manage-page',
  imports: [EgpPipe, RouterLink],
  templateUrl: './menu-manage-page.html',
  styleUrls: ['./manager-forms.css', './menu-manage-page.css'],
})
export class MenuManagePage implements OnInit {
  private readonly api = inject(ManagerApi);
  private readonly title = inject(Title);
  private readonly injector = inject(Injector);

  /** null until loaded. */
  protected readonly categories = signal<ManagerCategory[] | null>(null);
  private readonly dishes = signal<ManagerDish[]>([]);
  protected readonly loadError = signal('');
  /** Why the last change was not saved. */
  protected readonly saveError = signal('');
  /** What is being saved: "categories", "<dishId>:available" or "<dishId>:active". */
  protected readonly saving = signal<ReadonlySet<string>>(new Set());

  protected readonly addError = signal('');
  protected readonly editingId = signal('');
  protected readonly renameError = signal('');
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');

  /** Dishes grouped the way their categories are ordered. */
  protected readonly rows = computed(() => {
    const dishes = [...this.dishes()].sort(byOrder);
    return (this.categories() ?? []).flatMap((category) =>
      dishes.filter((d) => d.categoryId === category._id).map((dish) => ({ dish, category })),
    );
  });

  constructor() {
    effect(() => this.renameInput()?.nativeElement.select());
  }

  ngOnInit(): void {
    this.title.setTitle('Menu');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const [categories, dishes] = await Promise.all([this.api.categories(), this.api.dishes()]);
    if (!categories.ok) return this.loadError.set(categories.message);
    if (!dishes.ok) return this.loadError.set(dishes.message);
    this.dishes.set(dishes.data);
    this.categories.set([...categories.data].sort(byOrder));
  }

  protected async addCategory(event: Event, input: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const name = input.value.trim();
    this.addError.set(nameError(name));
    if (this.addError()) return input.focus();

    const last = Math.max(-1, ...(this.categories() ?? []).map((c) => c.sortOrder));
    const saved = await this.run('categories', () =>
      this.api.addCategory(name, Math.min(last + 1, MAX_SORT_ORDER)),
    );
    if (!saved) return;
    input.value = '';
    this.categories.update((all) => [...(all ?? []), saved].sort(byOrder));
  }

  protected startRename(category: ManagerCategory): void {
    this.renameError.set('');
    this.editingId.set(category._id);
  }

  protected async rename(event: Event, category: ManagerCategory, value: string): Promise<void> {
    event.preventDefault();
    const name = value.trim();
    this.renameError.set(nameError(name));
    if (this.renameError()) return;

    const saved = await this.run('categories', () =>
      this.api.updateCategory(category._id, { name }),
    );
    if (!saved) return;
    this.replaceCategory(saved);
    this.editingId.set('');
  }

  protected async toggleHidden(category: ManagerCategory): Promise<void> {
    const saved = await this.run('categories', () =>
      this.api.updateCategory(category._id, { active: !category.active }),
    );
    if (saved) this.replaceCategory(saved);
  }

  /** Swaps a category with its neighbour and saves every position that changed. */
  protected async move(index: number, step: -1 | 1, button: EventTarget | null): Promise<void> {
    const list = [...(this.categories() ?? [])];
    const target = index + step;
    if (this.saving().has('categories') || !list[target]) return;
    [list[index], list[target]] = [list[target], list[index]];
    const changed = list.map((c, i) => ({ c, i })).filter(({ c, i }) => c.sortOrder !== i);

    this.categories.set(list); // show it at once
    const saved = await this.run('categories', async (): Promise<Reply<true>> => {
      for (const { c, i } of changed) {
        const reply = await this.api.updateCategory(c._id, { sortOrder: i });
        if (!reply.ok) return reply;
      }
      return { ok: true, data: true };
    });

    if (saved) {
      this.categories.set(list.map((c, i) => ({ ...c, sortOrder: i })));
      // Moving the row takes keyboard focus with it; give it back.
      afterNextRender(() => (button as HTMLElement | null)?.focus(), { injector: this.injector });
    } else {
      await this.load(); // some positions may have been saved: show what the server has
    }
  }

  protected async toggleAvailable(dish: ManagerDish): Promise<void> {
    const saved = await this.run(`${dish._id}:available`, () =>
      this.api.setAvailable(dish._id, !dish.isAvailable),
    );
    // Only this switch's field: the other one may have been saved meanwhile.
    if (saved) this.patchDish(dish._id, { isAvailable: saved.isAvailable });
  }

  protected async toggleOnMenu(dish: ManagerDish): Promise<void> {
    const saved = await this.run(`${dish._id}:active`, () =>
      this.api.updateDish(dish._id, { active: !dish.active }),
    );
    if (saved) this.patchDish(dish._id, { active: saved.active });
  }

  /** Runs one change at a time per key. null = not saved (the reason is shown) or already saving. */
  private async run<T>(key: string, change: () => Promise<Reply<T>>): Promise<T | null> {
    if (this.saving().has(key)) return null;
    this.saving.update((keys) => new Set(keys).add(key));
    this.saveError.set('');
    const reply = await change();
    this.saving.update((keys) => new Set([...keys].filter((k) => k !== key)));
    if (reply.ok) return reply.data;
    this.saveError.set(reply.message);
    return null;
  }

  private replaceCategory(saved: ManagerCategory): void {
    this.categories.update((all) => all?.map((c) => (c._id === saved._id ? saved : c)) ?? all);
  }

  private patchDish(id: string, change: Partial<ManagerDish>): void {
    this.dishes.update((all) => all.map((d) => (d._id === id ? { ...d, ...change } : d)));
  }
}
