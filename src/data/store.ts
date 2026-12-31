import { create } from 'zustand';
import type { DB } from './types';
import { complete } from './complete';
import { prepare } from './entry';
import { applyOp, fromLog, toLog, type Op, type OpResult } from './ops';
import { SERVER } from './remote';
import { buildDB } from './seed/build';
import { companyDB } from './seed/empty';
import { mayOpen, mayTry, roleOf } from '../lib/access';
import { TODAY } from '../lib/dates';
import { pad } from '../lib/num';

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
  COPIED = 'hn-erp-copied';

// Storage can be blocked (a sandboxed preview, a private window) or full: reads then find nothing and writes answer false.
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};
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
  db: DB;
  /** Goes up with every change. On the company's server it is the number of the last entry. */
  v: number;
  /** The books are here. They always are on a device of one's own. */
  loaded: boolean;
  ops: Op[];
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

export const useStore = create<State>((set, get) => {
  const show = (mode: Mode, log: Op[]) => {
    const x = build(mode, log);
    write(MODE, mode);
    set({ db: x.db, ops: x.ops, v: get().v + 1, hasCompany: mode === 'company' || loadOps('company').length > 0 });
    if (x.failed) get().toast(`تعذر تطبيق ${x.failed} من العمليات المحفوظة`, 'bad');
  };
  const mark = (copied: Copied) => {
    write(COPIED, JSON.stringify(copied));
    set({ copied });
  };
  return {
    db: initial.db,
    v: 0,
    loaded: !SERVER,
    ops: initial.ops,
    hasCompany: companyLog.length > 0,
    copied: loadCopied(),
    toasts: [],
    act: async (t, p) => {
      const db = get().db,
        at = now();
      let touched = false;
      try {
        // The demo can be tried with anything; what goes into the books of a company is checked first
        const ready = db.mode === 'company' ? prepare : complete,
          op: Op = { t, at, p: toLog(ready(db, roleOf(db), t, fromLog(toLog(p)), at)) };
        touched = true;
        const r = applyOp(db, op),
          ops = [...get().ops, op];
        const saved = saveOps(db.mode, ops);
        set({ db: { ...db }, v: get().v + 1, ops });
        if (r.message) get().toast(r.message, 'ok');
        if (!saved && db.mode === 'company') get().toast(NOT_SAVED, 'bad');
        return { ok: true, ...r };
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        get().toast(error, 'bad');
        // Whatever the operation had changed before it failed goes with it
        if (touched) set({ db: build(db.mode, get().ops).db, v: get().v + 1 });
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
