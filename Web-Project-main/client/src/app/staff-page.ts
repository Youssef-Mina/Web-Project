import { Component, OnInit, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';

// Placeholder for the kitchen, waiter, manager and admin screens (built in M5 and M6).
@Component({
  selector: 'app-staff-page',
  template: `
    <header>
      <span class="venue">{{ auth.restaurantName() ?? 'All restaurants' }}</span>
      <button type="button" [disabled]="leaving()" (click)="logout()">Logout</button>
    </header>
    <main>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
      <h1>{{ heading() }}</h1>
      <p>This screen is not built yet.</p>
    </main>
  `,
  styles: `
    header { display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 12px 20px; border-bottom: 1px solid var(--line); }
    .venue { font-family: var(--serif); font-weight: 600; font-size: 1.1rem; }
    button { flex: none; min-height: 44px; padding: 0 18px; border: 1px solid var(--line-strong);
      border-radius: 999px; background: #fff; color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; }
    button:disabled { opacity: 0.6; cursor: wait; }
    main { max-width: 640px; margin: 0 auto; padding: 32px 20px; }
    h1 { margin: 0 0 8px; font-family: var(--serif); font-size: 1.8rem; line-height: 1.2; }
    p { margin: 0; color: var(--quiet); }
    .error { margin-bottom: 16px; padding: 12px 16px; border-radius: 10px; background: var(--sand); color: var(--sold-out); }
  `,
})
export class StaffPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly heading = input(''); // from the route's data
  readonly leaving = signal(false);
  readonly error = signal('');

  ngOnInit(): void {
    // The session may have ended since it was last checked: a 401 here shows the login page.
    this.auth.apiFetch('/api/auth/me').catch(() => {});
  }

  async logout(): Promise<void> {
    this.leaving.set(true);
    this.error.set('');
    if (await this.auth.logout()) await this.router.navigateByUrl('/login');
    else this.error.set('Could not log out. Check your connection and try again.');
    this.leaving.set(false);
  }
}
