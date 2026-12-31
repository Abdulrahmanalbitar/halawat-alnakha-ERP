import type {
  Batch,
  Customer,
  DB,
  Lead,
  OrderLine,
  OrderStatus,
  OrderStep,
  Picked,
  Product,
  Quote,
  SalesOrder,
  Shipment,
  Visit,
} from '../data/types';
import { batchAvailable, freeOf, invoiceTotals, minExpiry } from '../data/engine';
import { special } from './access';
import { arCartons, arItems } from './ar';
import { defaultPriceList, realCustomers } from './customers';
import { TODAY, addDays, fmtDate, fmtDateShort, weekday } from './dates';
import { customerPlace } from './einvoice/paper';
import { money } from './format';
import { sumBy } from './num';
import { batchMap, customerMap, memo, productMap } from './selectors';
import { roadOf } from './own';

// ---------- in words ----------
export const ORDER_STATE = {
  new: { label: 'بانتظار التجهيز', tone: 'info' },
  picking: { label: 'قيد التجهيز', tone: 'gold' },
  ready: { label: 'جاهز للتسليم', tone: 'plum' },
  delivered: { label: 'سُلّم بفاتورة', tone: 'ok' },
  cancelled: { label: 'ملغى', tone: 'neutral' },
} as const satisfies Record<OrderStatus, unknown>;
export const STEP: Record<OrderStep['what'], string> = {
  new: 'سُجّل الطلب',
  edit: 'عُدّل الطلب',
  picking: 'بدأ التجهيز في المستودع',
  ready: 'جُهّز وحُجزت كراتينه',
  back: 'أُرجع للتعديل',
  delivered: 'خرجت البضاعة بفاتورتها',
  cancelled: 'أُلغي الطلب',
};
export type QuoteState = 'draft' | 'approval' | 'sent' | 'expired' | 'accepted' | 'refused';
export const QUOTE_STATE = {
  draft: { label: 'مسودة', tone: 'neutral' },
  approval: { label: 'بانتظار الموافقة على السعر', tone: 'gold' },
  sent: { label: 'بانتظار رد العميل', tone: 'info' },
  expired: { label: 'انتهت مدته', tone: 'warn' },
  accepted: { label: 'صار طلباً', tone: 'ok' },
  refused: { label: 'لم يتم', tone: 'bad' },
} as const satisfies Record<QuoteState, unknown>;
/** Where a quote stands today. A draft with a price below the list waits for whoever approves sales. */
export const quoteState = (db: DB, q: Quote): QuoteState =>
  q.status === 'accepted' || q.status === 'refused'
    ? q.status
    : q.validTo < TODAY
      ? 'expired'
      : q.status === 'draft' && special(db, q).length
        ? 'approval'
        : (q.status as 'draft' | 'sent');
export const isOpen = (o: Pick<SalesOrder, 'status'>) => o.status !== 'delivered' && o.status !== 'cancelled';

/** The day an order left: its last step. Orders that came with older books have only the day they were promised for. */
export const leftOn = (o: SalesOrder) => o.steps?.findLast(s => s.what === 'delivered')?.at.slice(0, 10) ?? o.deliveryDate;

// ---------- figures ----------
export const totalsOf = (lines: OrderLine[]) => invoiceTotals(lines.map(l => ({ ...l, batchId: '', discPct: l.discPct ?? 0 })));
export const cartonsIn = (lines: { qty: number }[]) => sumBy(lines, l => l.qty);
/** The cartons of a line that a quantity offer gives for nothing. */
export const freeCartons = (db: DB, l: OrderLine) =>
  l.promoId && db.promotions.find(p => p.id === l.promoId)?.bonus ? Math.round((l.qty * (l.discPct ?? 0)) / 100) : 0;

// ---------- who buys ----------
export interface Party {
  id: string;
  name: string;
  /** His part of town and his city. */
  place: string;
  /** What his papers say: the national address once it is known. */
  address: string;
  phone: string;
  contact: string;
  /** His page in the system. */
  to: string;
  vatNo?: string;
  customer?: Customer;
  lead?: Lead;
}
/** The customer or the lead of a quote. A lead who has an account by now is a customer. */
export function partyOf(db: DB, x: { customerId?: string; leadId?: string }): Party | undefined {
  const lead = db.leads.find(l => l.id === x.leadId),
    customer = customerMap(db).get(x.customerId || lead?.customerId || ''),
    who = customer ?? lead;
  if (!who) return;
  return {
    id: who.id,
    name: who.name,
    place: [who.district, who.city].filter(Boolean).join('، '),
    address: customerPlace(who),
    phone: who.phone,
    contact: who.contact,
    to: customer ? `/customers/${customer.id}` : `/customers/leads?id=${who.id}`,
    vatNo: customer?.vatNo,
    customer,
    lead: customer ? undefined : lead,
  };
}
/** The price list and the shelf-life rule that count for someone who has no account yet. */
export const termsFor = (p: Party | undefined): Pick<Customer, 'priceList' | 'minShelfPct'> | undefined =>
  p?.customer ?? (p?.lead && { priceList: defaultPriceList(p.lead.type), minShelfPct: 0 });

// ---------- whether the goods are there ----------
interface Shelf {
  b: Batch;
  left: number;
}
interface Coming {
  ship: Pick<Shipment, 'id' | 'eta'>;
  expiryDate: string;
  left: number;
}
export interface Supply {
  /** Batches that are open for sale, the one that expires first in front. */
  here: Map<string, Shelf[]>;
  /** Goods on the trucks, the one that arrives first in front. */
  road: Map<string, Coming[]>;
}
/** Where the cartons of one line come from. */
export interface Cover {
  here: number;
  road: { ship: Coming['ship']; qty: number }[];
  /** Neither in the warehouse nor on a truck. */
  missing: number;
  /** Cartons on the shelves that this customer would refuse, because too little of their life is left. */
  old: number;
}
const push = <T>(m: Map<string, T[]>, k: string, x: T) => {
  const list = m.get(k);
  if (list) list.push(x);
  else m.set(k, [x]);
};
const later = (a: string, b: string) => (a > b ? a : b);
export const byExpiry = (a: Batch, b: Batch) =>
  a.expiryDate.localeCompare(b.expiryDate) || a.receivedDate.localeCompare(b.receivedDate);
function supplyOf(db: DB): Supply {
  const here = new Map<string, Shelf[]>(),
    road = new Map<string, Coming[]>();
  for (const b of [...db.batches].sort(byExpiry))
    if (batchAvailable(b) && b.expiryDate > TODAY) push(here, b.productId, { b, left: freeOf(b) });
  for (const s of [...(db.road ?? roadOf(db))].sort((a, b) => a.eta.localeCompare(b.eta)))
    for (const l of s.lots) push(road, l.productId, { ship: s, expiryDate: l.expiryDate, left: l.cartons });
  return { here, road };
}
type Terms = { minShelfPct: number } | undefined;
/** Whether goods that expire on this date can still go to a customer on a day. */
const lasts = (p: Product, c: Terms, expiry: string, day: string) =>
  expiry > day && expiry >= minExpiry(p, c as Customer | undefined, day);
/** Takes the cartons of a line out of what is left, first expired first out, and with the life that this customer asks for. */
function take(s: Supply, p: Product, c: Terms, qty: number, day: string): Cover {
  const out: Cover = { here: 0, road: [], missing: qty, old: 0 };
  for (const x of s.here.get(p.id) ?? []) {
    if (!lasts(p, c, x.b.expiryDate, day)) {
      out.old += x.left;
      continue;
    }
    const n = Math.min(out.missing, x.left);
    if (n <= 0) continue;
    x.left -= n;
    out.here += n;
    out.missing -= n;
  }
  for (const x of s.road.get(p.id) ?? []) {
    const n = Math.min(out.missing, x.left),
      on = later(day, x.ship.eta);
    if (n <= 0 || (x.expiryDate && !lasts(p, c, x.expiryDate, on))) continue;
    x.left -= n;
    out.missing -= n;
    const same = out.road.find(r => r.ship === x.ship);
    if (same) same.qty += n;
    else out.road.push({ ship: x.ship, qty: n });
  }
  return out;
}
/** The one that is due first, then the older one. */
const inTurn = (a: Pick<SalesOrder, 'id' | 'deliveryDate'>, b: Pick<SalesOrder, 'id' | 'deliveryDate'>) =>
  a.deliveryDate.localeCompare(b.deliveryDate) || a.id.localeCompare(b.id);
/** Orders that wait for their goods, in the order in which they are served. */
export const waiting = (db: DB) =>
  memo(db, 'waiting', () => db.orders.filter(o => o.status === 'new' || o.status === 'picking').sort(inTurn));
/** Shares what is on the shelves and on the road among the orders that wait. `except`: an order that is being written again. */
export const allocate = (db: DB, except = '') =>
  memo(db, `alloc-${except}`, () => {
    const left = supplyOf(db),
      pm = productMap(db),
      cm = customerMap(db),
      covers = new Map<string, Cover[]>(),
      // A rep does not see the orders of the others, but their goods are promised all the same
      line = [
        ...waiting(db).map(o => ({
          id: o.id,
          deliveryDate: o.deliveryDate,
          lines: o.lines,
          terms: cm.get(o.customerId) as Terms,
        })),
        ...(db.others ?? []).map(({ minShelfPct, ...o }) => ({ ...o, terms: { minShelfPct } })),
      ].sort(inTurn);
    for (const o of line)
      if (o.id !== except)
        covers.set(
          o.id,
          o.lines.map(l => take(left, pm.get(l.productId)!, o.terms, l.qty, later(TODAY, o.deliveryDate))),
        );
    return { covers, left };
  });
/** Where the cartons of a new line would come from, once the orders before it have theirs. */
export function coverFor(db: DB, x: { productId: string; qty: number; day: string; terms?: Terms; except?: string }): Cover {
  const { left } = allocate(db, x.except),
    copy = <T extends object>(m: Map<string, T[]>) => new Map([[x.productId, (m.get(x.productId) ?? []).map(y => ({ ...y }))]]);
  return take(
    { here: copy(left.here), road: copy(left.road) },
    productMap(db).get(x.productId)!,
    x.terms,
    x.qty,
    later(TODAY, x.day),
  );
}
/** What can still be promised of an item: on the shelves, as far as this customer would take it on that day, and on the trucks. */
export function canPromise(db: DB, p: Product, x: { terms?: Terms; day?: string; except?: string } = {}) {
  const { left } = allocate(db, x.except),
    day = later(TODAY, x.day ?? TODAY),
    shelf = left.here.get(p.id) ?? [],
    good = shelf.filter(y => lasts(p, x.terms, y.b.expiryDate, day)),
    here = sumBy(good, y => y.left),
    road = (left.road.get(p.id) ?? []).filter(y => y.left > 0);
  return {
    here,
    old: sumBy(shelf, y => y.left) - here,
    road: sumBy(road, y => y.left),
    /** The date on the cartons that would go out first, and the day the next truck with this item is due. */
    expiry: good.find(y => y.left > 0)?.b.expiryDate,
    eta: road[0]?.ship.eta,
  };
}
/** Cartons that customers wait for and that nobody has taken off the shelves yet. */
export const promised = (db: DB) =>
  memo(db, 'promised', () => {
    const m = new Map<string, number>();
    for (const o of [...waiting(db), ...(db.others ?? [])])
      for (const l of o.lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    return m;
  });
/** How much of its order each item still misses, over all orders that wait. This is what has to be bought. */
export const shortages = (db: DB) =>
  memo(db, 'shortages', () => {
    const m = new Map<string, number>(),
      { covers } = allocate(db);
    for (const o of waiting(db))
      covers.get(o.id)!.forEach((c, i) => {
        const id = o.lines[i].productId;
        if (c.missing) m.set(id, (m.get(id) ?? 0) + c.missing);
      });
    return m;
  });

export interface Fill {
  /** `held`: off the shelves already. `stopped`: one of its batches may not be sold any more. */
  state: 'held' | 'stopped' | 'here' | 'road' | 'short';
  here: number;
  all: number;
  missing: number;
  /** When the last truck that it needs arrives, and whether that is after the day it was promised for. */
  arrives?: string;
  late?: boolean;
}
/** Batches that an order was prepared from, and that cannot leave now: stopped, recalled, or too old for this customer. */
export function stoppedPicks(db: DB, o: SalesOrder) {
  const bm = batchMap(db),
    pm = productMap(db),
    c = customerMap(db).get(o.customerId);
  return (o.picks ?? []).filter(x => {
    const b = bm.get(x.batchId),
      p = pm.get(x.productId);
    return !b || !p || b.status !== 'available' || b.expiryDate <= TODAY || b.expiryDate < minExpiry(p, c, TODAY);
  });
}
/** Whether the goods of an open order are there. */
export function fillOf(db: DB, o: SalesOrder): Fill | undefined {
  const all = cartonsIn(o.lines);
  if (o.status === 'ready') {
    const stopped = o.picks ? stoppedPicks(db, o).length > 0 : true;
    return { state: stopped ? 'stopped' : 'held', here: all, all, missing: 0 };
  }
  const covers = allocate(db).covers.get(o.id);
  if (!covers) return;
  const missing = sumBy(covers, c => c.missing),
    here = sumBy(covers, c => c.here),
    arrives = covers
      .flatMap(c => c.road.map(r => r.ship.eta))
      .sort()
      .at(-1);
  return {
    state: missing ? 'short' : arrives ? 'road' : 'here',
    here,
    all,
    missing,
    arrives,
    late: !!arrives && later(TODAY, arrives) > o.deliveryDate,
  };
}
/** When a truck is expected. One that is past its day has no other date until someone writes one. */
export const arrival = (eta: string) => (eta < TODAY ? `كان موعدها ${fmtDateShort(eta)}` : `تصل ${fmtDateShort(eta)}`);
/** The same in a few words. */
export function fillText(db: DB, o: SalesOrder) {
  const f = fillOf(db, o);
  return (
    f &&
    ({
      held: { tone: 'ok', text: 'كراتينه محجوزة' },
      stopped: { tone: 'bad', text: 'دفعة موقوفة، تحتاج تبديلاً' },
      here: { tone: 'ok', text: 'البضاعة موجودة' },
      road: { tone: f.late ? 'warn' : 'info', text: `الباقي مع الشاحنة، ${arrival(f.arrives ?? '')}` },
      short: { tone: 'bad', text: `ينقص ${arCartons(f.missing)}` },
    }[f.state] as { tone: 'ok' | 'bad' | 'warn' | 'info'; text: string })
  );
}

/** What a visit or a call ended with: goods sold on the spot, or an order that is delivered later. */
export function dealOf(db: DB, v: Visit): { to: string; total: number; order?: boolean } | undefined {
  if (v.invoiceId) return { to: `/sales/invoices/${v.invoiceId}`, total: v.amount ?? 0 };
  const o = v.orderId && db.orders.find(x => x.id === v.orderId);
  return o ? { to: `/sales/orders/${o.id}`, total: totalsOf(o.lines).total, order: true } : undefined;
}

// ---------- picking ----------
/** The batches that may go to the customer of an order, the one that expires first in front. */
export function pickable(db: DB, o: SalesOrder, productId: string): Batch[] {
  const day = later(TODAY, o.deliveryDate),
    p = productMap(db).get(productId);
  if (!p) return [];
  const earliest = minExpiry(p, customerMap(db).get(o.customerId), day);
  return db.batches
    .filter(b => b.productId === productId && batchAvailable(b) && b.expiryDate > day && b.expiryDate >= earliest)
    .sort(byExpiry);
}
/** What to take off the shelves for an order, first expired first out, and what is not there. */
export function pickPlan(db: DB, o: SalesOrder) {
  const picks: Picked[] = [],
    short = new Map<string, number>();
  for (const l of o.lines) {
    let need = l.qty;
    for (const b of pickable(db, o, l.productId)) {
      if (!need) break;
      const qty = Math.min(need, freeOf(b));
      picks.push({ productId: l.productId, batchId: b.id, qty });
      need -= qty;
    }
    if (need) short.set(l.productId, need);
  }
  return { picks, short };
}

// ---------- dates ----------
/** The next day on which goods leave: nothing is delivered on a Friday. */
export const nextDelivery = (from = TODAY) => {
  const day = addDays(from, 1);
  return weekday(day) === 5 ? addDays(day, 1) : day;
};
/** Days that a new quote is good for. */
export const QUOTE_DAYS = 14;

// ---------- what goes to the customer ----------
const greeting = (p: Party | undefined) => `السلام عليكم${p?.contact ? ` ${p.contact}` : ''}،`;
const lineText = (db: DB, l: OrderLine) => {
  const free = freeCartons(db, l),
    paid = l.qty - free,
    off = !free && l.discPct ? ` بخصم ${+l.discPct.toFixed(2)}%` : '';
  return `• ${productMap(db).get(l.productId)?.name}: ${arCartons(paid)}${free ? ` و${arCartons(free)} مجاناً` : ''} × ${money(l.price)} ر.س${off}`;
};
export function quoteMessage(db: DB, q: Quote) {
  return [
    greeting(partyOf(db, q)),
    `عرض السعر ${q.id} من ${db.company.name}:`,
    '',
    ...q.lines.map(l => lineText(db, l)),
    '',
    `الإجمالي ${money(totalsOf(q.lines).total)} ر.س شامل ضريبة القيمة المضافة.`,
    `العرض صالح حتى ${fmtDate(q.validTo)}.`,
    ...(q.note ? ['', q.note] : []),
  ].join('\n');
}
/** Tells the customer that his order is written down, or that it is on its way. */
export function orderMessage(db: DB, o: SalesOrder) {
  const ready = o.status === 'ready';
  return [
    greeting(partyOf(db, o)),
    ready ? `طلبكم ${o.id} جاهز، ونسلّمه ${fmtDate(o.deliveryDate)}:` : `سجّلنا طلبكم ${o.id} لدى ${db.company.name}:`,
    '',
    ...o.lines.map(l => lineText(db, l)),
    '',
    `الإجمالي ${money(totalsOf(o.lines).total)} ر.س شامل ضريبة القيمة المضافة.`,
    ...(ready ? [] : [`موعد التسليم ${fmtDate(o.deliveryDate)}.`]),
  ].join('\n');
}
/** What an order holds, on one line. */
export const orderBrief = (o: Pick<SalesOrder, 'lines'>) => `${arItems(o.lines.length)} · ${arCartons(cartonsIn(o.lines))}`;
/** Customers whose name can stand on an order. */
export const buyers = (db: DB) => memo(db, 'buyers', () => realCustomers(db).sort((a, b) => a.name.localeCompare(b.name, 'ar')));

/** What a customer buys, the most frequent item first, and what he took the last time without the free cartons. */
export const habits = (db: DB, customerId: string) =>
  memo(db, `habits-${customerId}`, () => {
    const mine = db.invoices.filter(i => i.customerId === customerId && i.status === 'posted' && !i.opening),
      often = new Map<string, number>();
    for (const i of mine) for (const id of new Set(i.lines.map(l => l.productId))) often.set(id, (often.get(id) ?? 0) + 1);
    const last = mine.at(-1),
      paid = new Map<string, number>();
    for (const l of last?.lines ?? []) paid.set(l.productId, (paid.get(l.productId) ?? 0) + l.qty - freeCartons(db, l));
    return {
      usual: [...often].sort((a, b) => b[1] - a[1]).map(([id]) => id),
      last: last && {
        id: last.id,
        date: last.date,
        lines: [...paid].map(([productId, qty]) => ({ productId, qty: Math.round(qty) })),
      },
    };
  });
