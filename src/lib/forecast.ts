import type { DB, Product } from '../data/types';
import { TODAY, diffDays } from './dates';
import { stockByProduct } from './selectors';

const WEEKS = 12;
const SAFETY_DAYS = 21;

export interface Forecast {
  product: Product;
  /** Cartons sold per week, oldest first. */
  weekly: number[];
  /** Direction of the last 12 weeks, between -25% and +25%. */
  trend: number;
  next30: number;
  stock: number;
  /** Days until the sellable stock runs out, or null when the product does not sell. */
  coverDays: number | null;
  /** Suggested order, in tens of cartons: covers the supplier's lead time plus three weeks. */
  suggested: number;
}

/** Expected demand for the next 30 days from the last 12 weeks. The trend is damped, so one large order does not distort it. */
export function forecast(db: DB): Forecast[] {
  const stock = stockByProduct(db),
    lead = new Map(db.suppliers.map(s => [s.id, s.leadDays])),
    weekly = new Map(db.products.map(p => [p.id, Array.from({ length: WEEKS }, () => 0)]));
  for (const i of db.invoices) {
    const age = diffDays(TODAY, i.date);
    if (i.status !== 'posted' || age < 0 || age >= WEEKS * 7) continue;
    for (const l of i.lines) weekly.get(l.productId)![WEEKS - 1 - Math.floor(age / 7)] += l.qty;
  }
  const midX = (WEEKS - 1) / 2,
    varX = Array.from({ length: WEEKS }, (_, x) => (x - midX) ** 2).reduce((a, b) => a + b, 0);
  return db.products
    .map(product => {
      const w = weekly.get(product.id)!,
        avg = w.reduce((a, b) => a + b, 0) / WEEKS,
        slope = w.reduce((s, y, x) => s + (x - midX) * (y - avg), 0) / varX,
        trend = Math.max(-0.25, Math.min(0.25, avg ? (slope * (WEEKS / 2)) / avg : 0)),
        recent = w.slice(-4).reduce((a, b) => a + b, 0) / 4,
        next30 = Math.round((recent * 0.6 + avg * 0.4) * (1 + trend * 0.6) * (30 / 7)),
        s = stock.get(product.id)!.sellable,
        days = (lead.get(product.supplierId) ?? 20) + SAFETY_DAYS;
      return {
        product,
        weekly: w,
        trend,
        next30,
        stock: s,
        coverDays: next30 ? Math.floor((s * 30) / next30) : null,
        suggested: Math.max(0, Math.ceil(((next30 / 30) * days - s) / 10) * 10),
      };
    })
    .sort((a, b) => b.suggested - a.suggested);
}
