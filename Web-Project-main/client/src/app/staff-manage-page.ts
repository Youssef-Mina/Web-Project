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
import { ManagerApi, StaffMember, StaffRole } from './manager-api';
import { SaveState } from './save-state';

// The server's limits (server/src/routes/managerStaff.js and models/User.js).
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE_LABELS: Record<StaffMember['role'], string> = {
  manager: 'Manager',
  kitchen: 'Kitchen',
  waiter: 'Waiter',
};

const passwordError = (password: string) =>
  password.length < 8 || password.length > 72 ? 'Use 8 to 72 characters.' : '';

/** Managers first, then everyone by name. */
const byRank = (a: StaffMember, b: StaffMember) =>
  Number(b.role === 'manager') - Number(a.role === 'manager') || a.name.localeCompare(b.name);

const EMPTY = { name: '', email: '', password: '', role: '' };

@Component({
  selector: 'app-staff-manage-page',
  templateUrl: './staff-manage-page.html',
  styleUrls: ['./manager-forms.css', './manager-list.css', './staff-manage-page.css'],
})
export class StaffManagePage implements OnInit {
  private readonly api = inject(ManagerApi);
  private readonly title = inject(Title);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly roleLabels = ROLE_LABELS;

  /** null until loaded. */
  protected readonly users = signal<StaffMember[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly changes = new SaveState();
  protected readonly done = signal('');
  protected readonly showPasswords = signal(false);

  /** The "add" form. */
  protected readonly form = signal(EMPTY);
  private readonly tried = signal(false);
  private readonly problems = computed(() => {
    const { name, email, password, role } = this.form();
    const length = name.trim().length;
    const address = email.trim();
    return {
      name: length < 2 || length > 80 ? 'Enter their name, 2 to 80 characters.' : '',
      email:
        address.length > 120 || !EMAIL_PATTERN.test(address)
          ? 'Enter an email address, such as name@example.com.'
          : '',
      password: passwordError(password),
      role: role ? '' : 'Choose a role.',
    };
  });
  protected readonly errors = computed(() =>
    this.tried() ? this.problems() : { name: '', email: '', password: '', role: '' },
  );

  protected readonly resettingId = signal('');
  protected readonly resetError = signal('');
  private readonly resetInput = viewChild<ElementRef<HTMLInputElement>>('resetInput');

  constructor() {
    effect(() => this.resetInput()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.title.setTitle('Staff');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const reply = await this.api.staff();
    if (reply.ok) this.users.set([...reply.data].sort(byRank));
    else this.loadError.set(reply.message);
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
      this.host.nativeElement.querySelector<HTMLElement>(`#staff-${invalid[0]}`)?.focus();
      return;
    }

    const { name, email, password, role } = this.form();
    const saved = await this.changes.run('add', () =>
      this.api.addStaff({
        name: name.trim(),
        email: email.trim(),
        password,
        role: role as StaffRole,
      }),
    );
    if (!saved) return;
    this.users.update((all) => [...(all ?? []), saved].sort(byRank));
    this.form.set(EMPTY);
    this.tried.set(false);
    this.done.set(`${saved.name} can now sign in with ${saved.email}.`);
  }

  protected async switchRole(user: StaffMember): Promise<void> {
    const role: StaffRole = user.role === 'kitchen' ? 'waiter' : 'kitchen';
    const saved = await this.change(user, { role });
    if (saved)
      this.done.set(`${saved.name} is now ${ROLE_LABELS[saved.role].toLowerCase()} staff.`);
  }

  protected async toggleActive(user: StaffMember): Promise<void> {
    const saved = await this.change(user, { active: !user.active });
    if (!saved) return;
    this.done.set(
      saved.active ? `${saved.name} can sign in again.` : `${saved.name} can no longer sign in.`,
    );
  }

  protected startReset(user: StaffMember): void {
    this.done.set('');
    this.resetError.set('');
    this.resettingId.set(user._id);
  }

  protected async resetPassword(event: Event, user: StaffMember, password: string): Promise<void> {
    event.preventDefault();
    this.resetError.set(passwordError(password));
    if (this.resetError()) return;

    const saved = await this.change(user, { password });
    if (!saved) return;
    this.resettingId.set('');
    this.done.set(`Password changed for ${saved.name}. Tell them the new one.`);
  }

  private async change(
    user: StaffMember,
    fields: Parameters<ManagerApi['updateStaff']>[1],
  ): Promise<StaffMember | null> {
    this.done.set('');
    const saved = await this.changes.run(user._id, () => this.api.updateStaff(user._id, fields));
    if (saved) {
      this.users.update((all) => all?.map((u) => (u._id === saved._id ? saved : u)) ?? all);
    }
    return saved;
  }
}
