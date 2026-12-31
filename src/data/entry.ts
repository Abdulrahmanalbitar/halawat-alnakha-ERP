import type { DB, Role } from './types';
import { complete } from './complete';
import { RULES } from './rules';
import { oddPlace } from './shapes';
import { NOT_ALLOWED, mayAct, mayDo } from '../lib/access';

export class NotAllowed extends Error {
  constructor() {
    super(NOT_ALLOWED);
  }
}
/** Not what any form of this version sends. */
export class OddEntry extends Error {
  constructor(place: string) {
    super(`لم تُقبل البيانات (${place.slice(0, 80)}). حدّث الصفحة وحاول مرة أخرى`);
  }
}

/**
 * Pasted text can carry signs that nobody sees. A phone number copied from WhatsApp often has two around it, and is then not found
 * by its digits; others turn the direction of the words that follow them.
 */
const tidy = (x: unknown): unknown =>
  typeof x === 'string'
    ? x.replace(/[\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[^\P{Cc}\n]/gu, ' ')
    : Array.isArray(x)
      ? x.map(tidy)
      : typeof x === 'object' && x !== null
        ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tidy(v)]))
        : x;

/**
 * Everything that comes before an entry is recorded in the books of a company, on its server or on the owner's own device: whether
 * this person may do it, whether it is written as it should be, what the system adds to it, and whether it fits the books. Nothing
 * is touched on the way, and the entry is ready for the log at the end. Replaying the log never comes through here.
 */
export function prepare(db: DB, role: Role | undefined, t: string, sent: unknown, at: string): unknown {
  if (!mayAct(role, t)) throw new NotAllowed();
  const entry = tidy(sent),
    odd = oddPlace(t, entry);
  if (odd) throw new OddEntry(`${t}: ${odd}`);
  if (!mayDo(role, t, entry, db)) throw new NotAllowed();
  const p = complete(db, role, t, entry, at);
  RULES[t]?.(db, p, { today: at.slice(0, 10), time: at.slice(11, 16) });
  return p;
}
