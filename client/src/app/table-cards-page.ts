import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { AuthService } from './auth.service';
import { ManagerApi, ManagerTable } from './manager-api';
import { tableLabel } from './table-label';
import { byNumber } from './tables-page';

const PER_PAGE = 4;

/** One 70 × 100 mm Qflip sticker per active table, four to an A4 page. Outside the side menu, so only the stickers print. */
@Component({
  selector: 'app-table-cards-page',
  imports: [RouterLink],
  templateUrl: './table-cards-page.html',
  styleUrls: ['./manager-forms.css', './table-cards-page.css'],
})
export class TableCardsPage implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly api = inject(ManagerApi);
  private readonly title = inject(Title);
  protected readonly label = tableLabel;

  /** null until loaded. */
  protected readonly tables = signal<ManagerTable[] | null>(null);
  protected readonly loadError = signal('');
  protected readonly imageFailed = signal(false);
  /** Tables whose QR image has arrived. */
  private readonly loaded = signal<ReadonlySet<string>>(new Set());

  /** The stickers in groups that fill one A4 page each. */
  protected readonly pages = computed(() => {
    const tables = this.tables() ?? [];
    const pages: ManagerTable[][] = [];
    for (let i = 0; i < tables.length; i += PER_PAGE) pages.push(tables.slice(i, i + PER_PAGE));
    return pages;
  });

  /** Printing earlier would leave empty squares on paper. */
  protected readonly ready = computed(() => {
    const tables = this.tables();
    return !!tables?.length && tables.every((t) => this.loaded().has(t._id));
  });

  ngOnInit(): void {
    this.title.setTitle('Table cards'); // also the suggested PDF file name
    this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    this.imageFailed.set(false);
    this.loaded.set(new Set());
    this.tables.set(null);
    const reply = await this.api.tables();
    if (reply.ok) this.tables.set(reply.data.filter((t) => t.active).sort(byNumber));
    else this.loadError.set(reply.message);
  }

  protected imageLoaded(table: ManagerTable): void {
    this.loaded.update((ids) => new Set(ids).add(table._id));
  }

  protected print(): void {
    window.print();
  }
}
