import type { DB } from './types';
import { pad } from '../lib/num';

export interface Now {
  today: string;
  time: string;
}
export interface Result {
  ref?: string;
  message?: string;
  /** Audit line: action, entity, document, detail. */
  log?: [string, string, string, string];
}
export type Run = (db: DB, p: any, now: Now) => Result;

/** The next free number of a master record, such as BR-014. */
export const freeId = (list: { id: string }[], prefix: string, width: number) =>
  `${prefix}-${pad(Math.max(0, ...list.filter(x => x.id.startsWith(`${prefix}-`)).map(x => Number(x.id.slice(prefix.length + 1)) || 0)) + 1, width)}`;
export function find<T extends { id: string }>(list: T[], id: string, what: string) {
  const x = list.find(y => y.id === id);
  if (!x) throw new Error(`${what} غير ${what.split(' ')[0].endsWith('ة') ? 'موجودة' : 'موجود'}`);
  return x;
}
/** Changes a record when its id is known, adds it when it is new. */
export function save<T extends { id: string }>(list: T[], x: T, id: () => string) {
  const old = x.id ? list.find(y => y.id === x.id) : undefined;
  if (old) return Object.assign(old, x);
  const y = { ...x, id: x.id || id() };
  list.unshift(y);
  return y;
}
