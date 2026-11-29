import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, HOME } from './auth.service';

@Component({
  selector: 'app-login-page',
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly sending = signal(false);
  readonly error = signal('');

  async submit(event: Event, email: string, password: string): Promise<void> {
    event.preventDefault();
    if (this.sending()) return;

    if (!email.trim() || !password) {
      this.error.set('Enter your email and password.');
      return;
    }

    this.sending.set(true);
    this.error.set('');
    const result = await this.auth.login(email.trim(), password);

    if (result.ok) await this.router.navigateByUrl(HOME[result.user.role]);
    else this.error.set(result.message);
    this.sending.set(false);
  }
}
