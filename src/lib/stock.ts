import type { Batch, DB, Product } from '../data/types';
import { OPENING_REF } from '../data/engine';
import { TODAY, addDays } from './dates';
import { memo, salesSpan, stockByProduct, supplierMap, velocity } from './selectors';

/** Freight and duty on top of the factory price, for an item that never came in yet. */
const LANDED = 1.18;
/** Landed cost of a carton: the average of what is in stock, else the last batch, else the product card. */
export const productCosts = (db: DB) =>
  memo(db, 'costs', () => {
    const last = new Map<string, { date: string; cost: number }>(),
      stock = stockByProduct(db);
    for (const b of db.batches)
      if (b.receivedDate >= (last.get(b.productId)?.date ?? ''))
        last.set(b.productId, { date: b.receivedDate, cost: b.unitCost });
    return new Map(
      db.products.map(p => {
        const s = stock.get(p.id)!;
        return [p.id, s.qty ? s.value / s.qty : (last.get(p.id)?.cost ?? p.cost ?? p.costUsd * db.company.usdRate * LANDED)];
      }),
    );
  });
/** Where a batch came from: one of our shipments, a supplier's bill, or the shelves on the first day. */
export const batchOrigin = (ref: string): { label: string; to?: string } =>
  ref === OPENING_REF
    ? { label: OPENING_REF }
    : ref.startsWith('BL-')
      ? { label: `فاتورة ${ref}`, to: '/finance/payables' }
      : { label: ref, to: `/shipments/${ref}` };

/** Who made the batch: the supplier on the bill or the order it came with, else the usual supplier of the item. */
export function batchSupplier(db: DB, b: Batch) {
  const ship = db.shipments.find(s => s.id === b.shipmentId),
    load = ship?.pallets.find(p => p.productId === b.productId && p.poId);
  return supplierMap(db).get(
    db.bills.find(x => x.id === b.shipmentId)?.supplierId ??
      db.pos.find(o => o.id === load?.poId)?.supplierId ??
      (db.products.find(p => p.id === b.productId)!.supplierId || ship?.supplierId || ''),
  );
}

export type MoveClass = 'fast' | 'medium' | 'slow' | 'idle';
export const MOVE_CLASS = {
  fast: { label: 'سريع الدوران', tone: 'ok' },
  medium: { label: 'متوسط الدوران', tone: 'info' },
  slow: { label: 'بطيء الدوران', tone: 'warn' },
  idle: { label: 'راكد', tone: 'bad' },
} as const;
export type StockState = 'out' | 'low' | 'ok';
export const STOCK_STATE = {
  out: { label: 'نفد', tone: 'bad' },
  low: { label: 'منخفض', tone: 'warn' },
  ok: { label: 'متوفر', tone: 'ok' },
} as const;
export const stockState = (sellable: number, min: number): StockState => (sellable <= 0 ? 'out' : sellable <= min ? 'low' : 'ok');

/** Stock that is there but expired, held or under inspection has not run out: it just cannot be sold. */
export const stateLabel = (r: { state: StockState; balance: number }) =>
  r.state === 'out' && r.balance > 0 ? 'غير متاح للبيع' : STOCK_STATE[r.state].label;

export interface TurnRow {
  p: Product;
  opening: number;
  received: number;
  sold: number;
  /** Returns put back, disposals and stock-count differences. */
  other: number;
  balance: number;
  sellable: number;
  value: number;
  state: StockState;
  /** Sold out of everything that was available in the period. */
  rate: number;
  cls: MoveClass;
  rank?: number;
  daily: number;
  suggested: number;
}
/** Days of sales kept on top of the supplier's delivery time. */
const SAFETY_DAYS = 7;
const DEFAULT_LEAD = 30;

/** Stock movement of every product over the last `days` days: what was there, came in, was sold, and how fast it turns. */
export const turnover = (db: DB, days: number): TurnRow[] =>
  memo(db, `turn-${days}`, () => {
    const from = addDays(TODAY, -days),
      stock = stockByProduct(db),
      sm = supplierMap(db),
      span = salesSpan(db, days),
      zero = () => new Map(db.products.map(p => [p.id, 0])),
      sold = zero(),
      received = zero(),
      other = zero();
    const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
    for (const i of db.invoices)
      if (i.status === 'posted' && i.date > from) for (const l of i.lines) add(sold, l.productId, l.qty);
    for (const b of db.batches)
      if (b.receivedDate > from && b.shipmentId !== OPENING_REF) add(received, b.productId, b.qtyReceived);
    for (const c of db.creditNotes) if (c.restock && c.date > from) for (const l of c.lines) add(other, l.productId, l.qty);
    for (const v of db.moves) if (v.date > from && (v.kind === 'dispose' || v.kind === 'adjust')) add(other, v.productId, v.qty);
    const rank = [...sold].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    return db.products.map(p => {
      const s = stock.get(p.id)!,
        out = sold.get(p.id)!,
        inn = received.get(p.id)!,
        oth = other.get(p.id)!,
        opening = Math.max(0, s.qty + out - inn - oth),
        rate = opening + inn > 0 ? out / (opening + inn) : 0,
        daily = out / span;
      return {
        p,
        opening,
        received: inn,
        sold: out,
        other: oth,
        balance: s.qty,
        sellable: s.sellable,
        value: s.value,
        state: stockState(s.sellable, p.minStock),
        rate,
        cls: !out ? 'idle' : rate >= db.plan.fast ? 'fast' : rate >= db.plan.medium ? 'medium' : 'slow',
        rank: out ? rank.findIndex(x => x[0] === p.id) + 1 : undefined,
        daily,
        suggested: Math.ceil(daily * ((sm.get(p.supplierId)?.leadDays ?? DEFAULT_LEAD) + SAFETY_DAYS)),
      };
    });
  });

export interface LowRow {
  p: Product;
  sellable: number;
  balance: number;
  /** Days until the shelf is empty at today's pace; Infinity for an item that is not selling. */
  cover: number;
  state: StockState;
}
/** Items to reorder: they reach their alert limit, or run out within two weeks at the present pace. */
export const lowStock = (db: DB): LowRow[] =>
  memo(db, 'low', () => {
    const stock = stockByProduct(db),
      vel = velocity(db),
      known = new Set(db.batches.map(b => b.productId));
    return db.products
      .filter(p => p.active && known.has(p.id))
      .map(p => {
        const { sellable, qty: balance } = stock.get(p.id)!,
          v = vel.get(p.id) ?? 0;
        return { p, sellable, balance, cover: v > 0 ? sellable / v : Infinity, state: stockState(sellable, p.minStock) };
      })
      .filter(x => x.cover < 14 || (x.p.minStock > 0 && x.state !== 'ok'))
      .sort((a, b) => a.cover - b.cover || a.sellable - b.sellable);
  });
