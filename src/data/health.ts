import type { DB, JournalEntry } from './types';
import { ACC, billOutstanding, invoiceOutstanding, ledgerTotals } from './engine';
import { isNote, voided } from '../lib/einvoice/paper';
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
/** Cartons that the orders which are ready have taken aside, by batch. */
const setAside = (db: DB) => {
  const m = new Map<string, number>();
  for (const o of db.orders)
    if (o.status === 'ready') for (const x of o.picks ?? []) m.set(x.batchId, (m.get(x.batchId) ?? 0) + x.qty);
  return m;
};
/**
 * The rules that every operation has to keep: entries in balance, stock equal to its account, what each customer and supplier owes
 * or is owed equal to the accounts that sum them up, and as many cartons set aside as the orders that wait for them hold. Returns
 * the first rule that is broken.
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
  const aside = setAside(db);
  if (db.batches.some(b => (b.held ?? 0) !== (aside.get(b.id) ?? 0) || (b.held ?? 0) > b.qty))
    return 'الكراتين المحجوزة لا تساوي الطلبات الجاهزة';
}

/** What a company reads off its books: balances, stock, what is owed, its shipments and its tax invoices. */
export const figures = (db: DB) => {
  const owed = (m: Map<string, number>) => Object.fromEntries([...m].filter(([, v]) => v)),
    taxed = [...db.invoices, ...db.creditNotes].filter(d => d.zatca.issued || voided(db, d));
  return {
    accounts: Object.fromEntries(
      [...ledgerTotals(db)].sort(([a], [b]) => a.localeCompare(b)).map(([code, t]) => [code, [r2(t.debit), r2(t.credit)]]),
    ),
    stock: db.batches.map(b =>
      [b.id, b.productId, b.lot, b.qty, b.unitCost, b.expiryDate, b.status, ...(b.held ? [`held ${b.held}`] : [])].join(' '),
    ),
    customers: owed(invoiceOutstanding(db)),
    suppliers: owed(billOutstanding(db)),
    shipments: db.shipments.map(s => [s.id, s.status, s.cartons, s.eta, s.costs.length].join(' ')),
    // Books from before there were orders, or tax invoices, look the same as they did
    ...(db.orders.length + db.quotes.length > 0 && {
      orders: db.orders.map(o =>
        [
          o.id,
          o.customerId,
          o.status,
          o.deliveryDate,
          o.invoiceId ?? '-',
          ...o.lines.map(l => `${l.productId}x${l.qty}@${l.price}`),
        ].join(' '),
      ),
      quotes: db.quotes.map(q => [q.id, q.customerId || q.leadId, q.status, q.validTo, q.orderId ?? '-'].join(' ')),
    }),
    ...(taxed.length > 0 && {
      papers: taxed.map(d =>
        [d.id, isNote(d) ? (d.of ?? d.invoiceId) : d.kind, d.zatca.status, d.zatca.issued ?? '-', d.zatca.again ?? 0].join(' '),
      ),
    }),
    records: { journal: db.journal.length, invoices: db.invoices.length, vouchers: db.vouchers.length, audit: db.audit.length },
  };
};
