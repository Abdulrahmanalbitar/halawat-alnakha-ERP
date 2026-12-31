import { create } from 'zustand';

/**
 * The company's server hands out these screens with a mark in the page. Without the mark the system keeps its books on the device,
 * as the public demo and the one-file version do.
 */
export const SERVER =
  typeof document === 'undefined'
    ? ''
    : (document.querySelector('meta[name="hn-server"]')?.getAttribute('content') ?? '').replace(/\W/g, '');

/** No answer came. The server may have recorded what was sent all the same. */
export class Unreachable extends Error {
  constructor() {
    super('لا يوجد اتصال بالسيرفر');
  }
}
/** The server said no, and why. */
export class Refused extends Error {
  status: number;
  /** What it asks for first, such as the code from the phone. */
  need?: string;
  constructor(status: number, message: string, need?: string) {
    super(message);
    this.status = status;
    this.need = need;
  }
}

/** How long nothing may arrive before the line counts as dead. A large answer over a poor line takes longer in all. */
const PATIENCE = 30_000,
  /** A file that is sent does not say how far it is. */
  SENDING = 10 * 60_000;
async function talk(path: string, body?: string) {
  const line = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined,
    text = '';
  const wait = (ms = PATIENCE) => {
    clearTimeout(timer);
    timer = setTimeout(() => line.abort(), ms);
  };
  try {
    wait(body && body.length > 1e6 ? SENDING : PATIENCE);
    const res = await fetch(`/api/${path}`, {
        signal: line.signal,
        ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }),
      }),
      parts = res.body?.pipeThrough(new TextDecoderStream()).getReader();
    for (let x = await parts?.read(); x && !x.done; x = await parts!.read()) {
      wait();
      text += x.value;
    }
    return { res, text };
  } catch {
    throw new Unreachable();
  } finally {
    clearTimeout(timer);
  }
}
/** Asks the server something, or sends it something when there is a `body`. */
export async function ask<T>(path: string, body?: unknown, read: (text: string) => unknown = JSON.parse): Promise<T> {
  const { res, text } = await talk(path, body === undefined ? undefined : JSON.stringify(body));
  // While the server restarts, the program in front of it answers in its place
  if ([502, 503, 504].includes(res.status)) throw new Unreachable();
  let x: { error?: string; need?: string };
  try {
    x = read(text) as typeof x;
  } catch {
    throw new Unreachable();
  }
  if (!res.ok) {
    // Something stands between the person and the books again, so the door closes over the page. The door asks for the code itself
    if (x.need && path !== 'login') useSession.setState({ need: x.need as Need });
    throw new Refused(res.status, x.error ?? 'تعذر تنفيذ الطلب', x.need);
  }
  return x as T;
}
/** A number of its own for each entry, so that one which is sent twice is recorded once. */
export const newId = () => [...crypto.getRandomValues(new Uint8Array(15))].map(b => b.toString(36).padStart(2, '0')).join('');

export interface Me {
  id: string;
  name: string;
  login: string;
  role: string;
  roleName: string;
  /** For a rep: his card in the books. */
  rep?: string;
  /** Whether the second step is on. */
  code: boolean;
}
/** What stands between the person and the books, in the order it is asked for. */
export type Need = 'setup' | 'login' | 'password' | 'code' | 'books';
export interface Session {
  need?: Need;
  /** The first set-up, at the server itself. */
  here?: boolean;
  /** Where other devices find the system. The page may have been opened at the server itself, by a name that is only good there. */
  at?: string;
  me?: Me;
  /** This device was sent out, by the manager or by its owner. A session that only grew old does not say so. */
  out?: boolean;
  /** For the manager: how many people may enter. */
  people?: number;
  /** For the manager: all that the company has is on the server alone, for a week by now. */
  copyDue?: boolean;
  /** For the manager: the server can have a newer version of the system. */
  newer?: boolean;
  /** For the manager: the link to the tax authority needs a new code, now or before its certificate ends. */
  zatca?: 'link' | 'soon';
  /** The server's clock. */
  now: number;
  version: string;
}
interface SessionState extends Partial<Session> {
  /** Whether the line to the server is open. */
  linked: boolean;
  /** The server has newer screens than this page. */
  stale: boolean;
  /** An entry is on its way, and whether its answer got lost. */
  saving?: { lost: boolean; again: () => void; stop: () => void };
}
export const useSession = create<SessionState>(() => ({ linked: true, stale: false }));
