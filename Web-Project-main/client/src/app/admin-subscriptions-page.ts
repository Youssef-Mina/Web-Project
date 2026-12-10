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
import {
  AdminApi,
  AdminSubscription,
  SUBSCRIPTION_LABELS,
  SubscriptionStatus,
  periodEndLabel,
} from './admin-api';
import { EgpPipe } from './egp.pipe';
import { SaveState } from './save-state';
import { BadgeTone, UiBadge, UiButton } from './ui';

// The server's limit (server/src/routes/admin.js): 1,000,000 EGP a month.
const MAX_PIASTRES = 100_000_000;
const PRICE_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

/** "70.5" -> 7050, using whole numbers only. null if it isn't a price the server takes. */
export function toPiastres(egp: string): number | null {
  const match = PRICE_PATTERN.exec(egp);
  if (!match) return null;
  const piastres = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return piastres <= MAX_PIASTRES ? piastres : null;
}

/** 7050 -> "70.50", for the price field. */
const toEgpText = (piastres: number) =>
  `${Math.trunc(piastres / 100)}.${String(piastres % 100).padStart(2, '0')}`;

/** "2027-01-31T14:30:00.000Z" -> "2027-01-31", for the date field. */
const dayOf = (iso: string) => iso.slice(0, 10);

const EMPTY = { plan: '', price: '', status: '', end: '' };

@Component({
  selector: 'app-admin-subscriptions-page',
  imports: [EgpPipe, UiBadge, UiButton],
  templateUrl: './admin-subscriptions-page.html',
  styleUrls: ['./manager-forms.css', './manager-list.css', './admin-common.css', './admin-subscriptions-page.css'],
})
export class AdminSubscriptionsPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly title = inject(Title);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly labels = SUBSCRIPTION_LABELS;
  protected readonly statuses = Object.keys(SUBSCRIPTION_LABELS) as SubscriptionStatus[];
  protected readonly day = periodEndLabel;
  protected readonly tones: Record<SubscriptionStatus, BadgeTone> = {
    trial: 'new',
    active: 'ok',
    past_due: 'warn',
    suspended: 'bad',
  };
  /** Sample plans, shown disabled until plans are built. */
  protected readonly samplePlans = [
    { name: 'Starter', price: '750', tables: 'Up to 10 tables', perks: ['QR menu and card payments', 'Kitchen and waiter screens', '1 manager account'] },
    { name: 'Growth', price: '1,500', tables: 'Up to 25 tables', perks: ['Everything in Starter', 'Arabic and English menu', 'Sales reports', '5 manager accounts'], featured: true },
    { name: 'Pro', price: '3,000', tables: 'Unlimited tables', perks: ['Everything in Growth', 'Several branches', 'Priority support'] },
  ];

  /** null until loaded. */
  protected readonly rows = signal<AdminSubscription[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly changes = new SaveState();
  protected readonly done = signal('');

  protected readonly editingId = signal('');
  protected readonly form = signal(EMPTY);
  private readonly tried = signal(false);
  private readonly problems = computed(() => {
    const { plan, price, end } = this.form();
    const length = plan.trim().length;
    return {
      plan: length < 2 || length > 40 ? 'Enter a plan name, 2 to 40 characters.' : '',
      price:
        toPiastres(price.trim()) === null
          ? 'Use a number like 1500 or 1500.50, with at most 2 decimals, up to 1,000,000.'
          : '',
      end: end ? '' : 'Choose the date the period ends.',
    };
  });
  protected readonly errors = computed(() => (this.tried() ? this.problems() : EMPTY));

  private readonly planInput = viewChild<ElementRef<HTMLInputElement>>('planInput');

  constructor() {
    effect(() => this.planInput()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.title.setTitle('Subscriptions');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const reply = await this.api.subscriptions();
    if (reply.ok)
      this.rows.set(reply.data); // the server's order: soonest period end first
    else this.loadError.set(reply.message);
  }

  protected name(row: AdminSubscription): string {
    return row.restaurant?.name ?? 'Deleted restaurant';
  }

  protected edit(row: AdminSubscription): void {
    this.done.set('');
    this.changes.error.set('');
    this.tried.set(false);
    this.form.set({
      plan: row.plan,
      price: toEgpText(row.pricePiastresPerMonth),
      status: row.status,
      end: dayOf(row.currentPeriodEnd),
    });
    this.editingId.set(row._id);
  }

  protected close(opener: HTMLButtonElement): void {
    this.editingId.set('');
    opener.focus(); // keyboard users carry on where they were
  }

  protected setField(field: keyof typeof EMPTY, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.form.update((form) => ({ ...form, [field]: value }));
  }

  protected async save(
    event: Event,
    row: AdminSubscription,
    opener: HTMLButtonElement,
  ): Promise<void> {
    event.preventDefault();
    if (this.changes.saving().has(row._id)) return;
    this.tried.set(true);
    this.done.set('');

    const invalid = Object.entries(this.problems()).find(([, message]) => message);
    if (invalid) {
      this.host.nativeElement.querySelector<HTMLElement>(`#sub-${invalid[0]}`)?.focus();
      return;
    }

    const { plan, price, status, end } = this.form();
    const saved = await this.changes.run(row._id, () =>
      this.api.updateSubscription(row._id, {
        plan: plan.trim(),
        pricePiastresPerMonth: toPiastres(price.trim())!,
        status: status as SubscriptionStatus,
        // An untouched date is left out, so its time of day isn't lost.
        ...(end !== dayOf(row.currentPeriodEnd) && { currentPeriodEnd: end }),
      }),
    );
    if (!saved) return;
    // The reply names the restaurant only by id, so keep the row's own copy of it.
    this.rows.update(
      (all) =>
        all?.map((r) =>
          r._id === saved._id
            ? { ...r, ...saved, restaurantId: r.restaurantId, restaurant: r.restaurant }
            : r,
        ) ?? all,
    );
    this.close(opener);
    this.done.set(`Saved the subscription of ${this.name(row)}.`);
  }
}
