import type { DB, Invoice, JournalEntry, Quote, Role, SalesOrder, Voucher } from '../src/data/types';
import { lensFor, NONE, shown, through } from '../src/lib/access';
import { OWN_ONLY, scopeOf, scopeText } from '../src/lib/own';

/** In a list, from `at` on, the records `was` made room for `now`. */
interface Swap {
  key: string;
  at: number;
  was: unknown[];
  now: unknown[];
}
/** Anything that is not a list of records, such as the company's details. */
interface Turn {
  key: string;
  was: unknown;
  now: unknown;
}
export type Found = Swap | Turn;

/** Rebuilt from the chart of accounts, or filled in, at the other end. */
const LEFT_OUT = new Set(['accountIndex', 'me']);
type Same = (a: any, b: any) => boolean;
/** The same once written down: a field without a value is a field that is not there. */
const same: Same = (a, b) => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a !== a && b !== b;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  for (const k in a) if (!same(a[k], b[k])) return false;
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false;
  return true;
};
/**
 * The lists that grow every day, with the only places in which an old record of them changes. To compare the rest of it as well
 * after every entry would take longer each month, so that is done once a night.
 */
const LONG: Partial<Record<string, Same>> = {
  journal: (a: JournalEntry, b: JournalEntry) => a.id === b.id && a.status === b.status && a.reversedBy === b.reversedBy,
  invoices: (a: Invoice, b: Invoice) => a.id === b.id && a.status === b.status && a.zatca.status === b.zatca.status,
  vouchers: (a: Voucher, b: Voucher) =>
    a.id === b.id &&
    a.status === b.status &&
    a.chequeStatus === b.chequeStatus &&
    a.cancelReason === b.cancelReason &&
    a.unallocated === b.unallocated &&
    same(a.allocations, b.allocations),
  // Each change of an order is a step in its story. A quote can be written again until it is answered
  orders: (a: SalesOrder, b: SalesOrder) => a.id === b.id && a.status === b.status && a.steps?.length === b.steps?.length,
  quotes: (a: Quote, b: Quote) =>
    a.id === b.id && a.status === b.status && (a.status === 'accepted' || a.status === 'refused' || same(a, b)),
  moves: (a, b) => a.id === b.id,
  audit: (a, b) => a.id === b.id,
};

/** The shortest honest list of replacements between two versions of a list. New records are nearly always at one end of it. */
function runs(old: any[], now: any[], like: Same): [at: number, drop: number, put: unknown[]][] {
  const more = now.length - old.length;
  if (more < 0) {
    let a = 0,
      z = 0;
    while (a < now.length && like(old[a], now[a])) a++;
    while (z < now.length - a && like(old[old.length - 1 - z], now[now.length - 1 - z])) z++;
    return [[a, old.length - a - z, now.slice(a, now.length - z)]];
  }
  const one = (a: any, b: any) => (a.id === undefined ? same(a, b) : a.id === b.id),
    front = more > 0 && old.length > 0 && !one(old[0], now[0]) && one(old[0], now[more]),
    shift = front ? more : 0,
    out: [number, number, unknown[]][] = [];
  if (front) out.push([0, 0, now.slice(0, more)]);
  for (let i = 0; i < old.length; i++) {
    const y = now[i + shift];
    if (like(old[i], y)) continue;
    const last = out.at(-1);
    if (last && last[1] && last[0] + last[1] === i + shift) {
      last[1]++;
      last[2].push(y);
    } else out.push([i + shift, 1, [y]]);
  }
  if (more && !front) out.push([old.length, 0, now.slice(old.length)]);
  return out;
}

/** A copy of the books from before an operation. It tells afterwards what the operation changed, whatever the operation was. */
export class Shadow {
  private copy: Record<string, unknown> = {};

  constructor(books: object) {
    for (const [k, v] of Object.entries(books)) if (!LEFT_OUT.has(k)) this.copy[k] = structuredClone(v);
  }
  /** What is different in `books`. From here on they are the ones to compare with. */
  changes(books: object, inFull = false): Found[] {
    const found: Found[] = [];
    for (const [key, now] of Object.entries(books)) {
      const old = this.copy[key];
      if (LEFT_OUT.has(key)) continue;
      if (!Array.isArray(now) || !Array.isArray(old)) {
        if (same(old, now)) continue;
        found.push({ key, was: old, now });
        this.copy[key] = structuredClone(now);
        continue;
      }
      let copy = old;
      for (const [at, drop, put] of runs(old, now, (!inFull && LONG[key]) || same)) {
        found.push({ key, at, was: copy.slice(at, at + drop), now: put });
        copy = [...copy.slice(0, at), ...structuredClone(put), ...copy.slice(at + drop)];
      }
      this.copy[key] = copy;
    }
    return found;
  }
}

const text = (x: unknown) => JSON.stringify(x) ?? 'null';
const many = (list: unknown[], keep: (x: unknown) => boolean) => list.reduce<number>((n, x) => (keep(x) ? n + 1 : n), 0);
/**
 * A list that is worked out anew after each entry, such as the bell of a rep. Mostly one record came and an old one left, so the
 * phone gets these and not all of it. When what stayed is in another order, it gets the whole list.
 */
function turned(key: string, was: string, now: string): string {
  const whole = `["${key}",${now}]`,
    [old, fresh] = [was, now].map(x => {
      const list: unknown = JSON.parse(x);
      return Array.isArray(list) ? list.map(text) : undefined;
    });
  if (!old || !fresh) return whole;
  const has = new Set(fresh),
    left = old.filter(x => has.has(x)),
    stays = new Set(left),
    out: string[] = [];
  for (let i = old.length; i--;) if (!has.has(old[i])) out.push(`["${key}",${i},1,[]]`);
  let n = 0;
  for (const [i, x] of fresh.entries())
    if (!stays.has(x)) out.push(`["${key}",${i},0,[${x}]]`);
    else if (left[n++] !== x) return whole;
  const parts = out.join();
  return n === left.length && parts.length < whole.length ? parts : whole;
}
/** Steps that are kept for a screen that was away for a while. */
const KEPT = 300;

/** People with the same role look at the same books. Each rep has a room of his own, because he sees his own customers only. */
export class Room {
  /** Each is called with the step of a new entry, or with nothing when the screen has to fetch all the books again. */
  readonly screens = new Set<(step?: string) => void>();
  /** When the last screen left. */
  empty = Date.now();
  private lens;
  private rights: string;
  private rep: string;
  /** Of the lists that this role gets a part of: how many records that part has. */
  private counts = new Map<string, number>();
  /** What is worked out for this role from all the books, as it was told last. */
  private made = new Map<string, string>();
  private recent: { v: number; step: string }[] = [];

  constructor(db: DB, role: Role | undefined, rep = '') {
    this.rep = rep;
    this.lens = lensFor(db, role, rep);
    this.rights = this.see(db, role);
    for (const [k, r] of this.lens.rules)
      if (r.keep && r !== NONE) this.counts.set(k, many(db[k as keyof DB] as unknown[], r.keep));
    for (const [k, make] of this.lens.made) this.made.set(k, text(make(db)));
  }
  /** What decides which records are seen here: the rights of the role and, for a rep, whose customers they are. */
  private see(db: DB, role: Role | undefined) {
    if (role?.id !== OWN_ONLY) return text(role);
    return text([role, scopeText(scopeOf(db, this.rep)), db.reps.find(r => r.id === this.rep)?.name]);
  }
  /** Whether the same is seen here as when the room was opened. */
  fits(db: DB, role: Role | undefined) {
    return this.rights === this.see(db, role);
  }
  /** All the books, as they are seen here. */
  state(db: DB) {
    return text({ ...through(db, this.lens), accountIndex: undefined, me: undefined });
  }
  /** Tells the screens what entry `v` changed for them. A step is the number of the entry, its seal, and the changes. */
  tell(v: number, seal: string, db: DB, found: Found[]) {
    const step = `[${v},"${seal}",[${this.changes(db, found).join()}]]`;
    this.recent.push({ v, step });
    if (this.recent.length > KEPT) this.recent.shift();
    for (const show of this.screens) show(step);
  }
  /** The steps after entry `v`, or nothing when that is too long ago. */
  since(v: number) {
    const { recent } = this;
    if (!recent.length || recent[0].v > v + 1) return undefined;
    return recent
      .filter(x => x.v > v)
      .map(x => x.step)
      .join();
  }

  private changes(db: DB, found: Found[]) {
    const { rules } = this.lens,
      out: string[] = [];
    for (const { key, was, now } of found) {
      const n = this.counts.get(key),
        keep = rules.get(key)?.keep;
      if (n !== undefined && keep) this.counts.set(key, n + many(now as unknown[], keep) - many(was as unknown[], keep));
    }
    for (const f of found) {
      const r = rules.get(f.key);
      if (r === NONE) continue;
      const was = shown(f.was, r),
        now = text(shown(f.now, r));
      if (r && text(was) === now) continue; // it changed in a place that this role does not see
      if ('at' in f) out.push(`["${f.key}",${this.place(db, f, r?.keep)},${(was as unknown[]).length},${now}]`);
      else out.push(`["${f.key}",${now}]`);
    }
    for (const [k, make] of this.lens.made) {
      const was = this.made.get(k)!,
        now = text(make(db));
      if (now === was) continue;
      this.made.set(k, now);
      out.push(turned(k, was, now));
    }
    return out;
  }
  /** Where the change stands in the part of the list that this role gets, counted from the end that is closer. */
  private place(db: DB, { key, at }: Swap, keep: ((x: unknown) => boolean) | undefined) {
    if (!keep) return at;
    const list = db[key as keyof DB] as unknown[];
    return at < list.length / 2 ? many(list.slice(0, at), keep) : this.counts.get(key)! - many(list.slice(at), keep);
  }
}
