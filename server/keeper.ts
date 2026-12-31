import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { now } from './clock';
import type { Books } from './books';
import { closeParcel } from './parcel';
import { readable } from './secrets';
import type { Store } from './store';
import { addDays } from '../src/lib/dates';

const DAILY = 30,
  MONTHLY = 12,
  /** Hour of the night at which the day's copy is taken. */
  NIGHT = '02:00',
  /** Days without a copy anywhere else than on the server, after which the manager is reminded. */
  WEEK = 7,
  /** The same for a copy in his own hands: the closed ones often lie with the company that keeps the server too. */
  MONTH = 31;
const NAME = /^\d{4}-\d\d-\d\d\.db$/,
  OUTSIDE = /^halawat-\d{4}-\d\d-\d\d\.hn$/,
  nameOf = (day: string) => `halawat-${day}.hn`;

/** Keeps a copy of the company's file for each day, and remembers the few settings that belong to the server itself. */
export class Keeper {
  private folder: string;
  /** A folder that is not on this machine, or an address that takes a file, as whoever installed the server has set it. */
  private set?: string;
  private store: Store;
  private books: Books;
  private sending = false;
  /** When an address that refused the copy is tried again. */
  private next = 0;
  /** Why the last copy failed, when it did, and the last one that should have gone outside. */
  failed = '';
  lost = '';

  constructor(data: string, store: Store, books: Books, set?: string) {
    this.folder = join(data, 'backups');
    this.set = set;
    this.store = store;
    this.books = books;
    mkdirSync(this.folder, { recursive: true });
    // From the first day on, so that every copy holds it and a server that starts from one goes on with the same key
    if (!store.get('copy-key')) store.set('copy-key', `${readable()}-${readable()}`);
  }
  /** Whether those who approve money must have a code on their phone. */
  get codeForced() {
    return this.store.get('code-forced') === '1';
  }
  set codeForced(on: boolean) {
    this.store.set('code-forced', on ? '1' : '0');
  }

  /** Where the closed copies go. The manager can name an address, such as the link for writing into a bucket. */
  private get outside() {
    return this.set || this.store.get('copies') || undefined;
  }
  copies() {
    const { outside, set } = this;
    return {
      failed: this.failed,
      files: this.files()
        .reverse()
        .map(f => ({ day: f.slice(0, 10), size: statSync(join(this.folder, f)).size })),
      /** The last copy that is not on the server, by hand or by itself. */
      away: this.store.get('away'),
      outside: outside ? { failed: this.lost, host: URL.parse(outside)?.host || undefined } : undefined,
      /** Whoever installed the server has chosen the place, so it is not the manager's to change. */
      fixed: !!set,
    };
  }
  /** From now on the closed copies go to this address. The last one goes at once, and an address that does not take it is not kept. */
  async place(address: string) {
    if (address) {
      if (!this.files().length) this.copy(now().slice(0, 10));
      const last = this.files().at(-1)!,
        day = last.slice(0, 10);
      await this.put(join(this.folder, last), nameOf(day), address, 25_000);
      this.store.set('sent', nameOf(day));
      this.store.set('away', day);
    }
    this.store.set('copies', address);
    this.lost = '';
    this.next = 0;
  }
  /** Remembers that the manager has a copy on a device of his own. */
  taken() {
    const day = now().slice(0, 10);
    this.store.set('away', day);
    this.store.set('hand', day);
  }
  /** Whether it is time for the manager to take a copy. */
  get due() {
    const { began } = this.books,
      old = (which: string, days: number) => (this.store.get(which) ?? began!) < addDays(now().slice(0, 10), -days);
    return !!began && (old('away', WEEK) || old('hand', MONTH));
  }
  /** What the copies outside are closed with. Without it nobody opens them, so it has to be on paper somewhere. */
  get key() {
    return this.store.get('copy-key')!;
  }
  private files() {
    return readdirSync(this.folder)
      .filter(f => NAME.test(f))
      .sort();
  }
  /** Takes the copy of the day when it is due, and brings it outside. Called at the start and then every few minutes. */
  tick() {
    const [day, time] = now().split('T'),
      due = time >= NIGHT ? day : addDays(day, -1);
    if (this.books.v && (this.files().at(-1) ?? '') < `${due}.db`) this.night(due);
    return this.send();
  }
  private night(due: string) {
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
  /** Brings the last copy outside, closed with the key. What did not work is tried again. */
  private async send() {
    const last = this.files().at(-1),
      { outside } = this;
    if (!outside || !last || this.sending) return;
    const file = join(this.folder, last),
      day = last.slice(0, 10),
      name = nameOf(day);
    this.sending = true;
    try {
      const went = await (/^https?:/.test(outside) ? this.upload(file, name, outside) : this.lay(file, name, outside));
      if (went) this.store.set('away', day);
      if (went !== undefined) this.lost = '';
    } catch (e) {
      if (!this.lost) console.error('The copy did not get outside:', e);
      this.lost = `${now()}: ${e instanceof Error ? e.message : e}`;
    }
    this.sending = false;
  }
  /** Into a folder. A disk that was not there is looked for each time. */
  private async lay(file: string, name: string, folder: string) {
    const there = () =>
      readdirSync(folder)
        .filter(f => OUTSIDE.test(f))
        .sort();
    if (there().includes(name)) return false;
    await closeParcel(file, join(folder, name), this.key);
    for (const f of there().slice(0, -DAILY)) rmSync(join(folder, f));
    return true;
  }
  /**
   * To an address, once an hour until it works. The server may only write there, so whoever breaks in cannot take the older copies
   * away.
   */
  private async upload(file: string, name: string, address: string) {
    if (this.store.get('sent') === name) return false;
    if (Date.now() < this.next) return;
    this.next = Date.now() + 3600_000;
    await this.put(file, name, address);
    this.next = 0;
    this.store.set('sent', name);
    return true;
  }
  private async put(file: string, name: string, address: string, patience = 15 * 60_000) {
    const parcel = `${file}.${randomUUID()}.hn`,
      to = new URL(address);
    to.pathname = `${to.pathname.replace(/\/+$/, '')}/${name}`;
    try {
      await closeParcel(file, parcel, this.key);
      const r = await fetch(to, {
        method: 'PUT',
        body: readFileSync(parcel),
        redirect: 'error',
        signal: AbortSignal.timeout(patience),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } finally {
      rmSync(parcel, { force: true });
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
