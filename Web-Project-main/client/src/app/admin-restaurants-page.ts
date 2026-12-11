import {
  Component,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { AdminAccounts } from './admin-accounts';
import { AdminApi, AdminRestaurant, SUBSCRIPTION_LABELS, periodEndLabel } from './admin-api';
import { AuthService } from './auth.service';
import { downloadCsv, exportParams } from './csv-download';
import { SaveState } from './save-state';
import { BadgeTone, UiBadge, UiButton, UiChip } from './ui';

// The server's limits (server/src/routes/admin.js and models/Restaurant.js).
const SLUG_PATTERN = /^[a-z0-9-]+$/;

const byName = (a: AdminRestaurant, b: AdminRestaurant) => a.name.localeCompare(b.name);

const EMPTY = { name: '', slug: '' };

export type ShownStatus = 'Live' | 'Past due' | 'Paused' | 'Suspended';
type Filter = 'all' | ShownStatus;
export const FILTERS: Filter[] = ['all', 'Live', 'Past due', 'Paused', 'Suspended'];

/** What the list shows: the platform's suspension first, then the subscription. */
export function shownStatus(r: AdminRestaurant): ShownStatus {
  if (r.status === 'suspended') return 'Suspended';
  if (r.subscription?.status === 'suspended') return 'Paused';
  if (r.subscription?.status === 'past_due') return 'Past due';
  return 'Live';
}
const TONES: Record<ShownStatus, BadgeTone> = { Live: 'ok', 'Past due': 'warn', Paused: 'done', Suspended: 'bad' };

@Component({
  selector: 'app-admin-restaurants-page',
  imports: [AdminAccounts, UiBadge, UiButton, UiChip],
  templateUrl: './admin-restaurants-page.html',
  styleUrls: ['./manager-forms.css', './manager-list.css', './admin-common.css', './admin-restaurants-page.css'],
})
export class AdminRestaurantsPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly title = inject(Title);
  private readonly auth = inject(AuthService);
  protected readonly exporting = signal(false);
  protected readonly exportMessage = signal('');

  /** The restaurants the list shows: same status filter and search. */
  protected async exportCsv(): Promise<void> {
    this.exporting.set(true);
    this.exportMessage.set('');
    const status = this.filter();
    const query = exportParams({ status: status === 'all' ? '' : status, q: this.search().trim() });
    const result = await downloadCsv(this.auth, `/api/v1/admin/restaurants/export.csv${query}`, 'restaurants.csv');
    if (!result.ok) this.exportMessage.set(result.message);
    this.exporting.set(false);
  }
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** null until loaded. */
  protected readonly restaurants = signal<AdminRestaurant[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly changes = new SaveState();
  protected readonly done = signal('');

  protected readonly filters = FILTERS;
  protected readonly filter = signal<Filter>('all');
  protected readonly search = signal('');
  protected readonly shown = shownStatus;
  protected readonly tone = (r: AdminRestaurant) => TONES[shownStatus(r)];
  protected readonly renews = (r: AdminRestaurant) =>
    r.subscription ? periodEndLabel(r.subscription.currentPeriodEnd) : '—';

  protected readonly counts = computed(() => {
    const counts: Record<Filter, number> = { all: 0, Live: 0, 'Past due': 0, Paused: 0, Suspended: 0 };
    for (const r of this.restaurants() ?? []) {
      counts.all++;
      counts[shownStatus(r)]++;
    }
    return counts;
  });
  protected readonly visible = computed(() => {
    const term = this.search().trim().toLowerCase();
    const filter = this.filter();
    return (this.restaurants() ?? []).filter(
      (r) =>
        (filter === 'all' || shownStatus(r) === filter) &&
        (!term || r.name.toLowerCase().includes(term) || r.slug.includes(term)),
    );
  });

  /** The "add" form. */
  protected readonly form = signal(EMPTY);
  private readonly tried = signal(false);
  private readonly problems = computed(() => {
    const name = this.form().name.trim();
    const slug = this.form().slug.trim().toLowerCase();
    return {
      name: name.length < 2 || name.length > 80 ? 'Enter a name, 2 to 80 characters.' : '',
      slug:
        slug.length > 60 || !SLUG_PATTERN.test(slug)
          ? 'Use only a-z, 0-9 and -, up to 60 characters.'
          : '',
    };
  });
  protected readonly errors = computed(() => (this.tried() ? this.problems() : EMPTY));

  /** The restaurant whose accounts are open. */
  protected readonly openId = signal('');
  /** The restaurant waiting for "yes, suspend" or "yes, reactivate". */
  protected readonly confirmingId = signal('');
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');

  constructor() {
    // The safe answer gets the keyboard.
    effect(() => this.cancelButton()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.title.setTitle('Restaurants');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const reply = await this.api.restaurants();
    if (reply.ok) this.restaurants.set([...reply.data].sort(byName));
    else this.loadError.set(reply.message);
  }

  protected subscriptionLine({ subscription }: AdminRestaurant): string {
    if (!subscription) return 'No subscription';
    const { status, plan, currentPeriodEnd } = subscription;
    const until = periodEndLabel(currentPeriodEnd);
    return `Subscription: ${SUBSCRIPTION_LABELS[status]}, ${plan} plan, until ${until}`;
  }

  protected setField(field: keyof typeof EMPTY, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.form.update((form) => ({ ...form, [field]: value }));
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    if (this.changes.saving().has('add')) return;
    this.tried.set(true);
    this.done.set('');

    const invalid = Object.entries(this.problems()).find(([, message]) => message);
    if (invalid) {
      this.host.nativeElement.querySelector<HTMLElement>(`#restaurant-${invalid[0]}`)?.focus();
      return;
    }

    const { name, slug } = this.form();
    const saved = await this.changes.run('add', () =>
      this.api.addRestaurant({ name: name.trim(), slug: slug.trim().toLowerCase() }),
    );
    if (!saved) return;
    this.restaurants.update((all) => [...(all ?? []), saved].sort(byName));
    this.form.set(EMPTY);
    this.tried.set(false);
    this.done.set(`${saved.name} added on a trial. Open its accounts to add a manager.`);
  }

  protected askToConfirm(restaurant: AdminRestaurant): void {
    this.done.set('');
    this.confirmingId.set(restaurant._id);
  }

  protected closeConfirm(opener: HTMLButtonElement): void {
    this.confirmingId.set('');
    opener.focus(); // keyboard users carry on where they were
  }

  protected async toggleStatus(
    restaurant: AdminRestaurant,
    opener: HTMLButtonElement,
  ): Promise<void> {
    const status = restaurant.status === 'active' ? 'suspended' : 'active';
    this.done.set('');
    const saved = await this.changes.run(restaurant._id, () =>
      this.api.setRestaurantStatus(restaurant._id, status),
    );
    if (!saved) return;
    this.restaurants.update((all) => all?.map((r) => (r._id === saved._id ? saved : r)) ?? all);
    this.closeConfirm(opener);
    this.done.set(
      saved.status === 'suspended'
        ? `${saved.name} is suspended.`
        : `${saved.name} is active again.`,
    );
  }

  protected toggleAccounts(restaurant: AdminRestaurant): void {
    this.openId.update((id) => (id === restaurant._id ? '' : restaurant._id));
  }
}
