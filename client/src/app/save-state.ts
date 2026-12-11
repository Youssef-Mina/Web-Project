import { signal } from '@angular/core';
import { Reply } from './manager-api';

/** What a manager page is saving, and why the last change was not saved. */
export class SaveState {
  readonly saving = signal<ReadonlySet<string>>(new Set());
  readonly error = signal('');

  /** Runs one change at a time per key. null = not saved (see error) or already saving. */
  async run<T>(key: string, change: () => Promise<Reply<T>>): Promise<T | null> {
    if (this.saving().has(key)) return null;
    this.saving.update((keys) => new Set(keys).add(key));
    this.error.set('');
    const reply = await change();
    this.saving.update((keys) => new Set([...keys].filter((k) => k !== key)));
    if (reply.ok) return reply.data;
    this.error.set(reply.message);
    return null;
  }
}
