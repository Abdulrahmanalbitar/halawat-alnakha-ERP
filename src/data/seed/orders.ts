import type { AuditEntry, Customer, DB, OrderLine, OrderStep, Picked, Product, Quote, SalesOrder } from '../types';
import { minExpiry, pickFEFO } from '../engine';
import { arCartons, arItems, arVisits } from '../../lib/ar';
import { D, TODAY, addDays, fmtDate, weekday } from '../../lib/dates';
import { priceFor } from '../../lib/customers';
import { bestOffer } from '../../lib/offers';
import { makeRng } from '../../lib/rng';
import { pad, sumBy } from '../../lib/num';

const KEEPER = 'جمال الكردي',
  SELLER = 'ريم الشهري',
  PLANNER = 'لينا الأحمد';
const tens = (n: number) => Math.ceil(n / 10) * 10;
/** The nearest day on or after this one on which the company works. */
const workday = (d: string) => (weekday(d) === 5 ? addDays(d, 1) : d);

/**
 * Sample quotes and orders, one for each thing that can happen to them: an offer that waits for its answer, one that ends tomorrow,
 * a price that waits for approval; goods that stand ready, goods that a truck still brings, and goods that are nowhere.
 */
export function buildOrders(db: DB) {
  const rng = makeRng(88010),
    year = TODAY.slice(0, 4),
    who = (id: string) => db.reps.find(r => r.id === id)?.name ?? SELLER,
    // Shops that buy on credit and still have room for an order
    shops = db.customers.filter(c => c.creditLimit > 20000 && c.status === 'active' && c.repId && c.type !== 'جملة'),
    used = new Set<string>(),
    shop = () => {
      const free = shops.filter(c => !used.has(c.id)),
        c = rng.pick(free.length ? free : shops);
      used.add(c.id);
      return c;
    },
    there = (p: Product, c: Customer, day: string) => {
      const want = 1e6;
      return want - pickFEFO(db, p.id, want, day, minExpiry(p, c, day)).short;
    },
    line = (p: Product, c: Customer, paid: number): OrderLine => {
      const { qty, discPct, promoId } = bestOffer(db, p.id, paid);
      return { productId: p.id, qty, price: priceFor(p, c), ...(discPct ? { discPct, promoId } : {}) };
    };
  /** Items that are on the shelves for this customer, a small part of each. */
  const goods = (c: Customer, day: string, n: number) =>
    db.products
      .map(p => ({ p, free: there(p, c, day), at: rng.next() }))
      .filter(x => x.free >= 40)
      .sort((a, b) => a.at - b.at)
      .slice(0, n)
      .map(x => line(x.p, c, Math.min(rng.int(8, 24), Math.floor(x.free / 4))));

  // ---------- orders ----------
  let no = 880;
  const add = (o: Omit<SalesOrder, 'id'>) => {
    const x: SalesOrder = { id: `SO-${year}-${pad(no++, 4)}`, ...o };
    db.orders.unshift(x);
    return x;
  };
  const steps = (...list: [what: OrderStep['what'], day: string, time: string, by: string, note?: string][]): OrderStep[] =>
    list.map(([what, day, time, by, note]) => ({ what, at: `${day}T${time}`, by, ...(note ? { note } : {}) }));

  // Two that left with their invoices: read back from the invoices, so that both say the same
  const sent = db.invoices
    .filter(i => i.channel === 'warehouse' && i.payment === 'credit' && !i.opening && i.date >= D(-12) && i.date < TODAY)
    .slice(-2);
  for (const i of sent) {
    const lines = new Map<string, OrderLine>();
    for (const l of i.lines) {
      const x = lines.get(l.productId);
      if (x) x.qty += l.qty;
      else
        lines.set(l.productId, {
          productId: l.productId,
          qty: l.qty,
          price: l.price,
          ...(l.discPct ? { discPct: l.discPct, promoId: l.promoId } : {}),
        });
    }
    const day = addDays(i.date, -1),
      c = db.customers.find(x => x.id === i.customerId)!,
      o = add({
        date: day,
        customerId: c.id,
        repId: i.repId ?? c.repId,
        lines: [...lines.values()],
        deliveryDate: i.date,
        status: 'delivered',
        picks: i.lines.map(l => ({ productId: l.productId, batchId: l.batchId, qty: l.qty })),
        invoiceId: i.id,
        steps: steps(
          ['new', day, '11:20', who(i.repId ?? c.repId)],
          ['picking', day, '14:05', KEEPER],
          ['ready', day, '14:50', KEEPER],
          ['delivered', i.date, i.time, SELLER],
        ),
      });
    i.orderId = o.id;
    used.add(c.id);
  }

  {
    const c = shop(),
      day = workday(D(1));
    add({
      date: D(-3),
      customerId: c.id,
      repId: c.repId,
      lines: goods(c, day, 2),
      deliveryDate: day,
      status: 'cancelled',
      steps: steps(
        ['new', D(-3), '12:10', who(c.repId)],
        ['cancelled', D(-2), '09:30', SELLER, 'أجّل العميل الطلبية إلى الشهر القادم'],
      ),
    });
  }
  // Prepared: these cartons belong to somebody already
  for (const [k, day] of [TODAY, workday(D(1))].entries()) {
    const c = shop(),
      lines = goods(c, day, 3 + k),
      picks: Picked[] = [];
    for (const l of lines) {
      const p = db.products.find(x => x.id === l.productId)!;
      for (const { batch: b, qty } of pickFEFO(db, p.id, l.qty, day, minExpiry(p, c, day)).picks) {
        b.held = (b.held ?? 0) + qty;
        picks.push({ productId: p.id, batchId: b.id, qty });
      }
    }
    add({
      date: D(-1),
      customerId: c.id,
      repId: c.repId,
      lines,
      deliveryDate: day,
      status: 'ready',
      picks,
      ...(k ? {} : { note: 'التسليم قبل صلاة الظهر، والدخول من الباب الخلفي' }),
      steps: steps(
        ['new', D(-1), k ? '15:40' : '10:15', who(c.repId)],
        ['picking', k ? TODAY : D(-1), k ? '07:05' : '13:30', KEEPER],
        ['ready', k ? TODAY : D(-1), k ? '07:35' : '14:20', KEEPER],
      ),
    });
  }
  {
    const c = shop(),
      day = workday(D(1));
    add({
      date: D(-1),
      customerId: c.id,
      repId: c.repId,
      lines: goods(c, day, 4),
      deliveryDate: day,
      status: 'picking',
      steps: steps(['new', D(-1), '16:25', who(c.repId)], ['picking', TODAY, '07:40', KEEPER]),
    });
  }
  const fresh = (c: Customer, day: string, lines: OrderLine[], time: string, x: Partial<SalesOrder> = {}) =>
    lines.length
      ? add({
          date: TODAY,
          customerId: c.id,
          repId: c.repId,
          lines,
          deliveryDate: day,
          status: 'new',
          steps: steps(['new', TODAY, time, who(c.repId)]),
          ...x,
        })
      : undefined;
  // One that is all there, one that a truck completes, and one for goods that nobody has
  const c1 = shop(),
    d1 = workday(D(1)),
    first = fresh(c1, d1, goods(c1, d1, 3), '07:20');
  const road = db.shipments.filter(s => s.status !== 'delivered'),
    truck = road.filter(s => s.eta >= TODAY).sort((a, b) => a.eta.localeCompare(b.eta))[0];
  if (truck) {
    const c = shop(),
      day = workday(addDays(truck.eta, 2)),
      load = [...new Set(truck.pallets.map(p => p.productId))]
        .map(id => db.products.find(p => p.id === id)!)
        .map(p => ({ p, free: there(p, c, day) }))
        .sort((a, b) => a.free - b.free)[0];
    if (load)
      fresh(c, day, [line(load.p, c, tens(load.free + 25)), ...goods(c, day, 2).filter(l => l.productId !== load.p.id)], '07:45');
  }
  {
    const c = shop(),
      day = workday(D(2)),
      coming = (id: string) => sumBy(road, s => sumBy(s.pallets, p => (p.productId === id ? p.cartons : 0))),
      gone = db.products.map(p => ({ p, all: there(p, c, day) + coming(p.id) })).sort((a, b) => a.all - b.all)[0];
    fresh(c, day, [line(gone.p, c, tens(gone.all + 5)), ...goods(c, day, 1).filter(l => l.productId !== gone.p.id)], '07:55');
  }

  // ---------- quotes ----------
  let qt = 310;
  const offer = (x: Omit<Quote, 'id'>) => {
    const q: Quote = { id: `QT-${year}-${pad(qt++, 4)}`, ...x };
    db.quotes.unshift(q);
    return q;
  };
  const quote = (ago: number, days: number, status: Quote['status'], x: Partial<Quote> = {}) => {
    const c = shop();
    return offer({
      date: D(-ago),
      customerId: c.id,
      repId: c.repId,
      lines: goods(c, TODAY, rng.int(3, 5)),
      validTo: D(days),
      status,
      ...x,
    });
  };
  quote(19, -5, 'sent');
  quote(12, 2, 'refused', { reason: 'السعر أعلى من مورده الحالي' });
  quote(13, 1, 'sent');
  if (first) {
    const q = offer({
      date: D(-2),
      customerId: first.customerId,
      repId: first.repId,
      lines: first.lines.map(l => ({ ...l })),
      validTo: D(12),
      status: 'accepted',
      orderId: first.id,
    });
    first.quoteId = q.id;
  }
  quote(1, 13, 'sent', { note: 'السعر يشمل التوصيل داخل المدينة' });
  // A shop that asks for our prices before it opens an account
  const lead = db.leads.find(l => l.stage === 'quote');
  if (lead)
    offer({
      date: D(-1),
      customerId: '',
      leadId: lead.id,
      repId: lead.repId,
      lines: db.products
        .slice(0, 4)
        .map(p => ({ productId: p.id, qty: 10, price: lead.type === 'بقالة' ? p.priceRetail : p.priceWholesale })),
      validTo: D(13),
      status: 'sent',
    });
  const c = shop(),
    ask = goods(c, TODAY, 3).map((l, i) => (i ? l : { productId: l.productId, qty: 60, price: Math.round(l.price * 0.92) }));
  offer({
    date: TODAY,
    customerId: c.id,
    repId: c.repId,
    lines: ask,
    validTo: D(14),
    status: 'draft',
    note: 'سعر خاص على 60 كرتونة من الصنف الأول',
  });
}

/** What the activity log says of all that, in the words of the operations: who wrote an order, who prepared it, who planned a day. */
export function salesLog(db: DB): AuditEntry[] {
  const out: Omit<AuditEntry, 'id'>[] = [],
    since = D(-7),
    name = (x: { customerId: string; leadId?: string }) =>
      db.customers.find(c => c.id === x.customerId)?.name ?? db.leads.find(l => l.id === x.leadId)?.name ?? '',
    rep = (id?: string) => db.reps.find(r => r.id === id)?.name ?? SELLER,
    note = (time: string, user: string, action: string, entity: string, ref: string, detail: string) =>
      time.slice(0, 10) >= since && out.push({ time, user, action, entity, ref, detail, ip: '10.0.0.21' });
  for (const o of db.orders) {
    const load = arCartons(sumBy(o.lines, l => l.qty));
    for (const { what, at, by, note: why } of o.steps ?? [])
      if (what === 'new') note(at, by, 'طلب جديد', 'طلب', o.id, `${name(o)}: ${load}، تسليم ${fmtDate(o.deliveryDate)}`);
      else if (what === 'ready') note(at, by, 'تجهيز طلب', 'طلب', o.id, load);
      else if (what === 'cancelled') note(at, by, 'إلغاء طلب', 'طلب', o.id, why ?? '');
  }
  for (const q of db.quotes) {
    const what = `${name(q)}: ${arItems(q.lines.length)}، صالح حتى ${fmtDate(q.validTo)}`;
    note(`${q.date}T${q.date === TODAY ? '07:50' : '12:40'}`, rep(q.repId), 'عرض سعر جديد', 'عرض سعر', q.id, what);
  }
  // The sales manager plans the day of each rep the evening before
  for (const r of db.reps) {
    const n = db.visits.filter(v => v.repId === r.id && v.date === TODAY).length;
    if (n) note(`${D(-1)}T17:20`, PLANNER, 'جدولة يوم مندوب', 'مندوب', r.id, `${fmtDate(TODAY)}: ${arVisits(n)}`);
  }
  for (const p of db.promotions)
    if (p.status === 'active' && p.from <= TODAY) note(`${p.from}T09:10`, PLANNER, 'إنشاء عرض', 'عرض', p.id, p.name);
  const { id, priceWholesale, priceRetail } = db.products[0];
  note(`${D(-2)}T11:15`, PLANNER, 'تعديل أسعار', 'صنف', id, `جملة ${priceWholesale} تجزئة ${priceRetail}`);
  return out.map((x, i) => ({ id: `AU-${pad(9200 + i, 5)}`, ...x }));
}
