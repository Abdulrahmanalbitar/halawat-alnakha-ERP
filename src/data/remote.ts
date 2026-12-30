import { create } from 'zustand';
import { dayInRiyadh, iso } from '../lib/dates';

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

const PATIENCE = 30_000;
/** Asks the server something, or sends it something when there is a `body`. */
export async function ask<T>(path: string, body?: unknown, read: (text: string) => unknown = JSON.parse): Promise<T> {
  let res: Response, text: string;
  try {
    res = await fetch(`/api/${path}`, {
      signal: AbortSignal.timeout(PATIENCE),
      ...(body === undefined
        ? {}
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    text = await res.text();
  } catch {
    throw new Unreachable();
  }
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
  /** Whether the second step is on. */
  code: boolean;
}
/** What stands between the person and the books, in the order it is asked for. */
export type Need = 'setup' | 'login' | 'password' | 'code' | 'books';
export interface Session {
  need?: Need;
  /** The first set-up, at the server itself. */
  here?: boolean;
  me?: Me;
  /** For the manager: how many people may enter. */
  people?: number;
  /** The server's clock. */
  now: number;
  version: string;
}
interface SessionState extends Partial<Session> {
  /** How far the clock of this device is from the server's. */
  skew: number;
  /** Whether the line to the server is open. */
  linked: boolean;
  /** The server has newer screens than this page. */
  stale: boolean;
  /** An entry is on its way, and whether its answer got lost. */
  saving?: { lost: boolean; again: () => void; stop: () => void };
}
export const useSession = create<SessionState>(() => ({ skew: 0, linked: true, stale: false }));
/** The day it is, by the server's clock where there is one: the clock of a phone can be wrong. */
export const dayNow = () => (SERVER ? dayInRiyadh(Date.now() + useSession.getState().skew) : iso(new Date()));
