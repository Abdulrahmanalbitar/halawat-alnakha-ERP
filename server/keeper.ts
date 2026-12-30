import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { now } from './clock';
import type { Books } from './books';
import type { Store } from './store';
import { addDays } from '../src/lib/dates';

const DAILY = 30,
  MONTHLY = 12,
  /** Hour of the night at which the day's copy is taken. */
  NIGHT = '02:00';
const NAME = /^\d{4}-\d\d-\d\d\.db$/;

/** Keeps a copy of the company's file for each day, and remembers the few settings that belong to the server itself. */
export class Keeper {
  private folder: string;
  private store: Store;
  private books: Books;
  /** Why the last copy failed, when it did. */
  failed = '';

  constructor(data: string, store: Store, books: Books) {
    this.folder = join(data, 'backups');
    this.store = store;
    this.books = books;
    mkdirSync(this.folder, { recursive: true });
  }
  /** Whether those who approve money must have a code on their phone. */
  get codeForced() {
    return this.store.get('code-forced') === '1';
  }
  set codeForced(on: boolean) {
    this.store.set('code-forced', on ? '1' : '0');
  }

  copies() {
    return {
      failed: this.failed,
      files: this.files()
        .reverse()
        .map(f => ({ day: f.slice(0, 10), size: statSync(join(this.folder, f)).size })),
    };
  }
  private files() {
    return readdirSync(this.folder)
      .filter(f => NAME.test(f))
      .sort();
  }
  /** Takes the copy of the day when it is due. Called at the start and then every few minutes. */
  tick() {
    const [day, time] = now().split('T'),
      due = time >= NIGHT ? day : addDays(day, -1);
    if (!this.books.v || (this.files().at(-1) ?? '') >= `${due}.db`) return;
    try {
      this.copy(due);
      this.books.mark();
      this.books.check();
      this.failed = '';
    } catch (e) {
      this.failed = `${now()}: ${e instanceof Error ? e.message : e}`;
      console.error('Backup failed:', e);
    }
  }
  /** Written under another name first, and kept only after it was opened and read in full. */
  private copy(day: string) {
    const file = join(this.folder, `${day}.db`),
      draft = `${file}.part`;
    if (existsSync(draft)) rmSync(draft);
    this.store.copyTo(draft);
    const sql = new DatabaseSync(draft, { readOnly: true });
    try {
      const { state } = sql.prepare('SELECT integrity_check AS state FROM pragma_integrity_check').get() as { state: string },
        { n } = sql.prepare('SELECT count(*) AS n FROM ops').get() as { n: number };
      if (state !== 'ok' || n !== this.books.v) throw new Error(`النسخة غير سليمة (${state}، ${n} من ${this.books.v})`);
    } finally {
      sql.close();
    }
    renameSync(draft, file);
    this.prune();
  }
  /** The last month day by day, and before that the first copy of each month for a year. */
  private prune() {
    const files = this.files(),
      firsts = new Map<string, string>();
    for (const f of files) if (!firsts.has(f.slice(0, 7))) firsts.set(f.slice(0, 7), f);
    const keep = new Set([...files.slice(-DAILY), ...[...firsts.values()].slice(-MONTHLY)]);
    for (const f of files) if (!keep.has(f)) rmSync(join(this.folder, f));
  }
  /** Moves the present books into a file of their own and starts empty ones. The people who may enter stay. */
  putAside() {
    const file = `old-${now().replace('T', '-').replace(':', '')}.db`;
    this.store.copyTo(join(this.folder, file));
    this.store.emptyLog();
    this.books.open();
    return file;
  }
}
