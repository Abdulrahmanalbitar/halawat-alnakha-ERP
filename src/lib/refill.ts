import type { DB } from '../data/types';
import { orderReady } from './orders';
import { shortages } from './salesOrders';
import { memo, stockByProduct, velocity } from './selectors';
import { onTheWay } from './shipments';

/** Cartons that are ordered from a factory already and are on no truck yet. A draft is no order. */
export const ordered = (db: DB) =>
  memo(db, 'ordered', () => {
    const m = new Map<string, number>();
    for (const o of db.pos)
      if (o.status === 'pending' || orderReady(o)) for (const l of o.lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    return m;
  });
/** What customers wait for, and what neither the shelves nor a truck nor an order at the factory will bring. */
export const unmet = (db: DB, productId: string) =>
  Math.max(0, (shortages(db).get(productId) ?? 0) - (ordered(db).get(productId) ?? 0));
/**
 * What to order of an item, in tens of cartons: what will sell in so many days beyond what is here, on the road and ordered already,
 * and never less than customers wait for.
 */
export function refill(db: DB, productId: string, days: number) {
  const of = (m: Map<string, number>) => m.get(productId) ?? 0,
    left = (stockByProduct(db).get(productId)?.sellable ?? 0) + of(onTheWay(db)) + of(ordered(db));
  return Math.ceil(Math.max(0, of(velocity(db)) * days - left, unmet(db, productId)) / 10) * 10;
}
