import {
  Component,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { EMAIL_PATTERN, passwordError } from './account-rules';
import { AdminApi, AdminRestaurant, AdminUser } from './admin-api';
import { Role } from './auth.service';
import { SaveState } from './save-state';

const ROLE_LABELS: Record<Role, string> = {
  platform_admin: 'Platform admin',
  manager: 'Manager',
  kitchen: 'Kitchen',
  waiter: 'Waiter',
};

/** Managers first, then everyone by name. */
const byRank = (a: AdminUser, b: AdminUser) =>
  Number(b.role === 'manager') - Number(a.role === 'manager') || a.name.localeCompare(b.name);

const EMPTY = { name: '', email: '', password: '' };

/** One restaurant's accounts: add a manager, reset a password, deactivate. */
@Component({
  selector: 'app-admin-accounts',
  templateUrl: './admin-accounts.html',
  styleUrls: ['./manager-forms.css', './manager-list.css', './admin-accounts.css'],
})
export class AdminAccounts implements OnInit {
  readonly restaurant = input.required<AdminRestaurant>();

  private readonly api = inject(AdminApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly roleLabels = ROLE_LABELS;

  /** null until loaded. */
  protected readonly users = signal<AdminUser[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly changes = new SaveState();
  protected readonly done = signal('');
  protected readonly showPasswords = signal(false);

  /** The "add a manager" form. */
  protected readonly form = signal(EMPTY);
  private readonly tried = signal(false);
  private readonly problems = computed(() => {
    const { name, email, password } = this.form();
    const length = name.trim().length;
    const address = email.trim();
    return {
      name: length < 2 || length > 80 ? 'Enter their name, 2 to 80 characters.' : '',
      email:
        address.length > 120 || !EMAIL_PATTERN.test(address)
          ? 'Enter an email address, such as name@example.com.'
          : '',
      password: passwordError(password),
    };
  });
  protected readonly errors = computed(() => (this.tried() ? this.problems() : EMPTY));

  protected readonly resettingId = signal('');
  protected readonly resetError = signal('');
  private readonly resetInput = viewChild<ElementRef<HTMLInputElement>>('resetInput');

  constructor() {
    effect(() => this.resetInput()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const reply = await this.api.users(this.restaurant()._id);
    if (reply.ok) this.users.set([...reply.data].sort(byRank));
    else this.loadError.set(reply.message);
  }

  protected setField(field: keyof typeof EMPTY, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.form.update((form) => ({ ...form, [field]: value }));
  }

  protected async addManager(event: Event): Promise<void> {
    event.preventDefault();
    if (this.changes.saving().has('add')) return;
    this.tried.set(true);
    this.done.set('');

    const invalid = Object.entries(this.problems()).find(([, message]) => message);
    if (invalid) {
      this.host.nativeElement.querySelector<HTMLElement>(`#manager-${invalid[0]}`)?.focus();
      return;
    }

    const { name, email, password } = this.form();
    const saved = await this.changes.run('add', () =>
      this.api.addManager(this.restaurant()._id, {
        name: name.trim(),
        email: email.trim(),
        password,
      }),
    );
    if (!saved) return;
    this.users.update((all) => [...(all ?? []), saved].sort(byRank));
    this.form.set(EMPTY);
    this.tried.set(false);
    this.done.set(
      `${saved.name} can now sign in with ${saved.email}. Give them the temporary password.`,
    );
  }

  protected async toggleActive(user: AdminUser): Promise<void> {
    const saved = await this.change(user, { active: !user.active });
    if (!saved) return;
    this.done.set(
      saved.active ? `${saved.name} can sign in again.` : `${saved.name} can no longer sign in.`,
    );
  }

  protected startReset(user: AdminUser): void {
    this.done.set('');
    this.resetError.set('');
    this.resettingId.set(user._id);
  }

  protected async resetPassword(event: Event, user: AdminUser, password: string): Promise<void> {
    event.preventDefault();
    this.resetError.set(passwordError(password));
    if (this.resetError()) return;

    const saved = await this.change(user, { password });
    if (!saved) return;
    this.resettingId.set('');
    this.done.set(`Password changed for ${saved.name}. Tell them the new one.`);
  }

  private async change(
    user: AdminUser,
    fields: Parameters<AdminApi['updateUser']>[1],
  ): Promise<AdminUser | null> {
    this.done.set('');
    const saved = await this.changes.run(user._id, () => this.api.updateUser(user._id, fields));
    if (saved) {
      this.users.update((all) => all?.map((u) => (u._id === saved._id ? saved : u)) ?? all);
    }
    return saved;
  }
}
