import { Component, OnInit, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { AdminApi, AdminPayment, periodEndLabel } from './admin-api';
import { EgpPipe } from './egp.pipe';
import { SaveState } from './save-state';

/** Successful payments that couldn't pay for their order: refund them in Paymob, then mark them here. */
@Component({
  selector: 'app-admin-refunds-page',
  imports: [EgpPipe],
  templateUrl: './admin-refunds-page.html',
  styleUrls: ['./manager-forms.css', './manager-list.css', './admin-refunds-page.css'],
})
export class AdminRefundsPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly title = inject(Title);

  protected readonly day = periodEndLabel;
  /** null until loaded. */
  protected readonly count = this.api.needsRefund;
  protected readonly payments = signal<AdminPayment[] | null>(null);
  protected readonly loadError = signal('');
  /** The "Needs refund" filter: on by default, off shows recent successful payments. */
  protected readonly needsRefundOnly = signal(true);

  protected readonly changes = new SaveState();
  protected readonly done = signal('');
  /** The payment whose "Mark refunded" note is open, and what is typed in it. */
  protected readonly markingId = signal('');
  protected readonly note = signal('');
  protected readonly noteError = signal('');

  ngOnInit(): void {
    this.title.setTitle('Refunds');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    this.payments.set(null);
    const [count, payments] = await Promise.all([
      this.api.needsRefundCount(),
      this.api.payments(this.needsRefundOnly()),
    ]);
    if (payments.ok) this.payments.set(payments.data);
    const failed = [count, payments].find((reply) => !reply.ok);
    if (failed && !failed.ok) this.loadError.set(failed.message);
  }

  protected setFilter(needsRefundOnly: boolean): void {
    if (this.needsRefundOnly() === needsRefundOnly) return;
    this.needsRefundOnly.set(needsRefundOnly);
    this.load();
  }

  protected open(row: AdminPayment): void {
    this.done.set('');
    this.changes.error.set('');
    this.noteError.set('');
    this.note.set('');
    this.markingId.set(row._id);
  }

  protected setNote(event: Event): void {
    this.note.set((event.target as HTMLInputElement).value);
  }

  protected async markRefunded(event: Event, row: AdminPayment): Promise<void> {
    event.preventDefault();
    if (this.changes.saving().has(row._id)) return;
    const note = this.note().trim();
    if (!note || note.length > 200) {
      this.noteError.set('Write a short note, up to 200 characters, such as the Paymob refund reference.');
      return;
    }
    this.noteError.set('');
    const saved = await this.changes.run(row._id, () => this.api.markRefunded(row._id, note));
    if (!saved) return;
    this.markingId.set('');
    this.done.set(`Marked order ${row.orderCode ?? ''} as refunded.`.replace('  ', ' '));
    // Off the "needs refund" list; on the recent list it stays, now refunded.
    this.payments.update((all) =>
      this.needsRefundOnly()
        ? (all?.filter((p) => p._id !== row._id) ?? all)
        : (all?.map((p) => (p._id === row._id ? saved : p)) ?? all),
    );
    this.api.needsRefundCount(); // the badge
  }
}
