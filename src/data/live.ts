import { companyDB } from './seed/empty';
import { apply, fromServer, type Change } from './mirror';
import { toLog } from './ops';
import { ask, newId, Refused, SERVER, Unreachable, useSession, type Session } from './remote';
import { useStore, type ActResult } from './store';
import type { DB } from './types';
import { dayNow, followClock, newDay } from '../lib/dates';
import { monogram } from '../lib/reps';

/**
 * The store when the company's server keeps the books. The screens use it as before: the server records the entries, and each
 * entry of anyone reaches every open screen as soon as it is recorded.
 */
type Step = [v: number, seal: string, changes: Change[]];
/** The seal of the last entry on this screen. Should the server have other books by now, the seal does not fit theirs. */
let seal = '';
const store = useStore,
  read = (text: string) => fromServer(text, !!store.getState().db.hidden?.length);

/** What a screen needs on top of what the server sends. */
function dress(db: DB): DB {
  const { me } = useSession.getState();
  return {
    ...db,
    me: {
      name: me?.name ?? '',
      title: me?.roleName ?? '',
      avatar: monogram(me?.name ?? ''),
      role: me?.role ?? '',
      rep: me?.rep,
    },
    accountIndex: new Set(db.accounts.filter(a => !a.isGroup).map(a => a.code)),
  };
}

// ---------- the session ----------
async function loadSession(): Promise<Session> {
  const s = await ask<Session>('session'),
    was = useSession.getState().me;
  if (was && (s.me ? was.id !== s.me.id : s.out)) {
    // Someone else signed in here, or the device is lost: nothing of the one before stays behind the door
    location.reload();
    return new Promise(() => {});
  }
  followClock(s.now - Date.now());
  useSession.setState({
    need: s.need,
    here: s.here,
    at: s.at,
    me: s.me ?? (s.need === 'login' ? was : undefined), // his name is still in the field when he comes back
    people: s.people,
    copyDue: s.copyDue,
    newer: s.newer,
    zatca: s.zatca,
    linked: true,
    stale: s.version !== SERVER,
  });
  return s;
}

/** Fetches the books again. Asked for twice at once, it goes once. */
let loading: Promise<void> | undefined;
export const reload = () =>
  (loading ??= (async () => {
    stopLine();
    try {
      const s = await loadSession();
      if (s.need && s.need !== 'books') return;
      if (!store.getState().loaded) newDay(dayNow());
      const x = await ask<{ v: number; seal: string; books: DB }>('state', undefined, text => {
        const hidden = !!JSON.parse(text.match(/"hidden":(\[[^\]]*\])/)?.[1] ?? '[]').length;
        return fromServer(text, hidden);
      });
      seal = x.seal;
      store.setState({ db: dress(x.books), v: x.v, loaded: true });
      follow();
    } catch (e) {
      if (!(e instanceof Unreachable)) throw e;
      useSession.setState({ linked: false });
      later();
    }
  })().finally(() => (loading = undefined)));

/** Brings the books up to date with the steps that this screen does not have yet. They come by two ways, so some come twice. */
function take(steps: Step[]) {
  let { db, v } = store.getState();
  const fresh = steps.filter(([n]) => n > v);
  if (!fresh.length) return;
  if (fresh[0][0] !== v + 1) return void reload();
  for (const [n, mark, changes] of fresh) {
    db = apply(db, changes);
    v = n;
    seal = mark;
  }
  store.setState({ db: dress(db), v });
  // The manager has just opened the books that everyone was waiting for
  if (useSession.getState().need === 'books') void reload();
}

// ---------- the open line ----------
const WAITS = [1, 2, 4, 8, 15, 30],
  /** The server says something every 25 seconds. Silence for longer means that the line is dead. */
  SILENCE = 65_000;
let line: EventSource | undefined,
  silence: ReturnType<typeof setTimeout> | undefined,
  retry: ReturnType<typeof setTimeout> | undefined,
  tries = 0;

function stopLine() {
  line?.close();
  line = undefined;
  clearTimeout(silence);
  clearTimeout(retry);
}
function later() {
  clearTimeout(retry);
  if (!document.hidden) retry = setTimeout(check, WAITS[Math.min(tries++, WAITS.length - 1)] * 1000);
}
const lost = () => {
  stopLine();
  useSession.setState({ linked: false });
  later();
};
/** After a break: who are we, and is the server there at all? */
async function check() {
  if (!store.getState().loaded) return void reload();
  try {
    const s = await loadSession();
    if (!s.need || s.need === 'books') follow();
  } catch {
    lost();
  }
}
function follow() {
  stopLine();
  if (document.hidden) return;
  const l = new EventSource(`/api/live?v=${store.getState().v}&seal=${seal}`),
    alive = () => {
      clearTimeout(silence);
      silence = setTimeout(lost, SILENCE);
    };
  line = l;
  alive();
  l.addEventListener('hello', e => {
    tries = 0;
    alive();
    useSession.setState({ linked: true, stale: JSON.parse(e.data).version !== SERVER });
  });
  l.addEventListener('beat', alive);
  // There is something new for the manager at the top of the page
  l.addEventListener('session', () => void loadSession().catch(() => {}));
  // The person's rights changed, the session ended, or this screen was away for too long
  l.addEventListener('again', () => void reload());
  l.onmessage = e => {
    alive();
    take(read(e.data) as Step[]);
  };
  l.onerror = () => line === l && lost();
}

// ---------- entries ----------
/** Typed one after the other while walking along the shelves, so they do not stop the hand. */
const QUIET = new Set(['stockCount']);
const UNSURE = 'لم يصل تأكيد الحفظ من السيرفر. تأكد من القائمة قبل أن تعيد الإدخال';
const onTheWay = new Map<string, Promise<ActResult>>();
let queue: Promise<unknown> = Promise.resolve();

/** The same entry twice while the first is on its way is one press that was made twice. */
function act(t: string, p: unknown): Promise<ActResult> {
  const sent = toLog(p),
    key = t + JSON.stringify(sent),
    same = onTheWay.get(key);
  if (same) return same;
  const run = queue.then(() => send(t, sent)).finally(() => onTheWay.delete(key));
  onTheWay.set(key, run);
  queue = run;
  return run;
}
/** Waits until the person is through the door again. Everything typed stays where it is behind it. */
const signedIn = () =>
  new Promise<void>(done => {
    const stop = useSession.subscribe(s => {
      if (s.need) return;
      stop();
      done();
    });
  });
/** Whether to send the entry again: by itself after a while, at once when the person says so, or not at all. */
const wait = (n: number) =>
  new Promise<boolean>(done => {
    const timer = setTimeout(() => done(true), WAITS[Math.min(n, WAITS.length - 1)] * 1000),
      say = (yes: boolean) => () => {
        clearTimeout(timer);
        done(yes);
      };
    useSession.setState({ saving: { lost: true, again: say(true), stop: say(false) } });
  });
const still = { lost: false, again: () => {}, stop: () => {} };

async function send(t: string, p: unknown): Promise<ActResult> {
  const { toast } = store.getState(),
    id = newId();
  if (!QUIET.has(t)) useSession.setState({ saving: still });
  try {
    for (let n = 0; ; n++)
      try {
        const { ok, ref, message, error, steps } = await ask<
          Partial<Record<'ref' | 'message' | 'error', string>> & { ok: boolean; steps?: Step[] }
        >('act', { id, t, p, v: store.getState().v, seal }, read);
        if (!ok) {
          toast(error!, 'bad');
          return { ok, error: error! };
        }
        if (steps) take(steps);
        else await reload();
        if (message) toast(message, 'ok');
        return { ok, ref, message };
      } catch (e) {
        if (e instanceof Refused && e.need) {
          useSession.setState({ saving: undefined });
          await signedIn();
          useSession.setState({ saving: still });
          continue;
        }
        if (!(e instanceof Unreachable)) throw e;
        if (await wait(n)) continue;
        toast(UNSURE, 'bad');
        return { ok: false, error: UNSURE };
      }
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    toast(error, 'bad');
    return { ok: false, error };
  } finally {
    useSession.setState({ saving: undefined });
  }
}

/** Called once, before the first screen is drawn. */
export async function begin() {
  store.setState({
    db: dress(companyDB()),
    act,
    startCompany: async p => {
      const r = await act('companyStart', p);
      if (r.ok) await reload();
      return r;
    },
    restore: async x => {
      const { toast } = store.getState();
      try {
        const r = await ask<{ ok: boolean; error?: string; message?: string }>('restore', x);
        toast(r.error ?? r.message ?? '', r.ok ? 'ok' : 'bad');
        if (r.ok) await reload();
        return r.ok;
      } catch (e) {
        toast(e instanceof Error ? e.message : String(e), 'bad');
        return false;
      }
    },
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLine();
    else if (!line && !loading) {
      tries = 0;
      void check();
    }
  });
  window.addEventListener('online', () => {
    tries = 0;
    if (!line && !loading) void check();
  });
  await reload();
}
