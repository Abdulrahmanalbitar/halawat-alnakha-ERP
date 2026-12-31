import { now } from './clock';
import { Room, Shadow } from './rooms';
import type { Store } from './store';
import type { DB } from '../src/data/types';
import { NotAllowed, OddEntry, prepare } from '../src/data/entry';
import { figures, unsound } from '../src/data/health';
import { applyOp, fromLog, toLog, type Op } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import { lensFor, mayAct } from '../src/lib/access';
import { newDay } from '../src/lib/dates';
import { OWN_ONLY } from '../src/lib/own';

/** Through whose eyes the books are looked at: a role and, for a rep, which one of the reps he is. */
export interface Eyes {
  role: string;
  rep?: string;
}
/** Who asks, and from where. */
export interface Caller extends Eyes {
  id: string;
  name: string;
  ip: string;
}
export type Reply = { ok: true; ref?: string; message?: string; v: number } | { ok: false; error: string; refused?: boolean };
export interface Backup {
  app: 'halawat-alnakha-erp';
  version: 1;
  savedAt: string;
  ops: Op[];
}

/** A room that nobody has looked into for this long is closed. */
const AWAY = 30 * 60000;

/** An Arabic message was written for the person; anything else is a fault of the program, and goes to the server's own output. */
export const forPeople = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  if (/[\u0600-\u06ff]/.test(m)) return m;
  console.error(e);
  return 'تعذر تنفيذ العملية. راجع البيانات وحاول مرة أخرى';
};
const NAMES = new Set(['__proto__', 'constructor', 'prototype']);
/** Plain data of a sensible size, with real numbers and no name that means something to the program itself. */
export function isPlain(x: unknown, deep = 0): boolean {
  if (typeof x === 'string') return x.length <= 20000 && !NAMES.has(x);
  if (typeof x === 'number') return Number.isFinite(x);
  if (typeof x !== 'object' || x === null) return true;
  if (deep > 12) return false;
  if (Array.isArray(x)) return x.every(y => isPlain(y, deep + 1));
  return Object.entries(x).every(([k, y]) => !NAMES.has(k) && isPlain(y, deep + 1));
}
const short = (x: unknown) => typeof x === 'string' && x.length <= 200;
/** An entry as a backup file has it: what, when, by whom and from where. */
const isEntry = ({ t, at, p, by, ip }: Op) =>
  short(t) &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at) &&
  isPlain(p) &&
  (by === undefined || (short(by?.id) && short(by?.name))) &&
  (ip === undefined || short(ip));

/** The server has a list of people of its own, with their passwords. The one in the books is for a company on one device. */
const elsewhere = ({ t, p }: { t: string; p: unknown }) =>
  t === 'userAdd' || t === 'userStatus' || (t === 'companySave' && !!(p as { me?: unknown } | undefined)?.me);

/** A new version of the program would show the company other figures than the ones it closed with. */
export class ChangedFigures extends Error {}

/** The company's books. They live in memory, are rebuilt from the log when the server starts, and change only through `act`. */
export class Books {
  db: DB = companyDB();
  private ops: Op[] = [];
  private rooms = new Map<string, { eyes: Eyes; r: Room }>();
  private shadow = new Shadow({});
  private sound = true;
  private store: Store;
  /** Called after each entry of a person, before he gets his answer. */
  onEntry = () => {};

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
    this.shadow = new Shadow(this.db);
    this.again();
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
  /** The day of the first entry. */
  get began() {
    return this.ops[0]?.at.slice(0, 10);
  }
  /** Tax invoices went out from these books, so they have to stay. */
  get official() {
    return [...this.db.invoices, ...this.db.creditNotes].some(d => d.zatca.issued);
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
    let r: Reply;
    try {
      if (!mayAct(role, x.t)) throw new NotAllowed();
      if (!isPlain(x.p)) throw new OddEntry(x.t);
      if (elsewhere(x)) return { ok: false, error: 'تُعدّل أسماء المستخدمين وصلاحياتهم من صفحة المستخدمين' };
      if ((x.t === 'companyStart') === this.v > 0)
        return { ok: false, error: this.v ? 'بدأت الشركة العمل من قبل' : 'لم تُفتح دفاتر الشركة بعد' };
      const p = prepare(this.db, role, x.t, fromLog(x.p ?? {}), at, who.rep);
      r = this.record(x.id, { t: x.t, at, p: toLog(p), by: { id: who.id, name: who.name }, ip: who.ip });
    } catch (e) {
      if (e instanceof OddEntry) console.error(`Refused an entry of ${who.id}: ${e.message}`);
      return { ok: false, error: forPeople(e), ...(e instanceof NotAllowed ? { refused: true } : {}) };
    }
    if (r.ok)
      try {
        this.onEntry();
      } catch (e) {
        console.error(e); // the entry is in the books, so this is not the person's fault
      }
    return r;
  }
  /**
   * An entry that the system makes by itself, such as the answer of the tax authority, or in the name of a person after something
   * that no entry can do. It needs no permission, and one with the same number is recorded once.
   */
  own(id: string, t: string, p: object, by: Pick<Caller, 'id' | 'name'>, ip?: string): Reply {
    const old = this.store.entry(id);
    if (old) return { ok: true, v: old.seq };
    newDay();
    return this.record(id, { t, at: now(), p: toLog(p), by: { id: by.id, name: by.name }, ip });
  }
  /** Changes the books, writes the entry down for good and tells every screen: all three, or none. */
  private record(id: string, op: Op): Reply {
    try {
      const { ref, message } = applyOp(this.db, op);
      this.db = { ...this.db };
      const wrong = this.sound && unsound(this.db);
      if (wrong) throw new Error(`لم تُسجّل العملية: ${wrong}`);
      this.store.add({ ...op, id, ref, message });
      this.ops.push(op);
      this.tell();
      return { ok: true, ref, message, v: this.v };
    } catch (e) {
      // Whatever the entry had changed before it failed goes with it
      this.db = this.build();
      return { ok: false, error: forPeople(e) };
    }
  }

  // ---------- the screens ----------
  private room({ role, rep }: Eyes) {
    const key = role === OWN_ONLY ? `${role} ${rep ?? ''}` : role,
      { r } = this.rooms.get(key) ?? { r: new Room(this.db, this.role(role), rep) };
    this.rooms.set(key, { eyes: { role, rep }, r });
    return r;
  }
  /** These screens fetch all the books anew. */
  private again(rooms = [...this.rooms.keys()]) {
    for (const key of rooms) {
      const { r } = this.rooms.get(key)!;
      this.rooms.delete(key);
      for (const show of r.screens) show();
    }
  }
  /** Sends every screen what the last entry changed. The entry is in the books by now, so a fault here is not the person's. */
  private tell() {
    try {
      const found = this.shadow.changes(this.db),
        seal = this.store.sealOf(this.v);
      for (const [key, { eyes, r }] of this.rooms)
        if (!r.screens.size && Date.now() - r.empty > AWAY) this.rooms.delete(key);
        else if (r.fits(this.db, this.role(eyes.role))) r.tell(this.v, seal, this.db, found);
        else this.again([key]);
    } catch (e) {
      console.error(e);
      this.shadow = new Shadow(this.db);
      this.again();
    }
  }
  /** Whether this sales paper is among the ones that this person gets, with its prices. */
  seesPaper({ role, rep }: Eyes, id: string) {
    const { hidden, rules } = lensFor(this.db, this.role(role), rep),
      invoice = this.db.invoices.find(i => i.id === id),
      x = invoice ?? this.db.creditNotes.find(n => n.id === id),
      keep = rules.get(invoice ? 'invoices' : 'creditNotes')?.keep;
    return !!x && !hidden?.includes('money') && (!keep || keep(x));
  }
  /** Compares every record in full, for the night. Something that no screen was told of is a fault of the program. */
  check() {
    const missed = this.shadow.changes(this.db, true).map(f => f.key);
    if (!missed.length) return;
    console.error('These changes did not reach the screens:', ...missed);
    this.again();
  }
  /** All the books, as this person may see them, with the number and the seal of the last entry in them. */
  state(eyes: Eyes) {
    return `{"v":${this.v},"seal":"${this.store.sealOf(this.v)}","books":${this.room(eyes).state(this.db)}}`;
  }
  /** The steps after the entry a screen has, or nothing when the books have to be fetched again: too long ago, or other books. */
  since(eyes: Eyes, v: unknown, seal: unknown) {
    const room = this.room(eyes);
    if (typeof v !== 'number' || !(v <= this.v) || this.store.sealOf(v) !== seal) return undefined;
    return v === this.v ? '' : room.since(v);
  }
  /** Calls `show` with the step of each new entry, or with nothing when all has to be fetched again. Ends with the function it returns. */
  watch(eyes: Eyes, show: (step?: string) => void) {
    const r = this.room(eyes);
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
      if (!b.ops.every(o => o && isEntry(o))) throw new Error('ملف النسخة الاحتياطية تالف');
      this.ops = b.ops.map(({ t, at, p, by, ip }) => ({ t, at, p, by: by && { id: by.id, name: by.name }, ip }));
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
