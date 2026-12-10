import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './auth.service';

/** Frame of every manager page: the side menu (a top bar on phones) and the page itself. */
@Component({
  selector: 'app-manager-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './manager-shell.html',
  styleUrl: './manager-shell.css',
})
export class ManagerShell implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly menuLabel: string = 'Manager pages';
  /** Shown when the user belongs to no restaurant, or its name is unknown. */
  protected readonly fallbackName: string = 'Manager';
  protected readonly pages: { path: string; label: string; badge?: () => number | null }[] = [
    { path: '/r/overview', label: 'Overview' },
    { path: '/r/menu', label: 'Menu' },
    { path: '/r/orders', label: 'Orders' },
    { path: '/r/tables', label: 'Tables & QR' },
    { path: '/r/staff', label: 'Staff' },
  ];
  protected readonly leaving = signal(false);
  protected readonly error = signal('');

  ngOnInit(): void {
    // The session may have ended since it was last checked: a 401 here shows the login page.
    this.auth.apiFetch('/api/v1/auth/me').catch(() => {});
  }

  protected async logout(): Promise<void> {
    this.leaving.set(true);
    this.error.set('');
    if (await this.auth.logout()) await this.router.navigateByUrl('/login');
    else this.error.set('Could not log out. Check your connection and try again.');
    this.leaving.set(false);
  }
}
