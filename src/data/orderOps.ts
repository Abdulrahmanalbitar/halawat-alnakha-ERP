import type { DB, Invoice, OrderStep, Picked, Quote, SalesOrder } from './types';
import { freeOf, postInvoice } from './engine';
import { arBatches, arCartons, arItems } from '../lib/ar';
import { fmtDate } from '../lib/dates';
import { money } from '../lib/format';
import { sumBy } from '../lib/num';
import { find, freeId, type Now, type Run } from './opsKit';

/** A quote as its form writes it. Its number, its day and what became of it come from the system. */
export type QuoteDraft = Pick<Quote, 'id' | 'customerId' | 'leadId' | 'repId' | 'lines' | 'validTo' | 'note'>;
export type OrderDraft = Pick<SalesOrder, 'id' | 'customerId' | 'repId' | 'lines' | 'deliveryDate' | 'note' | 'quoteId'>;

const step = (db: DB, o: SalesOrder, { today, time }: Now, what: OrderStep['what'], note?: string) =>
  (o.steps ??= []).push({ what, at: `${today}T${time}`, by: db.me.name, ...(note ? { note } : {}) });
const add = (db: DB, x: Omit<SalesOrder, 'id' | 'date' | 'status'>, { today }: Now): SalesOrder => {
  const o: SalesOrder = { ...x, id: freeId(db.orders, `SO-${today.slice(0, 4)}`, 4), date: today, status: 'new' };
  db.orders.unshift(o);
  return o;
};
const buyer = (db: DB, x: Pick<Quote, 'customerId' | 'leadId'>) =>
  (db.customers.find(c => c.id === x.customerId) ?? db.leads.find(l => l.id === x.leadId))?.name ?? '';
const cartons = (lines: { qty: number }[]) => arCartons(sumBy(lines, l => l.qty));

/** What was agreed in an order, from the batches that were picked for it. This is what its invoice says. */
export const itemsOf = (o: Pick<SalesOrder, 'lines' | 'picks'>) =>
  o.lines.flatMap(l =>
    (o.picks ?? [])
      .filter(x => x.productId === l.productId)
      .map(x => ({
        productId: l.productId,
        batchId: x.batchId,
        qty: x.qty,
        price: l.price,
        discPct: l.discPct ?? 0,
        ...(l.promoId ? { promoId: l.promoId } : {}),
      })),
  );

/** What stood aside for an order is for sale again. */
function release(db: DB, o: SalesOrder) {
  if (o.status !== 'ready') return;
  for (const x of o.picks ?? []) {
    const b = find(db.batches, x.batchId, 'الدفعة'),
      held = (b.held ?? 0) - x.qty;
    if (held > 0) b.held = held;
    else delete b.held;
  }
}

/** From the price a customer asks for to the invoice that leaves with his goods. */
export const ORDER_OPS: Record<string, Run> = {
  // ---------- quotes ----------
  quoteSave(db, p: { quote: QuoteDraft; send: boolean }, { today }) {
    const old = p.quote.id ? find(db.quotes, p.quote.id, 'عرض السعر') : undefined,
      status: Quote['status'] = p.send || (old && old.status !== 'draft') ? 'sent' : 'draft',
      q: Quote = old
        ? Object.assign(old, p.quote, { status })
        : { ...p.quote, id: freeId(db.quotes, `QT-${today.slice(0, 4)}`, 4), date: today, status };
    if (!old) db.quotes.unshift(q);
    // A lead who has our prices in his hands is a step further
    const lead = db.leads.find(l => l.id === q.leadId);
    if (status === 'sent' && lead && (lead.stage === 'contact' || lead.stage === 'samples')) lead.stage = 'quote';
    return {
      ref: q.id,
      message: old ? `تم حفظ عرض السعر ${q.id}` : `تم إنشاء عرض السعر ${q.id}`,
      log: [
        old ? 'تعديل عرض سعر' : 'عرض سعر جديد',
        'عرض سعر',
        q.id,
        `${buyer(db, q)}: ${arItems(q.lines.length)}، صالح حتى ${fmtDate(q.validTo)}`,
      ],
    };
  },
  quoteClose(db, p: { id: string; reason: string }) {
    const q = find(db.quotes, p.id, 'عرض السعر');
    Object.assign(q, { status: 'refused', reason: p.reason });
    return { message: `أُغلق عرض السعر ${q.id}`, log: ['إغلاق عرض سعر', 'عرض سعر', q.id, p.reason] };
  },

  // ---------- orders ----------
  orderSave(db, p: { order: OrderDraft; visitId?: string }, now) {
    const old = p.order.id ? find(db.orders, p.order.id, 'الطلب') : undefined,
      o = old ? Object.assign(old, p.order) : add(db, p.order, now),
      quote = db.quotes.find(q => q.id === o.quoteId),
      visit = db.visits.find(v => v.id === p.visitId);
    step(db, o, now, old ? 'edit' : 'new');
    if (!old && quote) Object.assign(quote, { status: 'accepted', orderId: o.id });
    if (visit) Object.assign(visit, { status: 'done', date: now.today, checkIn: now.time, goal: 'order', orderId: o.id });
    return {
      ref: o.id,
      message: old ? `تم حفظ الطلب ${o.id}` : `تم تسجيل الطلب ${o.id}`,
      log: [
        old ? 'تعديل طلب' : 'طلب جديد',
        'طلب',
        o.id,
        `${buyer(db, o)}: ${cartons(o.lines)}، تسليم ${fmtDate(o.deliveryDate)}`,
      ],
    };
  },
  /** What cannot leave now becomes an order of its own, with the prices and the offers of the first. */
  orderSplit(db, p: { id: string; rest: { productId: string; qty: number }[]; deliveryDate: string }, now) {
    const o = find(db.orders, p.id, 'الطلب'),
      later = new Map(p.rest.map(x => [x.productId, x.qty])),
      wait = o.lines.flatMap(l => (later.has(l.productId) ? [{ ...l, qty: later.get(l.productId)! }] : []));
    o.lines = o.lines.flatMap(l => {
      const qty = l.qty - (later.get(l.productId) ?? 0);
      return qty > 0 ? [{ ...l, qty }] : [];
    });
    const { customerId, repId, note, quoteId } = o,
      rest = add(db, { customerId, repId, lines: wait, deliveryDate: p.deliveryDate, note, quoteId, restOf: o.id }, now);
    step(db, o, now, 'edit', `${cartons(wait)} بالطلب ${rest.id}`);
    step(db, rest, now, 'new', `باقي الطلب ${o.id}`);
    return {
      ref: rest.id,
      message: `صار الباقي بالطلب ${rest.id}`,
      log: ['تقسيم طلب', 'طلب', o.id, `${cartons(wait)} إلى ${rest.id}`],
    };
  },
  orderCancel(db, p: { id: string; reason: string }, now) {
    const o = find(db.orders, p.id, 'الطلب');
    release(db, o);
    o.status = 'cancelled';
    step(db, o, now, 'cancelled', p.reason);
    const visit = db.visits.find(v => v.orderId === o.id);
    if (visit) delete visit.orderId;
    return { message: `تم إلغاء الطلب ${o.id}`, log: ['إلغاء طلب', 'طلب', o.id, p.reason] };
  },

  // ---------- in the warehouse ----------
  orderStart(db, p: { id: string }, now) {
    const o = find(db.orders, p.id, 'الطلب');
    o.status = 'picking';
    step(db, o, now, 'picking');
    return { message: `بدأ تجهيز الطلب ${o.id}`, log: ['بدء تجهيز طلب', 'طلب', o.id, buyer(db, o)] };
  },
  /** Everything is off the shelves. From now on these cartons belong to this order. */
  orderPick(db, p: { id: string; picks: Picked[] }, now) {
    const o = find(db.orders, p.id, 'الطلب');
    for (const x of p.picks) {
      const b = find(db.batches, x.batchId, 'الدفعة');
      if (freeOf(b) < x.qty) throw new Error(`الكمية غير متوفرة في الدفعة ${b.lot}`);
      b.held = (b.held ?? 0) + x.qty;
    }
    Object.assign(o, { status: 'ready', picks: p.picks });
    step(db, o, now, 'ready');
    return {
      message: `الطلب ${o.id} جاهز، وكراتينه محجوزة له`,
      log: ['تجهيز طلب', 'طلب', o.id, `${cartons(p.picks)} من ${arBatches(p.picks.length, 'of')}`],
    };
  },
  /** Back to the seller: something is missing or damaged, or the customer wants a change. */
  orderBack(db, p: { id: string; note: string }, now) {
    const o = find(db.orders, p.id, 'الطلب');
    release(db, o);
    delete o.picks;
    o.status = 'new';
    step(db, o, now, 'back', p.note);
    return { message: `رجع الطلب ${o.id} للتعديل`, log: ['إرجاع طلب للتعديل', 'طلب', o.id, p.note] };
  },
  /** The goods leave with their invoice. */
  orderPost(db, p: { id: string; payment: Invoice['payment']; channel: 'warehouse' | 'van' }, now) {
    const o = find(db.orders, p.id, 'الطلب');
    if (o.status !== 'ready' || !o.picks?.length) throw new Error('جهّز الطلب أولاً');
    release(db, o);
    const inv = postInvoice(db, {
      date: now.today,
      time: now.time,
      customerId: o.customerId,
      repId: o.repId || undefined,
      channel: p.channel,
      payment: p.payment,
      items: itemsOf(o),
      user: db.me.name,
      orderId: o.id,
    });
    Object.assign(o, { status: 'delivered', invoiceId: inv.id });
    step(db, o, now, 'delivered');
    const visit = db.visits.find(v => v.orderId === o.id);
    if (visit) Object.assign(visit, { invoiceId: inv.id, amount: inv.total });
    return {
      ref: inv.id,
      message: `تم إصدار الفاتورة ${inv.id} للطلب ${o.id}`,
      log: ['فاتورة من طلب', 'فاتورة', inv.id, `${o.id}: ${money(inv.total)} ر.س`],
    };
  },
};
