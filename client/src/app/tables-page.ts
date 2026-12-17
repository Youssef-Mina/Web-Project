import { Component, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { AuthService } from './auth.service';
import { ManagerApi, ManagerTable } from './manager-api';
import { SaveState } from './save-state';
import { tableLabel } from './table-label';
import { UiBadge, UiButton, UiCard } from './ui';

const NUMBER_MAX = 10; // the server's limit

const numberError = (number: string) => {
  if (!number) return 'Enter a table number.';
  return number.length > NUMBER_MAX ? `Use ${NUMBER_MAX} characters or fewer.` : '';
};

/** "2" before "10", as the server sorts them. */
export const byNumber = (a: ManagerTable, b: ManagerTable) =>
  a.number.localeCompare(b.number, 'en', { numeric: true });

@Component({
  selector: 'app-tables-page',
  imports: [RouterLink, UiBadge, UiButton, UiCard],
  templateUrl: './tables-page.html',
  styleUrls: ['./manager-forms.css', './manager-list.css', './tables-page.css'],
})
export class TablesPage implements OnInit {
  private readonly api = inject(ManagerApi);
  protected readonly auth = inject(AuthService);
  private readonly title = inject(Title);
  protected readonly label = tableLabel;

  /** null until loaded. */
  protected readonly tables = signal<ManagerTable[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly changes = new SaveState();
  /** The table whose QR card is shown on the right; the first one until another is picked. */
  private readonly pickedId = signal('');
  protected readonly selected = computed(() => {
    const all = this.tables() ?? [];
    return all.find((t) => t._id === this.pickedId()) ?? all[0] ?? null;
  });
  protected readonly qrUrl = (table: ManagerTable) => this.api.qrImageUrl(table);

  protected select(table: ManagerTable): void {
    this.pickedId.set(table._id);
    this.renamingId.set('');
    this.confirmingId.set('');
  }
  /** What was just done that the manager should know about. */
  protected readonly done = signal('');

  protected readonly addError = signal('');
  protected readonly renamingId = signal('');
  protected readonly renameError = signal('');
  /** The table waiting for "yes, make a new QR code". */
  protected readonly confirmingId = signal('');

  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');
  private readonly cancelNewQr = viewChild<ElementRef<HTMLButtonElement>>('cancelNewQr');

  constructor() {
    effect(() => this.renameInput()?.nativeElement.select());
    // The safe answer gets the keyboard.
    effect(() => this.cancelNewQr()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.title.setTitle('Tables & QR');
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    const reply = await this.api.tables();
    if (reply.ok) this.tables.set([...reply.data].sort(byNumber));
    else this.loadError.set(reply.message);
  }

  protected async add(event: Event, input: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const number = input.value.trim();
    this.addError.set(numberError(number));
    if (this.addError()) return input.focus();

    this.done.set('');
    const saved = await this.changes.run('add', () => this.api.addTable(number));
    if (!saved) return;
    input.value = '';
    this.tables.update((all) => [...(all ?? []), saved].sort(byNumber));
  }

  protected startRename(table: ManagerTable): void {
    this.confirmingId.set('');
    this.renameError.set('');
    this.renamingId.set(table._id);
  }

  protected async rename(event: Event, table: ManagerTable, value: string): Promise<void> {
    event.preventDefault();
    const number = value.trim();
    this.renameError.set(numberError(number));
    if (this.renameError()) return;

    this.done.set('');
    const saved = await this.changes.run(table._id, () =>
      this.api.updateTable(table._id, { number }),
    );
    if (!saved) return;
    this.replace(saved);
    this.renamingId.set('');
    this.done.set(`${tableLabel(table.number)} is now ${tableLabel(saved.number)}. Print its new card.`);
  }

  protected async toggleActive(table: ManagerTable): Promise<void> {
    this.done.set('');
    this.confirmingId.set('');
    const saved = await this.changes.run(table._id, () =>
      this.api.updateTable(table._id, { active: !table.active }),
    );
    if (saved) this.replace(saved);
  }

  protected askForNewQr(table: ManagerTable): void {
    this.renamingId.set('');
    this.done.set('');
    this.confirmingId.set(table._id);
  }

  protected closeConfirm(opener: HTMLButtonElement): void {
    this.confirmingId.set('');
    opener.focus(); // keyboard users carry on where they were
  }

  protected async makeNewQr(table: ManagerTable): Promise<void> {
    const saved = await this.changes.run(table._id, () => this.api.newQrCode(table._id));
    if (!saved) return;
    this.replace(saved);
    this.confirmingId.set('');
    this.done.set(`${tableLabel(saved.number)} has a new QR code. Print its new card.`);
  }

  private replace(saved: ManagerTable): void {
    this.tables.update(
      (all) => all?.map((t) => (t._id === saved._id ? saved : t)).sort(byNumber) ?? all,
    );
  }
}
