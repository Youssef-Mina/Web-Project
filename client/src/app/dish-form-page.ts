import { Component, ElementRef, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { photoProblem, sizedImage } from './image-url';
import { ManagerApi, ManagerCategory } from './manager-api';
import { UiCard } from './ui';

// The server's limits (server/src/routes/manager.js and services/money.js).
const NAME_MAX = 80;
const DESCRIPTION_MAX = 300;
const MAX_PRICE_EGP = 100_000;
const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/;

function priceError(price: string): string {
  if (!price) return 'Enter a price in EGP.';
  if (!PRICE_PATTERN.test(price)) return 'Use a number like 70 or 70.50, with at most 2 decimals.';
  return Number(price) > MAX_PRICE_EGP ? 'The price can’t be more than 100,000 EGP.' : '';
}

/** Add a dish (/r/menu/dishes/new) or edit one (/r/menu/dishes/:dishId). */
@Component({
  selector: 'app-dish-form-page',
  imports: [RouterLink, UiCard],
  templateUrl: './dish-form-page.html',
  styleUrls: ['./manager-forms.css', './dish-form-page.css'],
})
export class DishFormPage implements OnInit, OnDestroy {
  readonly dishId = input<string>();

  private readonly api = inject(ManagerApi);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** null until the form can be shown. */
  protected readonly categories = signal<ManagerCategory[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly notFound = signal(false);
  protected readonly saveError = signal('');
  protected readonly sending = signal(false);
  /** Messages appear after the first try to save, then follow the typing. */
  private readonly tried = signal(false);

  protected readonly name = signal('');
  protected readonly description = signal('');
  protected readonly categoryId = signal('');
  protected readonly price = signal('');

  // Photo: `savedPhoto` is on the server; `chosen` is a new file waiting to be saved
  // (a new dish has no id yet, so its photo goes up right after the dish is created).
  protected readonly savedPhoto = signal('');
  protected readonly chosen = signal<File | null>(null);
  protected readonly chosenPreview = signal('');
  protected readonly photoError = signal('');
  protected readonly photoBusy = signal(false);
  protected readonly preview = computed(
    () => this.chosenPreview() || (this.savedPhoto() ? sizedImage(this.savedPhoto(), 240) : ''),
  );

  private readonly problems = computed(() => {
    const name = this.name().trim();
    return {
      name: !name
        ? 'Enter a name.'
        : name.length > NAME_MAX
          ? `Use ${NAME_MAX} characters or fewer.`
          : '',
      description:
        this.description().trim().length > DESCRIPTION_MAX
          ? `Use ${DESCRIPTION_MAX} characters or fewer.`
          : '',
      category: this.categoryId() ? '' : 'Choose a category.',
      price: priceError(this.price().trim()),
    };
  });

  protected readonly errors = computed(() =>
    this.tried() ? this.problems() : { name: '', description: '', category: '', price: '' },
  );

  ngOnInit(): void {
    this.title.setTitle(this.dishId() ? 'Edit dish' : 'Add dish');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const id = this.dishId();
    const [categories, dishes] = await Promise.all([
      this.api.categories(),
      id ? this.api.dishes() : null,
    ]);
    if (!categories.ok) return this.loadError.set(categories.message);

    if (dishes) {
      if (!dishes.ok) return this.loadError.set(dishes.message);
      const dish = dishes.data.find((d) => d._id === id);
      if (!dish) return this.notFound.set(true);
      this.name.set(dish.name);
      this.description.set(dish.description);
      this.categoryId.set(dish.categoryId);
      this.price.set((dish.pricePiastres / 100).toFixed(2));
      this.savedPhoto.set(dish.imageUrl ?? '');
    }
    this.categories.set(categories.data);
  }

  ngOnDestroy(): void {
    this.clearChosen();
  }

  private clearChosen(): void {
    if (this.chosenPreview()) URL.revokeObjectURL(this.chosenPreview());
    this.chosen.set(null);
    this.chosenPreview.set('');
  }

  /** Existing dish: uploads at once (replacing the old photo). New dish: kept for the save. */
  protected async pick(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // so choosing the same file again still fires
    if (!file) return;
    this.photoError.set('');
    const problem = photoProblem(file);
    if (problem) return this.photoError.set(problem);

    const id = this.dishId();
    if (!id) {
      this.clearChosen();
      this.chosen.set(file);
      this.chosenPreview.set(URL.createObjectURL(file));
      return;
    }
    this.photoBusy.set(true);
    const reply = await this.api.uploadPhoto(id, file);
    if (reply.ok) this.savedPhoto.set(reply.data.imageUrl ?? '');
    else this.photoError.set(reply.message);
    this.photoBusy.set(false);
  }

  protected async removePhoto(): Promise<void> {
    this.photoError.set('');
    const id = this.dishId();
    if (!id || !this.savedPhoto() || this.chosen()) return this.clearChosen();
    this.photoBusy.set(true);
    const reply = await this.api.removePhoto(id);
    if (reply.ok) this.savedPhoto.set('');
    else this.photoError.set(reply.message);
    this.photoBusy.set(false);
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.sending()) return;
    this.tried.set(true);
    this.saveError.set('');

    const invalid = Object.entries(this.problems()).find(([, message]) => message);
    if (invalid) {
      this.host.nativeElement.querySelector<HTMLElement>(`#dish-${invalid[0]}`)?.focus();
      return;
    }

    const fields = {
      name: this.name().trim(),
      description: this.description().trim(),
      categoryId: this.categoryId(),
      priceEgp: Number(this.price().trim()),
    };
    this.sending.set(true);
    const id = this.dishId();
    const reply = await (id ? this.api.updateDish(id, fields) : this.api.addDish(fields));
    if (reply.ok) {
      const file = this.chosen();
      if (!id && file) {
        // The dish exists now; if the photo fails, open it for editing so they can retry.
        const photo = await this.api.uploadPhoto(reply.data._id, file);
        if (!photo.ok) {
          this.sending.set(false);
          await this.router.navigateByUrl(`/r/menu/dishes/${reply.data._id}`);
          return;
        }
      }
      await this.router.navigateByUrl('/r/menu');
    } else this.saveError.set(reply.message);
    this.sending.set(false);
  }
}
