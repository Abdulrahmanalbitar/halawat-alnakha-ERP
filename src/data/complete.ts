import type { DB, Role } from './types';
import { freeId } from './opsKit';
import { seesCost, setsPrices } from '../lib/access';
import { countForm, toCount, type CountLine } from '../lib/shipForm';
import { productCosts } from '../lib/stock';

/** Lists whose new records arrive with their number, which someone else may have taken a moment ago. */
const NUMBERED: Record<string, keyof DB> = {
  customerAdd: 'customers',
  promoAdd: 'promotions',
  poAdd: 'pos',
  leaveAdd: 'leaves',
};
const next = (list: { id: string }[], id: string) => {
  const m = /^(.+)-(\d+)$/.exec(id);
  return m && list.some(x => x.id === id) ? freeId(list, m[1], m[2].length) : id;
};

/**
 * What the system adds to an entry before it is recorded, because the screen could not know it or its user may not see it: the
 * number and the time of a document, the cost of goods. `at` is when it happens. The log then keeps the entry with its figures.
 */
export function complete(db: DB, role: Role | undefined, t: string, p: any, at: string): any {
  const [day, time] = at.split('T');
  if (NUMBERED[t]) return { ...p, id: next(db[NUMBERED[t]] as { id: string }[], p.id) };
  switch (t) {
    case 'leadConvert':
      return { ...p, customer: { ...p.customer, id: next(db.customers, p.customer.id) } };
    case 'invoice':
      return { ...p, date: day, time };
    case 'orderInvoice':
      return { ...p, time };
    case 'productSave': {
      const old = db.products.find(x => x.id === p.product.id),
        product = { ...p.product };
      if (!seesCost(role)) Object.assign(product, { cost: old?.cost, costUsd: old?.costUsd ?? 0 });
      if (!setsPrices(role, !old))
        for (const k of ['priceKey', 'priceWholesale', 'priceRetail'] as const) product[k] = old?.[k] ?? 0;
      return { ...p, product };
    }
    case 'stockOpening': {
      if (seesCost(role)) return p;
      const cost = new Map(productCosts(db));
      for (const x of db.pendingStock ?? []) cost.set(x.productId, x.unitCost);
      return { ...p, lines: p.lines.map((l: { productId: string }) => ({ ...l, unitCost: cost.get(l.productId) ?? 0 })) };
    }
    case 'receiveShipment': {
      const { form, claim, note, count: _, ...rest } = p,
        s = db.shipments.find(x => x.id === p.id);
      if (!s) return p;
      if (!Array.isArray(form)) throw new Error('عُدّ الكراتين أولاً');
      // What was loaded is read from the shipment again, whatever the screen says
      const loaded = new Map(countForm(s).map(l => [l.key, l]));
      if ([...loaded.keys()].some(k => !form.some((l: CountLine) => l.key === k))) throw new Error('عُدّ كل ما حُمّل على الشاحنة');
      const lines = (form as CountLine[]).map(l => ({
        ...l,
        was: loaded.get(l.of ?? l.key)?.was ?? '',
        loaded: l.of ? 0 : (loaded.get(l.key)?.loaded ?? 0),
      }));
      return { ...rest, count: toCount(db, s, lines, seesCost(role) ? claim : undefined, note) };
    }
  }
  return p;
}
