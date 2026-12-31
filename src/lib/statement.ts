import type { DB } from '../data/types';
import { ACC } from '../data/engine';
import { TODAY, addMonths, monthKey, monthStart } from './dates';
import { partyLedger, type PartyRow } from './selectors';

/** What a line of a customer's account stands for. */
export const MOVE: Record<string, string | undefined> = {
  invoice: 'فاتورة',
  receipt: 'سند قبض',
  payment: 'سند صرف',
  return: 'مرتجع',
  reversal: 'إلغاء',
  opening: 'رصيد افتتاحي',
};
/** The number of the paper behind a line. An opening balance has none. */
export const paperOf = (r: PartyRow) => (r.ref && /^[A-Z]/.test(r.ref) ? r.ref : '');
export const PERIODS = { recent: 'آخر 3 أشهر', year: 'هذه السنة', all: 'الكل' };
export type Period = keyof typeof PERIODS;

export interface Statement {
  /** The first day that is shown one by one. Everything when there is none. */
  from?: string;
  /** What stood on the account before that day. */
  before?: number;
  rows: PartyRow[];
  /** What he owes now. Below zero, what he has paid ahead. */
  balance: number;
}
/** A customer's account, with what lies before the period as one figure. */
export function statementOf(db: DB, customerId: string, period: Period): Statement {
  const all = partyLedger(db, customerId, [ACC.ar, ACC.custAdv]),
    first = period === 'all' ? '' : period === 'year' ? `${TODAY.slice(0, 4)}-01-01` : monthStart(addMonths(monthKey(TODAY), -2)),
    at = all.findIndex(r => r.date >= first),
    n = at < 0 ? all.length : at;
  return {
    ...(n > 0 && { from: first, before: all[n - 1].balance }),
    rows: all.slice(n),
    balance: all.at(-1)?.balance ?? 0,
  };
}
