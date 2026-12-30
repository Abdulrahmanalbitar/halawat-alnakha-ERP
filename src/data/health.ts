import type { DB, JournalEntry } from './types';
import { ACC, billOutstanding, invoiceOutstanding, ledgerTotals } from './engine';
import { r2 } from '../lib/num';

const total = (n: Iterable<number>) => {
  let t = 0;
  for (const x of n) t += x;
  return t;
};
/** Asked of every entry after every operation, so it takes no memory. */
const uneven = (j: JournalEntry) => {
  let t = 0;
  for (const l of j.lines) t += l.debit - l.credit;
  return !(Math.abs(t) < 0.006);
};
/**
 * The three rules that every operation has to keep: entries in balance, stock equal to its account, and what each customer and
 * supplier owes or is owed equal to the accounts that sum them up. Returns the first rule that is broken.
 */
export function unsound(db: DB): string | undefined {
  const t = ledgerTotals(db),
    bal = (code: string) => (t.get(code)?.debit ?? 0) - (t.get(code)?.credit ?? 0),
    off = (a: number, b: number, by: number) => !(Math.abs(a - b) < by);
  if (db.journal.some(uneven)) return 'قيد غير متوازن';
  if (off(total([...t.values()].map(x => x.debit - x.credit)), 0, 0.05)) return 'ميزان المراجعة غير متوازن';
  if (db.batches.some(b => !(b.qty >= 0))) return 'كمية دفعة أقل من صفر';
  if (off(total(db.batches.map(b => b.qty * b.unitCost)), bal(ACC.inventory), 0.5)) return 'قيمة المخزون لا تساوي حسابه';
  if (off(total([...invoiceOutstanding(db).values()].filter(v => v > 0)), bal(ACC.ar), 0.5)) return 'ذمم العملاء لا تساوي حسابها';
  if (off(total(billOutstanding(db).values()), -bal(ACC.ap), 0.5)) return 'ذمم الموردين لا تساوي حسابها';
}

/** What a company reads off its books: balances, stock, what is owed, and its shipments. */
export const figures = (db: DB) => {
  const owed = (m: Map<string, number>) => Object.fromEntries([...m].filter(([, v]) => v));
  return {
    accounts: Object.fromEntries(
      [...ledgerTotals(db)].sort(([a], [b]) => a.localeCompare(b)).map(([code, t]) => [code, [r2(t.debit), r2(t.credit)]]),
    ),
    stock: db.batches.map(b => [b.id, b.productId, b.lot, b.qty, b.unitCost, b.expiryDate, b.status].join(' ')),
    customers: owed(invoiceOutstanding(db)),
    suppliers: owed(billOutstanding(db)),
    shipments: db.shipments.map(s => [s.id, s.status, s.cartons, s.eta, s.costs.length].join(' ')),
    records: { journal: db.journal.length, invoices: db.invoices.length, vouchers: db.vouchers.length, audit: db.audit.length },
  };
};
