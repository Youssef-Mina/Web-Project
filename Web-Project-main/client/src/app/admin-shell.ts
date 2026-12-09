import { Component, inject } from '@angular/core';
import { AdminApi } from './admin-api';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ManagerShell } from './manager-shell';

/** The manager's side menu, with the platform admin's pages. */
@Component({
  selector: 'app-admin-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './manager-shell.html',
  styleUrl: './manager-shell.css',
})
export class AdminShell extends ManagerShell {
  protected override readonly menuLabel = 'Admin pages';
  protected override readonly fallbackName = 'Platform admin';
  protected override readonly pages = [
    { path: '/admin/dashboard', label: 'Dashboard' },
    { path: '/admin/orders', label: 'Orders' },
    { path: '/admin/restaurants', label: 'Restaurants' },
    { path: '/admin/subscriptions', label: 'Subscriptions' },
    { path: '/admin/refunds', label: 'Refunds', badge: () => this.api.needsRefund() },
  ];
  private readonly api = inject(AdminApi);

  override ngOnInit(): void {
    super.ngOnInit();
    this.api.needsRefundCount(); // the badge on "Refunds"
  }
}
