import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { UiButton } from './ui';
import { passwordError } from './account-rules';
import { AuthService, HOME, Role } from './auth.service';

const ROLE_LABEL: Record<Role, string> = {
  platform_admin: 'Platform admin',
  manager: 'Manager',
  kitchen: 'Kitchen',
  waiter: 'Waiter',
};

/** /account — any logged-in staff member sees who they are and changes their own password. */
@Component({
  selector: 'app-account-page',
  imports: [RouterLink, UiButton],
  templateUrl: './account-page.html',
  styleUrl: './account-page.css',
})
export class AccountPage implements OnInit {
  private readonly title = inject(Title);
  protected readonly auth = inject(AuthService);

  protected readonly home = computed(() => {
    const user = this.auth.user();
    return user ? HOME[user.role] : '/login';
  });
  protected readonly roleLabel = computed(() => {
    const user = this.auth.user();
    return user ? ROLE_LABEL[user.role] : '';
  });

  readonly saving = signal(false);
  readonly error = signal('');
  readonly done = signal(false);

  ngOnInit(): void {
    this.title.setTitle('My account');
  }

  async submit(event: Event, form: HTMLFormElement): Promise<void> {
    event.preventDefault();
    if (this.saving()) return;
    const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
    const current = field('current');
    const next = field('next');

    this.done.set(false);
    if (!current) return this.error.set('Enter your current password.');
    const tooShortOrLong = passwordError(next);
    if (tooShortOrLong) return this.error.set(`New password: ${tooShortOrLong}`);
    if (next !== field('confirm')) return this.error.set('The two new passwords are not the same.');
    if (next === current) return this.error.set('The new password must be different from the current one.');

    this.saving.set(true);
    this.error.set('');
    const result = await this.auth.changePassword(current, next);
    this.saving.set(false);

    if (result.ok) {
      form.reset();
      this.done.set(true);
    } else {
      this.error.set(result.message);
    }
  }
}
