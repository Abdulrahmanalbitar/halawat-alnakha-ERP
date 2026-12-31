import type { DB, Batch, Invoice, POStatus, Shipment } from '../data/types';
import { ACC, freeOf, ledgerTotals, partyBalances, invoiceOutstanding, billOutstanding, isDebitNature } from '../data/engine';
import { moneyAccounts } from './accounts';
import { TODAY, daysFromToday, addDays, diffDays, fmtDate, fmtDateShort } from './dates';
import { r2 } from './num';

const cache = new WeakMap<DB, Map<string, unknown>>();
/** Memoises a derived view per DB snapshot (the store replaces the DB object after every action). */
export function memo<T>(db: DB, key: string, fn: () => T): T {
  let m = cache.get(db);
  if (!m) {
    m = new Map();
    cache.set(db, m);
  }
  if (!m.has(key)) m.set(key, fn());
  return m.get(key) as T;
}

export type ExpiryBucket = 'expired' | 'd30' | 'd60' | 'd90' | 'ok';
export function expiryInfo(b: Batch) {
  const days = daysFromToday(b.expiryDate);
  const bucket: ExpiryBucket = days <= 0 ? 'expired' : days <= 30 ? 'd30' : days <= 60 ? 'd60' : days <= 90 ? 'd90' : 'ok';
  const total = Math.max(1, diffDays(b.expiryDate, b.productionDate));
  const consumed = Math.min(1, Math.max(0, diffDays(TODAY, b.productionDate) / total));
  return { days, bucket, consumed, remainingPct: 1 - consumed, shelfDays: total };
}
/** The production date as text. Goods can come in without one, and a guess must never be shown as a fact. */
export const madeOn = (b: Batch) => (b.productionUnknown ? 'غير مسجل' : fmtDate(b.productionDate));
export const BUCKET_LABEL: Record<ExpiryBucket, string> = {
  expired: 'منتهية',
  d30: 'خلال 30 يوماً',
  d60: '31 - 60 يوماً',
  d90: '61 - 90 يوماً',
  ok: 'أكثر من 90 يوماً',
};
export const BUCKET_TONE: Record<ExpiryBucket, 'bad' | 'warn' | 'gold' | 'info' | 'ok'> = {
  expired: 'bad',
  d30: 'bad',
  d60: 'warn',
  d90: 'gold',
  ok: 'ok',
};

export const productMap = (db: DB) => memo(db, 'pmap', () => new Map(db.products.map(p => [p.id, p])));
export const customerMap = (db: DB) => memo(db, 'cmap', () => new Map(db.customers.map(c => [c.id, c])));
export const supplierMap = (db: DB) => memo(db, 'smap', () => new Map(db.suppliers.map(s => [s.id, s])));
export const repMap = (db: DB) => memo(db, 'rmap', () => new Map(db.reps.map(r => [r.id, r])));
export const empMap = (db: DB) => memo(db, 'emap', () => new Map(db.employees.map(e => [e.id, e])));
export const batchMap = (db: DB) => memo(db, 'bmap', () => new Map(db.batches.map(b => [b.id, b])));
export const accountMap = (db: DB) => memo(db, 'amap', () => new Map(db.accounts.map(a => [a.code, a])));

export const vanQtyByBatch = (db: DB) =>
  memo(db, 'vanq', () => {
    const m = new Map<string, number>();
    for (const v of db.vanStock) m.set(v.batchId, (m.get(v.batchId) ?? 0) + v.qty);
    return m;
  });
export const stockByProduct = (db: DB) =>
  memo(db, 'stock', () => {
    const m = new Map<string, { qty: number; value: number; batches: number; sellable: number; held: number }>();
    for (const p of db.products) m.set(p.id, { qty: 0, value: 0, batches: 0, sellable: 0, held: 0 });
    for (const b of db.batches) {
      if (b.qty <= 0) continue;
      const s = m.get(b.productId)!;
      s.qty += b.qty;
      s.value += b.qty * b.unitCost;
      s.batches++;
      s.held += b.held ?? 0;
      if (b.status === 'available' && b.expiryDate > TODAY) s.sellable += freeOf(b);
    }
    return m;
  });
/** Days to average sales over: a company in its first weeks has fewer days of sales than the period asks for. */
export const salesSpan = (db: DB, days: number) => {
  const first = memo(db, 'firstsale', () => db.invoices.reduce((a, i) => (!i.opening && i.date < a ? i.date : a), TODAY));
  return Math.min(days, Math.max(7, diffDays(TODAY, first)));
};
/** Average cartons sold per day over the last 30 days, for cover days and reorder points. */
export const velocity = (db: DB) =>
  memo(db, 'vel', () => {
    const from = addDays(TODAY, -30),
      span = salesSpan(db, 30),
      m = new Map<string, number>();
    for (const i of db.invoices)
      if (i.date > from && i.status === 'posted') for (const l of i.lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    for (const [k, v] of m) m.set(k, v / span);
    return m;
  });
export const balances = (db: DB) =>
  memo(db, 'bal', () => {
    const t = ledgerTotals(db);
    const m = new Map<string, number>();
    for (const a of db.accounts) {
      const b = t.get(a.code);
      if (!b) continue;
      m.set(a.code, r2(isDebitNature(a.type) ? b.debit - b.credit : b.credit - b.debit));
    }
    return m;
  });
export const custBalances = (db: DB) => memo(db, 'custbal', () => partyBalances(db, ACC.ar));
export const custAdvances = (db: DB) => memo(db, 'custadv', () => partyBalances(db, ACC.custAdv));
export const suppBalances = (db: DB) =>
  memo(db, 'suppbal', () => {
    const m = partyBalances(db, ACC.ap);
    for (const [k, v] of m) m.set(k, -v);
    return m;
  });
export const repCash = (db: DB) => memo(db, 'repcash', () => partyBalances(db, ACC.repCash));
export const outstanding = (db: DB) => memo(db, 'out', () => invoiceOutstanding(db));
export const billsOut = (db: DB) => memo(db, 'billsout', () => billOutstanding(db));
/** Cartons of each batch on an invoice that did not come back yet. */
export function returnable(db: DB, inv: Pick<Invoice, 'id' | 'lines'>) {
  const m = new Map<string, number>(),
    add = (batchId: string, qty: number) => m.set(batchId, (m.get(batchId) ?? 0) + qty);
  for (const l of inv.lines) add(l.batchId, l.qty);
  for (const n of db.creditNotes) if (n.invoiceId === inv.id) for (const l of n.lines) add(l.batchId, -l.qty);
  return m;
}

/** The first day that has an entry; a company can enter older papers later, so it is not simply the first line. */
export const firstDay = (db: DB) => memo(db, 'first', () => db.journal.reduce((a, j) => (j.date < a ? j.date : a), TODAY));

export const cashPosition = (db: DB) =>
  memo(db, 'cashpos', () => {
    const b = balances(db);
    const rows = moneyAccounts(db).map(a => ({ code: a.code, name: a.name, balance: b.get(a.code) ?? 0 }));
    return { rows, total: r2(rows.reduce((s, r) => s + r.balance, 0)) };
  });

export function salesByDay(db: DB, days: number) {
  return memo(db, `sbd${days}`, () => {
    const out: { date: string; total: number; net: number; count: number; cost: number }[] = [];
    const idx = new Map<string, number>();
    for (let k = days - 1; k >= 0; k--) {
      const d = addDays(TODAY, -k);
      idx.set(d, out.length);
      out.push({ date: d, total: 0, net: 0, count: 0, cost: 0 });
    }
    for (const i of db.invoices) {
      const k = idx.get(i.date);
      if (k === undefined || i.status !== 'posted' || i.opening) continue;
      out[k].total += i.total;
      out[k].net += i.net;
      out[k].count++;
      out[k].cost += i.cost;
    }
    return out.map(o => ({ ...o, total: r2(o.total), net: r2(o.net), cost: r2(o.cost) }));
  });
}
export function salesBetween(db: DB, from: string, to: string) {
  let net = 0,
    total = 0,
    cost = 0,
    count = 0,
    vat = 0;
  for (const i of db.invoices)
    if (i.status === 'posted' && !i.opening && i.date >= from && i.date <= to) {
      net += i.net;
      total += i.total;
      cost += i.cost;
      count++;
      vat += i.vat;
    }
  for (const c of db.creditNotes)
    if (c.date >= from && c.date <= to) {
      net -= c.net;
      total -= c.total;
      vat -= c.vat;
      if (c.restock) cost -= c.lines.reduce((s, l) => s + l.qty * (batchMap(db).get(l.batchId)?.unitCost ?? 0), 0);
    }
  return { net: r2(net), total: r2(total), cost: r2(cost), count, vat: r2(vat), margin: net ? (net - cost) / net : 0 };
}
export function collectionsBetween(db: DB, from: string, to: string) {
  let s = 0;
  for (const v of db.vouchers)
    if (v.kind === 'receipt' && v.status === 'posted' && v.partyType === 'customer' && v.date >= from && v.date <= to)
      s += v.amountSar;
  for (const i of db.invoices)
    if (i.payment !== 'credit' && i.date >= from && i.date <= to && i.status === 'posted') s += i.total;
  return r2(s);
}
export const expiryRows = (db: DB) =>
  memo(db, 'exprows', () => {
    const pm = productMap(db);
    return db.batches
      .filter(b => b.qty > 0 && b.status !== 'disposed')
      .map(b => ({ b, p: pm.get(b.productId)!, ...expiryInfo(b) }))
      .sort((a, z) => a.b.expiryDate.localeCompare(z.b.expiryDate));
  });
export const docExpiry = (d: { expiryDate: string }) => {
  const days = daysFromToday(d.expiryDate);
  return { days, tone: days < 0 ? 'bad' : days <= 30 ? 'bad' : days <= 60 ? 'warn' : days <= 90 ? 'gold' : 'ok' } as const;
};

export type PayState = 'paid' | 'partial' | 'open' | 'overdue';
export const PAY_STATE: Record<PayState, { label: string; tone: 'ok' | 'gold' | 'info' | 'bad' }> = {
  paid: { label: 'مدفوعة', tone: 'ok' },
  partial: { label: 'مدفوعة جزئياً', tone: 'gold' },
  open: { label: 'آجلة', tone: 'info' },
  overdue: { label: 'متأخرة', tone: 'bad' },
};
export function payState(db: DB, inv: { id: string; payment: string; total: number; dueDate: string }): PayState {
  const o = outstanding(db).get(inv.id) ?? 0;
  if (inv.payment !== 'credit' || o <= 0.01) return 'paid';
  return inv.dueDate < TODAY ? 'overdue' : o < inv.total - 0.01 ? 'partial' : 'open';
}
export interface PartyRow {
  date: string;
  memo: string;
  ref?: string;
  kind: string;
  jeId: string;
  debit: number;
  credit: number;
  balance: number;
}
/** Statement of account: every journal line that carries the party, with a running balance. */
export function partyLedger(db: DB, party: string, accounts: string[]): PartyRow[] {
  return memo(db, `pl-${party}-${accounts.join()}`, () => {
    let bal = 0;
    return db.journal
      .filter(j => j.lines.some(l => l.party === party && accounts.includes(l.account)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
      .map(j => {
        const ls = j.lines.filter(l => l.party === party && accounts.includes(l.account));
        const debit = r2(ls.reduce((s, l) => s + l.debit, 0)),
          credit = r2(ls.reduce((s, l) => s + l.credit, 0));
        bal = r2(bal + debit - credit);
        return { date: j.date, memo: j.memo, ref: j.source.ref, kind: j.source.kind, jeId: j.id, debit, credit, balance: bal };
      });
  });
}

/** Held by customs, or still at a border on the day it should arrive: nobody knows the arrival time until the truck is released. */
export const isHeld = (s: Shipment) => s.status === 'customs' || (s.status === 'at_border' && s.eta <= TODAY);
/** Arrival as a headline and a small line under it. */
export const arrival = (s: Shipment): [string, string] =>
  s.deliveredDate
    ? [fmtDateShort(s.deliveredDate), 'وصلت']
    : isHeld(s)
      ? ['بعد الفسح', `المخطط ${fmtDateShort(s.eta)}`]
      : [fmtDateShort(s.eta), s.etaTime];

export const PO_LABEL: Record<POStatus, string> = {
  draft: 'مسودة',
  pending: 'بانتظار الاعتماد',
  approved: 'معتمد',
  loading: 'قيد التحميل',
  shipped: 'في الطريق',
  received: 'مستلم',
  closed: 'مغلق',
};
