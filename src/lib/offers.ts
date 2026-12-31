import type { DB, InvoiceLine, Promotion } from '../data/types';
import { TODAY } from './dates';
import { r2 } from './num';
import { memo } from './selectors';

export interface OfferLine {
  /** Cartons that leave the warehouse, the free ones included. */
  qty: number;
  free: number;
  discPct: number;
  promoId?: string;
}
export const isRunning = (p: Promotion, date = TODAY) => p.status === 'active' && p.from <= date && p.to >= date;
export const offerLabel = (p: Promotion) => (p.bonus ? `${p.bonus.buy} + ${p.bonus.free} مجاناً` : `خصم ${p.discPct}%`);

/**
 * What an offer does to a line of `paid` cartons. A quantity offer adds the free cartons and spreads their value as a discount over
 * the whole quantity. ZATCA's guideline on promotional offers treats that as one discounted sale; a line priced at zero can be read
 * as a separate free supply, with VAT due on its market value.
 */
export function offerLine(p: Promotion, paid: number): OfferLine {
  if (!p.bonus) return { qty: paid, free: 0, discPct: p.discPct, promoId: p.id };
  const free = Math.floor(paid / p.bonus.buy) * p.bonus.free;
  return free
    ? { qty: paid + free, free, discPct: (100 * free) / (paid + free), promoId: p.id }
    : { qty: paid, free: 0, discPct: 0 };
}
/** The running offer that saves the customer most at this quantity. */
export function bestOffer(db: DB, productId: string, paid: number): OfferLine {
  let best: OfferLine = { qty: paid, free: 0, discPct: 0 };
  for (const p of db.promotions) {
    if (!isRunning(p) || !p.productIds.includes(productId)) continue;
    const l = offerLine(p, paid);
    if (l.discPct > best.discPct) best = l;
  }
  return best;
}
/** The highest discount that the running offers can give on `qty` cartons, the free ones included. */
export const mostOff = (db: DB, productId: string, qty: number) =>
  Math.max(
    0,
    ...db.promotions
      .filter(p => isRunning(p) && p.productIds.includes(productId))
      .map(({ bonus: b, discPct }) => (b ? (100 * Math.floor(qty / (b.buy + b.free)) * b.free) / qty : discPct)),
  );
export const runningOffer = (db: DB, productId: string) =>
  db.promotions.find(p => isRunning(p) && p.productIds.includes(productId));
/** Cartons still missing to earn the next free ones, when a quantity offer runs on the product. */
export function toNextBonus(db: DB, productId: string, paid: number) {
  const p = db.promotions.find(x => x.bonus && isRunning(x) && x.productIds.includes(productId));
  return p?.bonus ? { missing: p.bonus.buy - (paid % p.bonus.buy), free: p.bonus.free } : undefined;
}
/** 9.090909 -> "9.09%" */
export const discText = (pct: number) => `${+pct.toFixed(2)}%`;
/** Free cartons of a product inside an invoice; the sale can be split over several batches. */
export function freeIn(db: DB, lines: InvoiceLine[], l: InvoiceLine) {
  if (!l.promoId || !db.promotions.find(p => p.id === l.promoId)?.bonus) return 0;
  return Math.round(
    lines.filter(x => x.productId === l.productId && x.promoId === l.promoId).reduce((s, x) => s + (x.qty * x.discPct) / 100, 0),
  );
}

export interface OfferResult {
  cartons: number;
  free: number;
  net: number;
  invoices: number;
  customers: number;
}
/** What each offer really sold: read from the invoice lines that carry it, so no sale is counted twice. */
export const offerResults = (db: DB) =>
  memo(db, 'offers', () => {
    const m = new Map<string, OfferResult & { inv: Set<string>; cust: Set<string> }>();
    const terms = new Map(db.promotions.map(p => [p.id, p]));
    for (const i of db.invoices) {
      if (i.status !== 'posted') continue;
      for (const l of i.lines) {
        if (!l.promoId) continue;
        const x = m.get(l.promoId) ?? { cartons: 0, free: 0, net: 0, invoices: 0, customers: 0, inv: new Set(), cust: new Set() };
        x.cartons += l.qty;
        if (terms.get(l.promoId)?.bonus) x.free += (l.qty * l.discPct) / 100;
        x.net += l.qty * l.price * (1 - l.discPct / 100);
        x.inv.add(i.id);
        x.cust.add(i.customerId);
        m.set(l.promoId, x);
      }
    }
    return new Map<string, OfferResult>(
      [...m].map(([k, x]) => [
        k,
        { cartons: x.cartons, free: Math.round(x.free), net: r2(x.net), invoices: x.inv.size, customers: x.cust.size },
      ]),
    );
  });
