import { create } from 'zustand';
import type { DB } from './types';
import { complete } from './complete';
import { prepare } from './entry';
import { applyOp, fromLog, toLog, type Op, type OpResult } from './ops';
import { SERVER } from './remote';
import { buildDB } from './seed/build';
import { companyDB } from './seed/empty';
import { mayOpen, mayTry, roleOf, viewFor } from '../lib/access';
import { TODAY } from '../lib/dates';
import { read, write } from '../lib/local';
import { pad } from '../lib/num';
import { monogram } from '../lib/reps';

/**
 * Event-sourced store: the starting data is rebuilt on every load, and the user's own actions are kept as a log of operations in
 * localStorage, then replayed. The demo and the company each have their own log, so trying one never touches the other. On the
 * company's server the log is kept there instead, and live.ts puts its own `act` in this store; the pages use both the same way.
 *
 * An operation that is in a company's log has to give the same result in every later version, or its figures change by themselves.
 * So a new check goes in the screen that asks for the figures, not in an operation that has been released, and an approval carries
 * the figures that were approved.
 */
export type Mode = DB['mode'];
const LOG: Record<Mode, string> = { demo: 'hn-erp-ops-v1', company: 'hn-erp-company-v1' };
const MODE = 'hn-erp-mode',
  COPIED = 'hn-erp-copied',
  AS = 'hn-erp-as';

const loadOps = (mode: Mode): Op[] => {
  try {
    const x = JSON.parse(read(LOG[mode]) || '[]');
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};
const saveOps = (mode: Mode, ops: Op[]) => write(LOG[mode], JSON.stringify(ops));

const now = () => {
  const d = new Date();
  return `${TODAY}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
};

function build(mode: Mode, log: Op[]) {
  let db = mode === 'company' ? companyDB() : buildDB(),
    failed = 0;
  const ops: Op[] = [];
  for (const op of log) {
    try {
      applyOp(db, op);
    } catch {
      // The demo moves with the calendar, so an old action may not fit it any more and is dropped. A company's entry is never dropped.
      if (mode === 'demo') continue;
      failed++;
    }
    ops.push(op);
    db = { ...db }; // a new snapshot, so that nothing derived from the previous state is reused
  }
  return { db, ops, failed };
}

/**
 * Somebody else in the manager's chair. A device without sign-in has no doorman, so the manager can sit down as anybody: he sees
 * what that person sees, and what he enters is in that person's name.
 */
export interface As {
  role: string;
  /** For a rep: which one. */
  rep?: string;
}
const loadAs = (): As | undefined => {
  try {
    const x = JSON.parse(read(AS) || 'null');
    return typeof x?.role === 'string' ? { role: x.role, rep: typeof x.rep === 'string' ? x.rep : undefined } : undefined;
  } catch {
    return undefined;
  }
};
/** Who that is in these books, if there is such a person. */
function sits(db: DB, as: As | undefined) {
  const role = db.roles.find(r => r.id === as?.role),
    rep = db.reps.find(r => r.id === as?.rep);
  if (!as || !role || role.id === 'admin' || (as.rep && !rep)) return;
  return { role, rep: rep?.id, name: rep?.name ?? db.users.find(u => u.role === role.id)?.name ?? role.name };
}
/** The books as they are on the screen. */
function seen(db: DB, as: As | undefined): DB {
  const x = sits(db, as);
  if (!x) return db;
  const me = { name: x.name, title: x.role.name, avatar: monogram(x.name), role: x.role.id, rep: x.rep };
  return { ...viewFor(db, x.role, x.rep), me };
}

/** How much of the company's log is in the last backup file, and when that was taken. */
interface Copied {
  ops: number;
  at: string;
}
const NEVER: Copied = { ops: 0, at: '' };
const loadCopied = (): Copied => {
  try {
    return { ...NEVER, ...JSON.parse(read(COPIED) || '{}') };
  } catch {
    return NEVER;
  }
};

export interface Backup {
  app: 'halawat-alnakha-erp';
  version: 1;
  savedAt: string;
  ops: Op[];
}
const isBackup = (x: unknown): x is Backup => {
  const b = x as Backup;
  return !!b && b.app === 'halawat-alnakha-erp' && Array.isArray(b.ops) && b.ops[0]?.t === 'companyStart';
};

export type ActResult = ({ ok: true } & OpResult) | { ok: false; error: string };
interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'bad' | 'info';
}
interface State {
  /** The books as the person at this screen sees them. */
  db: DB;
  /** Goes up with every change. On the company's server it is the number of the last entry. */
  v: number;
  /** The books are here. They always are on a device of one's own. */
  loaded: boolean;
  ops: Op[];
  /** Who sits here instead of the manager. */
  as?: As;
  /** True when a company was started on this device, whichever data is open now. */
  hasCompany: boolean;
  copied: Copied;
  toasts: Toast[];
  act: (t: string, p: any) => Promise<ActResult>;
  toast: (text: string, kind?: Toast['kind']) => void;
  /** Puts the demo back as it was. */
  reset: () => void;
  /** Shows the demo or the company, each with its own log. */
  open: (mode: Mode) => void;
  /** Lets somebody else sit down here, or the manager again. */
  sitAs: (as?: As) => void;
  /** Starts the company's own books from an import, replacing what was there. */
  startCompany: (p: unknown) => Promise<ActResult>;
  backup: () => Backup;
  /** Called once the backup file is on the device: the reminder counts from there. */
  copiedTo: (b: Backup) => void;
  restore: (x: unknown) => Promise<boolean>;
  dropCompany: () => void;
}
const NOT_SAVED = 'لم يُحفظ على هذا الجهاز: مساحة المتصفح ممتلئة أو الحفظ ممنوع. خذ نسخة احتياطية من الإعدادات.';
const companyLog = SERVER ? [] : loadOps('company'),
  startMode: Mode = read(MODE) === 'company' && companyLog.length ? 'company' : 'demo',
  initial = SERVER ? { db: companyDB(), ops: [] } : build(startMode, startMode === 'company' ? companyLog : loadOps('demo'));

/** All of the books, whoever looks at them. On the company's server they stay there. */
let books: DB = initial.db;
const startAs = SERVER ? undefined : loadAs(),
  firstAs = sits(books, startAs) && startAs;

export const useStore = create<State>((set, get) => {
  const sitAs = (as?: As) => {
    const there = sits(books, as) && as;
    write(AS, there ? JSON.stringify(there) : '');
    set({ as: there, db: seen(books, there), v: get().v + 1 });
  };
  const show = (mode: Mode, log: Op[]) => {
    const x = build(mode, log),
      as = mode === get().db.mode ? get().as : undefined;
    books = x.db;
    write(MODE, mode);
    set({ ops: x.ops, hasCompany: mode === 'company' || loadOps('company').length > 0 });
    sitAs(as);
    if (x.failed) get().toast(`تعذر تطبيق ${x.failed} من العمليات المحفوظة`, 'bad');
  };
  const mark = (copied: Copied) => {
    write(COPIED, JSON.stringify(copied));
    set({ copied });
  };
  return {
    db: seen(books, firstAs),
    v: 0,
    loaded: !SERVER,
    ops: initial.ops,
    as: firstAs,
    hasCompany: companyLog.length > 0,
    copied: loadCopied(),
    toasts: [],
    act: async (t, p) => {
      const { as } = get(),
        { mode } = books,
        x = sits(books, as),
        at = now();
      let touched = false;
      try {
        // The demo can be tried with anything; what goes into the books of a company is checked first
        const ready = mode === 'company' ? prepare : complete,
          op: Op = { t, at, p: toLog(ready(books, x?.role ?? roleOf(books), t, fromLog(toLog(p)), at, x?.rep)) };
        if (x) op.by = { id: x.rep ?? x.role.id, name: x.name };
        touched = true;
        const r = applyOp(books, op),
          ops = [...get().ops, op];
        const saved = saveOps(mode, ops);
        books = { ...books };
        set({ db: seen(books, as), v: get().v + 1, ops });
        if (r.message) get().toast(r.message, 'ok');
        if (!saved && mode === 'company') get().toast(NOT_SAVED, 'bad');
        return { ok: true, ...r };
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        get().toast(error, 'bad');
        // Whatever the operation had changed before it failed goes with it
        if (touched) {
          books = build(mode, get().ops).db;
          set({ db: seen(books, as), v: get().v + 1 });
        }
        return { ok: false, error };
      }
    },
    toast: (text, kind = 'info') => {
      const id = Date.now() + Math.random();
      set({ toasts: [...get().toasts, { id, text, kind }] });
      setTimeout(() => set({ toasts: get().toasts.filter(t => t.id !== id) }), 4200);
    },
    reset: () => {
      saveOps('demo', []);
      show('demo', []);
      get().toast('تمت إعادة البيانات التجريبية لحالتها الأصلية', 'info');
    },
    open: mode => show(mode, loadOps(mode)),
    sitAs,
    startCompany: async p => {
      const log: Op[] = [],
        db = companyDB(),
        at = now();
      try {
        // A dry run: nothing is replaced unless the import can be applied
        log.push({ t: 'companyStart', at, p: toLog(prepare(db, roleOf(db), 'companyStart', fromLog(toLog(p)), at)) });
        applyOp(db, log[0]);
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        get().toast(error, 'bad');
        return { ok: false, error };
      }
      const saved = saveOps('company', log);
      mark(NEVER);
      show('company', log);
      get().toast(saved ? 'تم فتح النظام ببيانات الشركة' : NOT_SAVED, saved ? 'ok' : 'bad');
      return { ok: true };
    },
    backup: () => ({
      app: 'halawat-alnakha-erp',
      version: 1,
      savedAt: now(),
      // The open books, not the stored ones: the browser may have had no room for the last entries
      ops: get().db.mode === 'company' ? get().ops : loadOps('company'),
    }),
    copiedTo: b => mark({ ops: b.ops.length, at: b.savedAt }),
    restore: async x => {
      if (!isBackup(x)) {
        get().toast('هذا الملف ليس نسخة احتياطية من النظام', 'bad');
        return false;
      }
      const saved = saveOps('company', x.ops);
      mark({ ops: x.ops.length, at: x.savedAt ?? '' });
      show('company', x.ops);
      get().toast(saved ? `تم استرجاع نسخة ${x.savedAt?.slice(0, 10) ?? ''}` : NOT_SAVED, saved ? 'ok' : 'bad');
      return true;
    },
    dropCompany: () => {
      saveOps('company', []);
      mark(NEVER);
      show('demo', loadOps('demo'));
      get().toast('تم حذف بيانات الشركة من هذا الجهاز', 'info');
    },
  };
});
// Another window of the system wrote to the same books: take its log, so that neither window writes over the other.
if (typeof window !== 'undefined' && !SERVER)
  window.addEventListener('storage', e => {
    const { db, open } = useStore.getState();
    if (e.key === COPIED) useStore.setState({ copied: loadCopied() });
    if (e.key === LOG[db.mode]) open(db.mode === 'company' && !loadOps('company').length ? 'demo' : db.mode);
  });

/** The company's work of an earlier day, or a lot of today's, is in no backup file yet. */
export const backupDue = ({ db, ops, copied }: Pick<State, 'db' | 'ops' | 'copied'>) =>
  db.mode === 'company' && ops.length > copied.ops && (ops[copied.ops].at.slice(0, 10) < TODAY || ops.length - copied.ops >= 50);

export const useDB = () => useStore(s => s.db);
/** On a number box while its text cannot be read. */
export const UNREAD = 'data-unread';
/** Records an entry. None goes out while a number on the page cannot be read, because the form has nothing in its place. */
const act: State['act'] = async (t, p) => {
  const { act, toast } = useStore.getState(),
    box = document.querySelector<HTMLInputElement>(`input[${UNREAD}]`);
  if (!box) return act(t, p);
  const error = 'صحّح الرقم في الخانة الحمراء أولاً';
  toast(error, 'bad');
  box.focus();
  return { ok: false, error };
};
export const useAct = () => act;
/** For buttons and figures: whether the person at this screen can do such a thing at all, or see it. */
export const useMay = () => {
  const role = useStore(s => roleOf(s.db));
  return (op: string | string[]) => mayTry(role, op);
};
/** Whether the person at this screen may open a page. */
export const useOpens = () => {
  const role = useStore(s => roleOf(s.db));
  return (to: string) => mayOpen(role, to);
};
