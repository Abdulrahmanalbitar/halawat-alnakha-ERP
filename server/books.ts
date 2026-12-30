import { now } from './clock';
import type { Store } from './store';
import type { DB } from '../src/data/types';
import { NotAllowed, OddEntry, prepare } from '../src/data/entry';
import { figures, unsound } from '../src/data/health';
import { Mirror } from '../src/data/mirror';
import { applyOp, fromLog, toLog, type Op } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import { mayAct, viewFor } from '../src/lib/access';
import { newDay } from '../src/lib/dates';

/** Who asks, and from where. */
export interface Caller {
  id: string;
  name: string;
  role: string;
  ip: string;
}
export type Reply = { ok: true; ref?: string; message?: string; v: number } | { ok: false; error: string; refused?: boolean };
export interface Backup {
  app: 'halawat-alnakha-erp';
  version: 1;
  savedAt: string;
  ops: Op[];
}

/** People with the same role look at the same books: what was sent to them last, and what each entry changed since. */
interface Room {
  mirror: Mirror;
  /** The last steps, for a screen that was away for a while. A step is the number of an entry with what it changed. */
  recent: { v: number; step: string }[];
  screens: Set<(step: string) => void>;
  /** When the last screen left. */
  empty: number;
}
const KEEP = 300,
  AWAY = 30 * 60000;

/** An Arabic message was written for the person; anything else is a fault of the program, and goes to the server's own output. */
export const forPeople = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (/[\u0600-\u06ff]/.test(m)) return m;
  console.error(e);
  return 'تعذر تنفيذ العملية. راجع البيانات وحاول مرة أخرى';
};
const NAMES = new Set(['__proto__', 'constructor', 'prototype']);
/** Plain data of a sensible size, with no name that means something to the program itself. */
export const isPlain = (x: unknown, deep = 0): boolean =>
  typeof x === 'string'
    ? x.length <= 20000 && !NAMES.has(x)
    : typeof x !== 'object' || x === null
      ? true
      : deep > 12
        ? false
        : Array.isArray(x)
          ? x.every(y => isPlain(y, deep + 1))
          : Object.entries(x).every(([k, y]) => !NAMES.has(k) && isPlain(y, deep + 1));

/** The server has a list of people of its own, with their passwords. The one in the books is for a company on one device. */
const elsewhere = ({ t, p }: { t: string; p: unknown }) =>
  t === 'userAdd' || t === 'userStatus' || (t === 'companySave' && !!(p as { me?: unknown } | undefined)?.me);

/** A new version of the program would show the company other figures than the ones it closed with. */
export class ChangedFigures extends Error {}

/** The company's books. They live in memory, are rebuilt from the log when the server starts, and change only through `act`. */
export class Books {
  db: DB = companyDB();
  private ops: Op[] = [];
  private rooms = new Map<string, Room>();
  private sound = true;
  private store: Store;

  constructor(store: Store) {
    this.store = store;
    this.open();
  }
  /** How many entries there are. Every screen knows up to which one it is. */
  get v() {
    return this.ops.length;
  }
  /** Number of the first entry that somebody changed in the file by hand, or 0. */
  get broken() {
    return this.store.broken;
  }
  open() {
    this.ops = this.store.load();
    this.db = this.build(JSON.parse(this.store.get('mark') ?? 'null'));
    this.sound = !unsound(this.db);
    this.rooms.clear();
  }
  private build(mark?: { v: number; figures: string } | null) {
    let db = companyDB();
    this.ops.forEach((op, i) => {
      try {
        applyOp(db, op);
      } catch (e) {
        throw new ChangedFigures(`العملية رقم ${i + 1} (${op.t}) لا تُطبّق بهذا الإصدار: ${e instanceof Error ? e.message : e}`);
      }
      db = { ...db }; // so that nothing worked out from the books before is used again
      if (mark?.v === i + 1 && mark.figures !== JSON.stringify(figures(db)))
        throw new ChangedFigures(`أرقام الشركة عند العملية رقم ${mark.v} تختلف في هذا الإصدار عن الإصدار السابق`);
    });
    return db;
  }
  /** Remembers the company's figures, so that the next version of the program can be held to them. */
  mark() {
    this.store.set('mark', JSON.stringify({ v: this.v, figures: JSON.stringify(figures(this.db)) }));
  }
  role(id: string) {
    return this.db.roles.find(r => r.id === id);
  }

  act(who: Caller, x: { id: string; t: string; p: unknown }): Reply {
    const old = this.store.entry(x.id);
    if (old)
      return old.by === who.id && old.t === x.t
        ? { ok: true, ref: old.ref ?? undefined, message: old.message ?? undefined, v: old.seq }
        : { ok: false, error: 'رقم العملية مستخدم' };
    newDay();
    const at = now(),
      role = this.role(who.role);
    let touched = false;
    try {
      if (!mayAct(role, x.t)) throw new NotAllowed();
      if (!isPlain(x.p)) throw new OddEntry(x.t);
      if (elsewhere(x)) return { ok: false, error: 'تُعدّل أسماء المستخدمين وصلاحياتهم من صفحة المستخدمين' };
      if ((x.t === 'companyStart') === this.v > 0)
        return { ok: false, error: this.v ? 'بدأت الشركة العمل من قبل' : 'لم تُفتح دفاتر الشركة بعد' };
      const op: Op = {
        t: x.t,
        at,
        p: toLog(prepare(this.db, role, x.t, fromLog(x.p ?? {}), at)),
        by: { id: who.id, name: who.name },
        ip: who.ip,
      };
      touched = true;
      const { ref, message } = applyOp(this.db, op);
      this.db = { ...this.db };
      const wrong = this.sound && unsound(this.db);
      if (wrong) throw new Error(`لم تُسجّل العملية: ${wrong}`);
      this.store.add({ ...op, id: x.id, ref, message });
      this.ops.push(op);
      this.tell();
      return { ok: true, ref, message, v: this.v };
    } catch (e) {
      // Whatever the entry had changed before it failed goes with it
      if (touched) this.db = this.build();
      if (e instanceof OddEntry) console.error(`Refused an entry of ${who.id}: ${e.message}`);
      return { ok: false, error: forPeople(e), ...(e instanceof NotAllowed ? { refused: true } : {}) };
    }
  }

  // ---------- the screens ----------
  private room(role: string) {
    let r = this.rooms.get(role);
    if (!r) {
      r = { mirror: new Mirror(viewFor(this.db, this.role(role))), recent: [], screens: new Set(), empty: Date.now() };
      this.rooms.set(role, r);
    }
    return r;
  }
  private tell() {
    for (const [role, r] of this.rooms) {
      if (!r.screens.size && Date.now() - r.empty > AWAY) {
        this.rooms.delete(role);
        continue;
      }
      const step = `[${this.v},[${r.mirror.changes(viewFor(this.db, this.role(role))).join()}]]`;
      r.recent.push({ v: this.v, step });
      if (r.recent.length > KEEP) r.recent.shift();
      for (const show of r.screens) show(step);
    }
  }
  /** All the books, as this role may see them. */
  state(role: string) {
    return `{"v":${this.v},"books":${this.room(role).mirror.json}}`;
  }
  /** The steps after entry `v`, or nothing when that is too long ago and the books have to be fetched again. */
  since(role: string, v: unknown) {
    const { recent } = this.room(role);
    if (v === this.v) return '';
    if (typeof v !== 'number' || !(v < this.v) || !recent.length || recent[0].v > v + 1) return undefined;
    return recent
      .filter(x => x.v > v)
      .map(x => x.step)
      .join();
  }
  /** Calls `show` with the step of each new entry, until the function it returns is called. */
  watch(role: string, show: (step: string) => void) {
    const r = this.room(role);
    r.screens.add(show);
    return () => {
      r.screens.delete(show);
      if (!r.screens.size) r.empty = Date.now();
    };
  }

  // ---------- backup ----------
  backup(): Backup {
    return { app: 'halawat-alnakha-erp', version: 1, savedAt: now(), ops: this.ops };
  }
  /** Fills empty books from a backup file. It is tried on paper first, so a file that does not fit changes nothing. */
  restore(who: Caller, x: unknown): Reply {
    const b = x as Backup;
    if (this.v) return { ok: false, error: 'في النظام بيانات، ولا تُستبدل بنسخة احتياطية' };
    if (b?.app !== 'halawat-alnakha-erp' || !Array.isArray(b.ops) || b.ops[0]?.t !== 'companyStart')
      return { ok: false, error: 'هذا الملف ليس نسخة احتياطية من النظام' };
    try {
      if (!b.ops.every(o => isPlain(o.p) && typeof o.t === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(o.at)))
        throw new Error('ملف النسخة الاحتياطية تالف');
      this.ops = b.ops.map(({ t, at, p, by, ip }) => ({ t, at, p, by, ip }));
      const wrong = unsound(this.build());
      if (wrong) throw new Error(`أرقام النسخة غير متطابقة: ${wrong}`);
      const start = Date.now().toString(36);
      this.store.together(() => this.ops.forEach((op, i) => this.store.add({ ...op, id: `${who.id}-${start}-${i}` })));
      this.open();
      return { ok: true, message: `تم استرجاع ${this.v} عملية`, v: this.v };
    } catch (e) {
      this.open();
      return { ok: false, error: forPeople(e) };
    }
  }
}
