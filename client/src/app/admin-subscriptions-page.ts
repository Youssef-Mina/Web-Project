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
  Plan,
  PlanFields,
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
const EMPTY_PLAN = { name: '', price: '', maxTables: '', maxManagers: '', features: '' };

/** 150000 -> "1,500"; 150050 -> "1,500.50". The card shows "EGP a month" beside it. */
export function priceText(piastres: number): string {
  const whole = Math.trunc(piastres / 100);
  const cents = piastres % 100;
  const grouped = new Intl.NumberFormat('en-US').format(whole);
  return cents ? `${grouped}.${String(cents).padStart(2, '0')}` : grouped;
}

/** "" -> null (unlimited), "25" -> 25, anything else -> undefined (not valid). */
export function toLimit(text: string, max: number): number | null | undefined {
  const value = text.trim();
  if (!value) return null;
  if (!/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n >= 1 && n <= max ? n : undefined;
}

const MAX_TABLES = 1000;
const MAX_MANAGERS = 100;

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
  protected readonly priceText = priceText;
  protected readonly maxFeatures = 10;

  /** null until loaded. */
  protected readonly plans = signal<Plan[] | null>(null);
  /** The plan with the most restaurants gets the highlighted card. */
  protected readonly featuredId = computed(() => {
    const best = [...(this.plans() ?? [])].sort((a, b) => b.restaurantCount - a.restaurantCount)[0];
    return best && best.restaurantCount > 0 ? best._id : '';
  });

  // The plan form: '' = closed, 'new' = a new plan, otherwise the id of the plan being edited.
  protected readonly planEditing = signal('');
  protected readonly planForm = signal(EMPTY_PLAN);
  private readonly planTried = signal(false);
  private readonly planProblems = computed(() => {
    const f = this.planForm();
    const name = f.name.trim().length;
    const features = this.featureLines();
    return {
      name: name < 2 || name > 40 ? 'Enter a plan name, 2 to 40 characters.' : '',
      price: toPiastres(f.price.trim()) === null ? 'Use a number like 750 or 750.50, with at most 2 decimals.' : '',
      maxTables: toLimit(f.maxTables, MAX_TABLES) === undefined ? `Leave empty for unlimited, or a whole number from 1 to ${MAX_TABLES}.` : '',
      maxManagers: toLimit(f.maxManagers, MAX_MANAGERS) === undefined ? `Leave empty for unlimited, or a whole number from 1 to ${MAX_MANAGERS}.` : '',
      features:
        features.length > 10 ? 'At most 10 lines.' : features.some((line) => line.length > 80) ? 'Each line can be at most 80 characters.' : '',
    };
  });
  protected readonly planErrors = computed(() => (this.planTried() ? this.planProblems() : EMPTY_PLAN));

  private featureLines(): string[] {
    return this.planForm()
      .features.split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }

  protected readonly rows = signal<AdminSubscription[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly changes = new SaveState();
  protected readonly done = signal('');

  protected readonly editingId = signal('');
  protected readonly form = signal(EMPTY);
  private readonly tried = signal(false);
  private readonly problems = computed(() => {
    const { plan, price, end } = this.form();
    return {
      plan: plan ? '' : 'Choose a plan.',
      price:
        toPiastres(price.trim()) === null
          ? 'Use a number like 1500 or 1500.50, with at most 2 decimals, up to 1,000,000.'
          : '',
      end: end ? '' : 'Choose the date the period ends.',
    };
  });
  protected readonly errors = computed(() => (this.tried() ? this.problems() : EMPTY));

  private readonly planInput = viewChild<ElementRef<HTMLSelectElement>>('planInput');

  constructor() {
    effect(() => this.planInput()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.title.setTitle('Subscriptions');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const [subscriptions, plans] = await Promise.all([this.api.subscriptions(), this.api.plans()]);
    if (subscriptions.ok)
      this.rows.set(subscriptions.data); // the server's order: soonest period end first
    else this.loadError.set(subscriptions.message);
    if (plans.ok) this.plans.set(plans.data);
    else this.loadError.set(plans.message);
  }

  /** The "Up to 10 tables" line of a card. */
  protected tablesText(plan: Plan): string {
    return plan.maxTables === null ? 'Unlimited tables' : `Up to ${plan.maxTables} ${plan.maxTables === 1 ? 'table' : 'tables'}`;
  }

  protected managersText(plan: Plan): string {
    return plan.maxManagers === null
      ? 'Unlimited manager accounts'
      : `${plan.maxManagers} manager ${plan.maxManagers === 1 ? 'account' : 'accounts'}`;
  }

  protected newPlan(): void {
    this.done.set('');
    this.changes.error.set('');
    this.planTried.set(false);
    this.planForm.set(EMPTY_PLAN);
    this.planEditing.set('new');
  }

  protected editPlan(plan: Plan): void {
    this.done.set('');
    this.changes.error.set('');
    this.planTried.set(false);
    this.planForm.set({
      name: plan.name,
      price: toEgpText(plan.pricePiastresPerMonth),
      maxTables: plan.maxTables === null ? '' : String(plan.maxTables),
      maxManagers: plan.maxManagers === null ? '' : String(plan.maxManagers),
      features: plan.features.join('\n'),
    });
    this.planEditing.set(plan._id);
  }

  protected closePlan(): void {
    this.planEditing.set('');
  }

  protected setPlanField(field: keyof typeof EMPTY_PLAN, event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.planForm.update((form) => ({ ...form, [field]: value }));
  }

  protected async savePlan(event: Event): Promise<void> {
    event.preventDefault();
    const id = this.planEditing();
    if (!id || this.changes.saving().has('plan')) return;
    this.planTried.set(true);
    this.done.set('');

    const invalid = Object.entries(this.planProblems()).find(([, message]) => message);
    if (invalid) {
      this.host.nativeElement.querySelector<HTMLElement>(`#plan-${invalid[0]}`)?.focus();
      return;
    }
    const f = this.planForm();
    const fields: PlanFields = {
      name: f.name.trim(),
      pricePiastresPerMonth: toPiastres(f.price.trim())!,
      maxTables: toLimit(f.maxTables, MAX_TABLES)!,
      maxManagers: toLimit(f.maxManagers, MAX_MANAGERS)!,
      features: this.featureLines(),
    };
    const saved = await this.changes.run('plan', () =>
      id === 'new' ? this.api.addPlan(fields) : this.api.updatePlan(id, fields),
    );
    if (!saved) return;
    this.plans.update((all) =>
      id === 'new' ? [...(all ?? []), saved] : (all ?? []).map((p) => (p._id === saved._id ? saved : p)),
    );
    this.plans.update((all) => [...(all ?? [])].sort((a, b) => a.pricePiastresPerMonth - b.pricePiastresPerMonth));
    this.planEditing.set('');
    this.done.set(id === 'new' ? `Added the ${saved.name} plan.` : `Saved the ${saved.name} plan.`);
    if (id !== 'new') void this.load(); // a rename also shows on the subscriptions
  }

  protected name(row: AdminSubscription): string {
    return row.restaurant?.name ?? 'Deleted restaurant';
  }

  protected edit(row: AdminSubscription): void {
    this.done.set('');
    this.changes.error.set('');
    this.tried.set(false);
    this.form.set({
      plan: row.planId ?? '',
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

  /** Picking a plan fills in its price; the admin can still change it (a discount, a trial at 0). */
  protected pickPlan(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    const plan = this.plans()?.find((p) => p._id === id);
    this.form.update((form) => ({ ...form, plan: id, ...(plan && { price: toEgpText(plan.pricePiastresPerMonth) }) }));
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
        // Only a changed plan is sent (the server then also refuses a plan the restaurant has outgrown)
        ...(plan !== (row.planId ?? '') && { planId: plan }),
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
