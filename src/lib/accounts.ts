import type { Account, DB } from '../data/types';
import { ACC } from '../data/engine';

/** The group that holds the cash box, the banks, cheques and card money. */
const CASH_GROUP = '110';
const NOT_BANK = new Set<string>([ACC.cash, ACC.repCash, ACC.cheques, ACC.mada]);
/** Everything that counts as money at hand, in the order of the chart of accounts. */
export const moneyAccounts = (db: DB) =>
  db.accounts.filter(a => a.parent === CASH_GROUP && !a.isGroup).sort((a, b) => a.code.localeCompare(b.code));
export const bankAccounts = (db: DB) => moneyAccounts(db).filter(a => !NOT_BANK.has(a.code));
export const isBank = (db: DB, code: string) => bankAccounts(db).some(a => a.code === code);
const NOT_OTHER = new Set<string>([ACC.sales, ACC.salesRet, ACC.salesDisc, ACC.retained]);
/** What money can come in for besides sales: other income, the owners, and accounts that were added to those groups. */
export const isOtherIncome = (a?: Account) =>
  !!a && !a.isGroup && (a.parent === '4' || a.parent === '3') && !NOT_OTHER.has(a.code);

/** The first free code for a new account under a group. */
export function nextAccountCode(db: DB, parent: string) {
  const taken = new Set(db.accounts.map(a => a.code)),
    kids = db.accounts.filter(a => a.parent === parent && !a.isGroup).map(a => Number(a.code));
  let n = parent === CASH_GROUP ? Number(ACC.bankNcb) : Math.max(Number(parent.padEnd(4, '0')), ...kids);
  while (taken.has(String(n))) n++;
  return String(n);
}
/** The balances of the first day that were entered for the cash box and the banks, by account. */
export const OPENING_CASH = 'النقدية';
export function openingCash(db: DB) {
  const m = new Map<string, number>();
  for (const j of db.journal)
    if (j.source.kind === 'opening' && j.source.ref === OPENING_CASH)
      for (const l of j.lines) if (l.account !== ACC.capital) m.set(l.account, (m.get(l.account) ?? 0) + l.debit - l.credit);
  return m;
}
