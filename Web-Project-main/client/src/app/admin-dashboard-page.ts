import { Component, OnInit, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { AdminApi, AdminPayment, periodEndLabel } from './admin-api';
import { EgpPipe } from './egp.pipe';

/** The platform admin's landing page: what needs attention, starting with refunds owed. */
@Component({
  selector: 'app-admin-dashboard-page',
  imports: [EgpPipe],
  templateUrl: './admin-dashboard-page.html',
  styleUrls: ['./manager-list.css', './admin-dashboard-page.css'],
})
export class AdminDashboardPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly title = inject(Title);

  protected readonly day = periodEndLabel;
  /** null until loaded. */
  protected readonly count = signal<number | null>(null);
  protected readonly payments = signal<AdminPayment[] | null>(null);
  protected readonly loadError = signal('');
  /** The "Needs refund" filter: on by default, off shows recent successful payments. */
  protected readonly needsRefundOnly = signal(true);

  ngOnInit(): void {
    this.title.setTitle('Dashboard');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    this.payments.set(null);
    const [count, payments] = await Promise.all([
      this.api.needsRefundCount(),
      this.api.payments(this.needsRefundOnly()),
    ]);
    if (count.ok) this.count.set(count.data);
    if (payments.ok) this.payments.set(payments.data);
    const failed = [count, payments].find((reply) => !reply.ok);
    if (failed && !failed.ok) this.loadError.set(failed.message);
  }

  protected setFilter(needsRefundOnly: boolean): void {
    if (this.needsRefundOnly() === needsRefundOnly) return;
    this.needsRefundOnly.set(needsRefundOnly);
    this.load();
  }
}
