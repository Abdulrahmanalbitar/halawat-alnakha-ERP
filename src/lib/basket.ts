import type { Customer, DB, OrderLine } from '../data/types';
import { priceFor } from './customers';
import { TODAY, addDays } from './dates';
import { bestOffer } from './offers';
import { freeCartons } from './salesOrders';
import { productMap } from './selectors';

/**
 * An order or a quote while a rep writes it at the customer's. He says how many cartons are paid for; prices and free cartons follow
 * from the customer's price list and the running offers, exactly as on the form in the office.
 */
export interface Want {
  productId: string;
  /** Cartons that the customer pays for. */
  qty: number;
  /** A price that is not the one of his list. Only a quote can ask for it. */
  price?: number;
  /** The line as it was agreed before. While nobody changes it, it keeps its terms, whatever offers run today. */
  was?: OrderLine;
}
type List = Pick<Customer, 'priceList'> | undefined;

export const listPrice = (db: DB, terms: List, productId: string) => priceFor(productMap(db).get(productId), terms);
export const wantOf = (db: DB, l: OrderLine): Want => ({ productId: l.productId, qty: l.qty - freeCartons(db, l), was: l });
/** The line that goes on the paper. */
export function lineOf(db: DB, terms: List, w: Want, quote: boolean): OrderLine {
  const { was, productId, qty } = w;
  if (was && qty === was.qty - freeCartons(db, was) && (w.price ?? was.price) === was.price) return was;
  // A price that was agreed for a quantity counts for that quantity. In a quote it stays, because a quote can be asked for again
  const price = w.price ?? (quote && was ? was.price : listPrice(db, terms, productId)),
    own = quote && was && !was.promoId ? was.discPct : undefined;
  if (own) return { productId, qty, price, discPct: own };
  const x = bestOffer(db, productId, qty);
  return {
    productId,
    qty: x.qty,
    price,
    ...(x.discPct ? { discPct: x.discPct } : {}),
    ...(x.promoId ? { promoId: x.promoId } : {}),
  };
}
/** Puts a quantity in the basket, or takes the item out with zero. */
export const setQty = (all: Want[], productId: string, qty: number): Want[] =>
  !qty
    ? all.filter(w => w.productId !== productId)
    : all.some(w => w.productId === productId)
      ? all.map(w => (w.productId === productId ? { ...w, qty } : w))
      : [...all, { productId, qty }];

// ---------- not finished yet ----------
/** An order that was interrupted: a phone call, an empty battery. It waits on this phone until the end of the next day. */
export interface Draft {
  kind: 'order' | 'quote';
  customerId?: string;
  leadId?: string;
  wants: Want[];
  day?: string;
  note?: string;
  /** Local date and time of the last change. */
  at: string;
}
const PLACE = 'hn-erp-draft-',
  MOST = 5;
const place = (db: DB, repId: string) => `${PLACE}${db.mode}-${repId}`;
type Whose = Pick<Draft, 'kind' | 'customerId' | 'leadId'>;
const same = (a: Whose, b: Whose) =>
  a.kind === b.kind && (a.customerId || '') === (b.customerId || '') && (a.leadId || '') === (b.leadId || '');
export function draftsOf(db: DB, repId: string): Draft[] {
  try {
    const all = JSON.parse(localStorage.getItem(place(db, repId)) ?? '[]') as Draft[],
      pm = productMap(db);
    return all
      .filter(d => d.at.slice(0, 10) >= addDays(TODAY, -1))
      .map(d => ({ ...d, wants: d.wants.filter(w => pm.get(w.productId)?.active && w.qty > 0) }))
      .filter(d => d.wants.length);
  } catch {
    return [];
  }
}
/** Keeps what is written so far, or drops it when nothing is left of it. */
export function keepDraft(db: DB, repId: string, whose: Whose, d?: Omit<Draft, keyof Whose>) {
  try {
    const others = draftsOf(db, repId).filter(x => !same(x, whose)),
      all = d?.wants.length ? [{ ...whose, ...d }, ...others].slice(0, MOST) : others;
    if (all.length) localStorage.setItem(place(db, repId), JSON.stringify(all));
    else localStorage.removeItem(place(db, repId));
  } catch {
    // A full or closed storage must not stop him from writing the order
  }
}
export const draftFor = (db: DB, repId: string, whose: Whose) => draftsOf(db, repId).find(x => same(x, whose));
/** When someone signs out, nothing of his work stays on the device. */
export function dropDrafts() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PLACE)) localStorage.removeItem(k);
    // Forms and pickings that were left half done
    sessionStorage.clear();
  } catch {
    // Nothing was kept then
  }
}
