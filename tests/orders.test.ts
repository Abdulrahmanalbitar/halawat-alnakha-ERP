import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { DB, OrderLine, Picked, SalesOrder } from '../src/data/types';
import { ACC, invoiceTotals, minExpiry, stockOf } from '../src/data/engine';
import { prepare } from '../src/data/entry';
import { applyOp, fromLog, toLog } from '../src/data/ops';
import { itemsOf } from '../src/data/orderOps';
import { newDay } from '../src/lib/dates';
import { ordered, refill, unmet } from '../src/lib/refill';
import { stockByProduct } from '../src/lib/selectors';
import {
  allocate,
  canPromise,
  coverFor,
  fillOf,
  freeCartons,
  orderMessage,
  partyOf,
  pickPlan,
  promised,
  quoteMessage,
  quoteState,
  shortages,
  totalsOf,
} from '../src/lib/salesOrders';
import { bal, company, expectHealthy } from './helpers';

const DAY = '2027-01-14';
newDay(DAY);
afterAll(() => newDay());

let db: DB;
/** One entry on its way into the books, as the server takes it. */
function send(t: string, p: unknown, role = 'admin', at = `${DAY}T10:00`) {
  const who = db.roles.find(r => r.id === role)!,
    entry = toLog(prepare(db, who, t, fromLog(toLog(p)), at, role === 'rep' ? 'R-01' : undefined)),
    ref = applyOp(db, { t, at, p: entry, by: { id: role, name: who.name } }).ref!;
  db = { ...db }; // so that nothing worked out from the books before is used again
  expectHealthy(db);
  return ref;
}
const line = (qty: number, x: Partial<OrderLine> = {}): OrderLine => ({ productId: 'P-1', qty, price: 90, ...x }),
  order = (x: object = {}) => ({
    order: { id: '', customerId: 'C-0002', repId: 'R-01', lines: [line(10)], deliveryDate: '2027-01-16', ...x },
  }),
  quote = (x: object = {}, go = true) => ({
    quote: { id: '', customerId: 'C-0002', repId: 'R-01', lines: [line(10)], validTo: '2027-01-28', ...x },
    send: go,
  }),
  the = (id: string) => db.orders.find(o => o.id === id)!,
  offer = (id: string) => db.quotes.find(q => q.id === id)!,
  item = () => db.products.find(p => p.id === 'P-1')!,
  batch = (n: number) => db.batches.filter(b => b.productId === 'P-1')[n],
  pick = (id: string, picks: Picked[] = pickPlan(db, the(id)).picks) => send('orderPick', { id, picks }, 'warehouse'),
  post = (id: string, x: object = {}) => send('orderPost', { id, payment: 'credit', channel: 'warehouse', ...x }),
  bill = (id: string) => db.invoices.find(i => i.id === id)!,
  steps = (o: SalesOrder) => o.steps!.map(s => s.what);
const PROMO = {
  id: 'PR-001',
  name: '10 + 1',
  productIds: ['P-1'],
  discPct: 0,
  bonus: { buy: 10, free: 1 },
  from: '2027-01-04',
  to: '2027-01-31',
  target: 'الكل',
  status: 'active',
  replies: [],
};
beforeEach(() => {
  db = company();
});

describe('from a quote to the invoice', () => {
  it('carries the same goods and the same total all the way', () => {
    const q = send('quoteSave', quote({ lines: [line(45)] }), 'rep');
    expect(offer(q)).toMatchObject({ id: 'QT-2027-0001', status: 'sent', date: DAY });
    const { deliveryDate, repId } = order().order,
      id = send('orderSave', order({ quoteId: q, lines: offer(q).lines, deliveryDate, repId }), 'rep');
    expect(offer(q)).toMatchObject({ status: 'accepted', orderId: id });
    expect(the(id)).toMatchObject({ id: 'SO-2027-0001', status: 'new', quoteId: q });
    // The batch that expires first is emptied, the rest comes from the next one
    expect(pickPlan(db, the(id)).picks.map(x => x.qty)).toEqual([40, 5]);
    send('orderStart', { id }, 'warehouse');
    pick(id);
    expect([batch(0).held, batch(1).held]).toEqual([40, 5]);
    expect(db.batches.map(b => b.qty)).toEqual([40, 60]);
    const inv = bill(post(id));
    expect(inv).toMatchObject({ orderId: id, customerId: 'C-0002', payment: 'credit', total: totalsOf(the(id).lines).total });
    expect(inv.lines.map(l => [l.batchId, l.qty])).toEqual(the(id).picks!.map(x => [x.batchId, x.qty]));
    expect(the(id)).toMatchObject({ status: 'delivered', invoiceId: inv.id });
    expect(steps(the(id))).toEqual(['new', 'picking', 'ready', 'delivered']);
    expect(the(id).steps!.map(s => s.by)).toEqual(
      ['rep', 'warehouse', 'warehouse', 'admin'].map(r => db.roles.find(x => x.id === r)!.name),
    );
    expect(db.batches.map(b => [b.qty, b.held])).toEqual([
      [0, undefined],
      [55, undefined],
    ]);
  });
  it('gives the free cartons of an offer, and the same discount on every batch', () => {
    send('promoAdd', PROMO);
    const id = send('orderSave', order({ lines: [line(55, { discPct: 100 / 11, promoId: 'PR-001' })] }), 'rep');
    expect(freeCartons(db, the(id).lines[0])).toBe(5);
    pick(id);
    expect(itemsOf(the(id)).map(x => x.qty)).toEqual([40, 15]);
    const inv = bill(post(id));
    expect(inv.net).toBeCloseTo(50 * 90, 2);
    expect(inv.total).toBe(invoiceTotals(itemsOf(the(id))).total);
    expect(inv.lines.every(l => l.promoId === 'PR-001')).toBe(true);
  });
  it('leaves the cash with the rep, or in the box', () => {
    const [a, b] = [send('orderSave', order()), send('orderSave', order())];
    pick(a);
    pick(b);
    post(a, { payment: 'cash', channel: 'van' });
    post(b, { payment: 'cash' });
    expect(bal(db, ACC.repCash)).toBeCloseTo(1035, 2);
    expect(bal(db, ACC.cash)).toBeCloseTo(1035, 2);
  });
  it('closes the visit on which it was taken', () => {
    const v = send('visitAdd', {
      visit: {
        repId: 'R-01',
        customerId: 'C-0002',
        date: DAY,
        plannedTime: '09:00',
        kind: 'visit',
        goal: 'collect',
        status: 'planned',
      },
    });
    const id = send('orderSave', { ...order(), visitId: v }, 'rep'),
      visit = () => db.visits.find(x => x.id === v)!;
    expect(visit()).toMatchObject({ status: 'done', goal: 'order', orderId: id, checkIn: '10:00' });
    pick(id);
    const inv = post(id);
    expect(visit()).toMatchObject({ invoiceId: inv, amount: 1035 });
    // Written down twice, from two devices
    const again = send('orderSave', { ...order(), visitId: v }, 'rep');
    expect(visit().orderId).toBe(id);
    send('orderCancel', { id: again, reason: 'مكرر' });
    expect(visit().orderId).toBe(id);
  });
});

describe('goods that stand aside for an order', () => {
  it('are not for sale, not to throw away and not the missing ones of a stock count', () => {
    const id = send('orderSave', order({ lines: [line(95)] }));
    pick(id);
    expect(stockOf(db, 'P-1')).toBe(5);
    expect(stockByProduct(db).get('P-1')).toMatchObject({ qty: 100, sellable: 5, held: 95 });
    const sale = (qty: number) => ({
      date: DAY,
      time: '10:00',
      customerId: 'C-0002',
      channel: 'warehouse',
      payment: 'cash',
      items: [{ productId: 'P-1', qty, price: 90 }],
    });
    expect(() => send('invoice', sale(6))).toThrow(/غير كافية/);
    expect(() => send('dispose', { batchId: batch(1).id, qty: 6, reason: 'تلف' })).toThrow(/محجوز/);
    const count = send('stockStart', { zone: '' });
    send('stockCount', { id: count, batchId: batch(0).id, counted: 39 });
    send('stockCount', { id: count, batchId: batch(1).id, counted: 60 });
    expect(() => send('stockPost', { id: count })).toThrow(/محجوزة/);
    send('stockCount', { id: count, batchId: batch(0).id, counted: 40 });
    send('stockCount', { id: count, batchId: batch(1).id, counted: 57 });
    send('stockPost', { id: count });
    send('invoice', sale(2));
    // Nothing is left for anyone else, and the order gets all of it
    expect(stockOf(db, 'P-1')).toBe(0);
    post(id);
    expect(db.batches.every(b => b.qty === 0 && b.held === undefined)).toBe(true);
  });
  it('go back on sale when the order is cancelled or sent back', () => {
    const [a, b] = [send('orderSave', order({ lines: [line(50)] })), send('orderSave', order({ lines: [line(30)] }))];
    pick(a);
    pick(b);
    expect(stockOf(db, 'P-1')).toBe(20);
    send('orderCancel', { id: a, reason: 'ألغى العميل' }, 'rep');
    expect(stockOf(db, 'P-1')).toBe(70);
    send('orderBack', { id: b, note: 'كرتونة تالفة' }, 'warehouse');
    expect(stockOf(db, 'P-1')).toBe(100);
    expect(the(a)).toMatchObject({ status: 'cancelled' });
    expect(the(b).status).toBe('new');
    expect(the(b).picks).toBeUndefined();
    expect(steps(the(b))).toEqual(['new', 'ready', 'back']);
    expect(the(b).steps!.at(-1)!.note).toBe('كرتونة تالفة');
    // Now it can be changed, and prepared again
    send('orderSave', order({ id: b, lines: [line(29)] }), 'rep');
    pick(b);
    post(b);
    expect(stockOf(db, 'P-1')).toBe(71);
  });
  it('stay in the warehouse when their batch is stopped', () => {
    const id = send('orderSave', order());
    pick(id);
    send('batchStatus', { id: batch(0).id, status: 'hold' });
    expect(fillOf(db, the(id))!.state).toBe('stopped');
    expect(() => post(id)).toThrow(/موقوفة/);
    send('orderBack', { id, note: 'الدفعة موقوفة' });
    pick(id);
    expect(the(id).picks).toEqual([{ productId: 'P-1', batchId: batch(1).id, qty: 10 }]);
    post(id);
  });
});

describe('what the warehouse may prepare', () => {
  let id: string;
  beforeEach(() => {
    id = send('orderSave', order({ lines: [line(50)] }));
  });
  const picks = (...qty: number[]) => qty.map((n, i) => ({ productId: 'P-1', batchId: batch(i).id, qty: n })).filter(x => x.qty);
  it.each([
    ['too few cartons', () => picks(40, 9), /لا تساوي/],
    ['too many cartons', () => picks(40, 11), /لا تساوي/],
    ['more than the batch has', () => picks(41, 9), /أقل من/],
    ['the same batch twice', () => [...picks(20), ...picks(20), ...picks(0, 10)], /مكررة/],
    ['a batch that is not there', () => [{ productId: 'P-1', batchId: 'B-9', qty: 50 }], /غير موجودة/],
  ])('refuses %s', (_, list, why) => {
    expect(() => pick(id, list())).toThrow(why);
    expect(the(id).status).toBe('new');
  });
  it('takes another batch than the first when someone chooses it', () => {
    pick(id, picks(0, 50));
    post(id);
    expect(db.batches.map(b => b.qty)).toEqual([40, 10]);
  });
  it('keeps short dates away from a customer who refuses them', () => {
    const strict = send('orderSave', order({ customerId: 'C-0003', lines: [line(10)] })),
      c = db.customers.find(x => x.id === 'C-0003')!;
    expect(batch(0).expiryDate < minExpiry(db.products[0], c, DAY)).toBe(true);
    expect(pickPlan(db, the(strict)).picks.map(x => x.batchId)).toEqual([batch(1).id]);
    expect(() => pick(strict, [{ productId: 'P-1', batchId: batch(0).id, qty: 10 }])).toThrow(/أقل مما يقبله/);
  });
  it('is done once', () => {
    pick(id);
    expect(() => pick(id)).toThrow(/تغيّرت/);
    expect(() => send('orderStart', { id })).toThrow(/تغيّرت/);
    expect(() => send('orderSave', order({ id }))).toThrow(/بدأ المستودع/);
    post(id);
    for (const t of ['orderBack', 'orderCancel', 'orderPost'])
      expect(() =>
        send(t, {
          id,
          ...(t === 'orderBack'
            ? { note: 'x' }
            : t === 'orderCancel'
              ? { reason: 'x' }
              : { payment: 'cash', channel: 'warehouse' }),
        }),
      ).toThrow(/تغيّرت/);
  });
});

describe('an order that cannot leave whole', () => {
  it('is split, and both parts keep the terms', () => {
    send('promoAdd', PROMO);
    const id = send('orderSave', order({ lines: [line(110, { discPct: 100 / 11, promoId: 'PR-001' })], note: 'الباب الخلفي' })),
      whole = totalsOf(the(id).lines).net;
    expect(fillOf(db, the(id))).toMatchObject({ state: 'short', here: 100, missing: 10 });
    expect(shortages(db).get('P-1')).toBe(10);
    const rest = send('orderSplit', { id, rest: [{ productId: 'P-1', qty: 10 }], deliveryDate: '2027-01-30' });
    expect(the(rest)).toMatchObject({
      restOf: id,
      note: 'الباب الخلفي',
      customerId: 'C-0002',
      deliveryDate: '2027-01-30',
      status: 'new',
    });
    expect([the(id).lines[0].qty, the(rest).lines[0].qty]).toEqual([100, 10]);
    expect(totalsOf(the(id).lines).net + totalsOf(the(rest).lines).net).toBeCloseTo(whole, 1);
    expect(fillOf(db, the(id))!.state).toBe('here');
    expect(fillOf(db, the(rest))).toMatchObject({ state: 'short', missing: 10 });
  });
  it('leaves something in the first part', () => {
    const id = send('orderSave', order());
    expect(() => send('orderSplit', { id, rest: [{ productId: 'P-1', qty: 10 }], deliveryDate: DAY })).toThrow(/اترك/);
    expect(() => send('orderSplit', { id, rest: [{ productId: 'P-1', qty: 11 }], deliveryDate: DAY })).toThrow(/تغيّرت/);
  });
});

describe('prices', () => {
  const low = [line(10, { price: 80 })];
  it('below the list wait for whoever approves sales', () => {
    expect(() => send('quoteSave', quote({ lines: low }), 'rep')).toThrow(/صلاحية/);
    expect(() => send('orderSave', order({ lines: low }), 'rep')).toThrow(/صلاحية/);
    const q = send('quoteSave', quote({ lines: low }, false), 'rep');
    expect(quoteState(db, offer(q))).toBe('approval');
    // Neither sent by the rep, nor turned into an order before someone agreed
    expect(() => send('quoteSave', { ...quote({ id: q, lines: low }) }, 'rep')).toThrow(/صلاحية/);
    expect(() => send('orderSave', order({ quoteId: q, lines: low }), 'rep')).toThrow(/صلاحية/);
    send('quoteSave', quote({ id: q, lines: low }), 'sales_manager');
    expect(quoteState(db, offer(q))).toBe('sent');
    // The agreed line is his to write down, another one is not
    expect(() => send('orderSave', order({ quoteId: q, lines: [line(9, { price: 80 })] }), 'rep')).toThrow(/صلاحية/);
    const id = send('orderSave', order({ quoteId: q, lines: low }), 'rep');
    send('orderSave', order({ id, quoteId: q, lines: low, note: 'اتصل قبل الوصول' }), 'rep');
    expect(the(id).note).toBe('اتصل قبل الوصول');
    expect(() => send('orderSave', order({ id, quoteId: q, lines: [line(10, { price: 79 })] }), 'rep')).toThrow(/صلاحية/);
  });
  it('of a quote end with its last day', () => {
    const q = send('quoteSave', quote({ lines: low, validTo: '2027-01-20' }), 'sales_manager');
    newDay('2027-01-21');
    db = { ...db };
    expect(quoteState(db, offer(q))).toBe('expired');
    const late = { quoteId: q, lines: low, deliveryDate: '2027-01-23' };
    expect(() => send('orderSave', order(late), 'rep', '2027-01-21T10:00')).toThrow(/صلاحية/);
    expect(() => send('quoteSave', quote({ id: q, lines: low, validTo: '2027-02-10' }), 'rep', '2027-01-21T10:00')).toThrow(
      /صلاحية/,
    );
    send('orderSave', order(late), 'sales_manager', '2027-01-21T10:00');
    newDay(DAY);
  });
  it('and customers stay out of sight of the warehouse', () => {
    const id = send('orderSave', order());
    expect(() => send('orderPost', { id, payment: 'cash', channel: 'warehouse' }, 'warehouse')).toThrow(/صلاحية/);
    expect(() => send('orderCancel', { id, reason: 'x' }, 'warehouse')).toThrow(/صلاحية/);
    expect(() => pickBy('rep')).toThrow(/صلاحية/);
    function pickBy(role: string) {
      send('orderPick', { id, picks: pickPlan(db, the(id)).picks }, role);
    }
  });
});

describe('a quote for a shop that has no account yet', () => {
  it('moves the lead a step on, and becomes an order once there is an account', () => {
    const lead = send('leadSave', {
      lead: {
        id: '',
        date: DAY,
        repId: 'R-01',
        name: 'محل تجريبي',
        type: 'بقالة',
        city: 'الرياض',
        district: '',
        contact: '',
        phone: '',
        heat: 'hot',
        stage: 'contact',
        monthly: 3000,
        action: '',
      },
    });
    const q = send('quoteSave', quote({ customerId: '', leadId: lead, lines: [line(5, { price: 100 })] }), 'rep');
    expect(db.leads.find(l => l.id === lead)!.stage).toBe('quote');
    expect(partyOf(db, offer(q))).toMatchObject({ name: 'محل تجريبي', lead: { id: lead } });
    // A small shop pays the retail price of 100
    expect(() => send('quoteSave', quote({ id: q, customerId: '', leadId: lead, lines: [line(5)] }), 'rep')).toThrow(/صلاحية/);
    const customer = {
      ...db.customers.find(c => c.id === 'C-0002')!,
      id: 'C-0004',
      name: 'محل تجريبي',
      creditLimit: 0,
      termsDays: 0,
    };
    expect(() => send('orderSave', order({ customerId: 'C-0002', quoteId: q }))).toThrow(/لعميل آخر/);
    const c = send('leadConvert', { id: lead, customer });
    expect(partyOf(db, offer(q))).toMatchObject({ customer: { id: c }, lead: undefined });
    const id = send('orderSave', order({ customerId: c, quoteId: q, lines: offer(q).lines }), 'rep');
    expect(offer(q).orderId).toBe(id);
    expect(() => send('orderSave', order({ customerId: c, quoteId: q }))).toThrow(/تغيّرت/);
  });
});

describe('who gets the goods', () => {
  it('is the order that is due first, then the older one', () => {
    const late = send('orderSave', order({ lines: [line(70)], deliveryDate: '2027-01-20' })),
      soon = send('orderSave', order({ lines: [line(60)], deliveryDate: '2027-01-16' }));
    expect(allocate(db).covers.get(soon)![0]).toMatchObject({ here: 60, missing: 0 });
    expect(allocate(db).covers.get(late)![0]).toMatchObject({ here: 40, missing: 30 });
    expect(promised(db).get('P-1')).toBe(130);
    expect(canPromise(db, item())).toEqual({ here: 0, old: 0, road: 0 });
    // While an order is written again, its own goods are free
    expect(canPromise(db, item(), { except: soon })).toEqual({ here: 30, old: 0, road: 0, expiry: '2027-12-31' });
    expect(coverFor(db, { productId: 'P-1', qty: 35, day: DAY, except: soon })).toMatchObject({ here: 30, missing: 5 });
  });
  it('waits for the truck that brings the rest', () => {
    db.shipments.push({
      id: 'SH-2027-001',
      status: 'in_transit',
      eta: '2027-01-25',
      pallets: [
        { productId: 'P-1', cartons: 30, lot: 'A', expiryDate: '2028-01-01' },
        { productId: 'P-1', cartons: 30, lot: 'B', expiryDate: '2027-01-26' },
      ],
    } as unknown as DB['shipments'][number]);
    db = { ...db };
    const id = send('orderSave', order({ lines: [line(120)] }));
    expect(fillOf(db, the(id))).toEqual({ state: 'road', here: 100, all: 120, missing: 0, arrives: '2027-01-25', late: true });
    expect(canPromise(db, item())).toEqual({ here: 0, old: 0, road: 40, eta: '2027-01-25' });
    // A customer who wants two thirds of the life left takes nothing of the short batch on the truck
    expect(coverFor(db, { productId: 'P-1', qty: 40, day: DAY, terms: { minShelfPct: 66 } })).toMatchObject({ missing: 30 });
  });
});

it('asks the factory for what will sell and for what customers wait for, but not twice', () => {
  send('invoice', {
    date: DAY,
    time: '10:00',
    customerId: 'C-0002',
    channel: 'warehouse',
    payment: 'cash',
    items: [{ productId: 'P-1', qty: 35, price: 90 }],
  });
  // 65 are left. A first week with 35 cartons sold is 5 a day, so 20 days take 100 and 5 days take 25
  const now = () => [refill(db, 'P-1', 20), refill(db, 'P-1', 5), unmet(db, 'P-1')];
  expect(now()).toEqual([40, 0, 0]);
  send('orderSave', order({ lines: [line(90)] }));
  expect(now()).toEqual([40, 30, 25]);
  const po = {
    id: 'PO-2027-0001',
    supplierId: 'S-0001',
    date: DAY,
    status: 'draft',
    currency: 'USD',
    rate: 3.75,
    incoterm: 'EXW',
    paymentTerms: '',
    lines: [{ productId: 'P-1', qty: 20, priceUsd: 12 }],
    expectedDate: '2027-02-20',
  };
  send('poAdd', po);
  expect(now()).toEqual([40, 30, 25]); // a draft is no order
  for (const status of ['pending', 'approved']) {
    send('poStatus', { id: po.id, status });
    expect([ordered(db).get('P-1'), ...now()]).toEqual([20, 20, 10, 5]);
  }
  // The same once they are on a truck
  db.pos[0].shipmentId = 'SH-2027-001';
  db.shipments.push({
    id: 'SH-2027-001',
    status: 'in_transit',
    eta: '2027-01-25',
    pallets: [{ productId: 'P-1', cartons: 20, lot: 'A', expiryDate: '2028-01-01' }],
  } as unknown as DB['shipments'][number]);
  db = { ...db };
  expect([ordered(db).get('P-1'), ...now()]).toEqual([undefined, 20, 10, 5]);
});

it('tells goods that are gone from goods that this customer would refuse', () => {
  const [first, second] = [batch(0), batch(1)].map(b => b.expiryDate);
  // Between the two batches in the warehouse
  const minShelfPct = Math.ceil(
      (100 * ((Date.parse(first) + Date.parse(second)) / 2 - Date.parse(DAY))) / 86400000 / (item().shelfLifeMonths * 30.4),
    ),
    terms = { minShelfPct };
  expect(minExpiry(item(), terms as never, DAY) > first && minExpiry(item(), terms as never, DAY) < second).toBe(true);
  expect(canPromise(db, item(), { terms, day: DAY })).toEqual({ here: 60, old: 40, road: 0, expiry: '2027-12-31' });
  expect(coverFor(db, { productId: 'P-1', qty: 70, day: DAY, terms })).toMatchObject({ here: 60, missing: 10, old: 40 });
  expect(coverFor(db, { productId: 'P-1', qty: 70, day: DAY })).toMatchObject({ here: 70, missing: 0, old: 0 });
});

it('refuses what does not fit', () => {
  const id = send('orderSave', order()),
    q = send('quoteSave', quote());
  const no: [string, unknown, RegExp][] = [
    ['orderSave', order({ customerId: 'C-0001' }), /مسجلاً/],
    ['orderSave', order({ customerId: 'C-9' }), /غير موجود/],
    ['orderSave', order({ repId: 'R-9' }), /المندوب/],
    ['orderSave', order({ lines: [line(1), line(2)] }), /مكرر/],
    ['orderSave', order({ lines: [line(1, { price: 0 })] }), /سعر/],
    ['orderSave', order({ lines: [line(1, { productId: 'P-9' })] }), /الصنف/],
    ['orderSave', order({ lines: [line(1, { promoId: 'PR-9' })] }), /العرض/],
    ['orderSave', order({ lines: [] }), /لم تُقبل/],
    ['orderSave', order({ lines: [line(1.5)] }), /لم تُقبل/],
    ['orderSave', order({ deliveryDate: '2027-01-13' }), /مضى/],
    ['orderSave', order({ id, customerId: 'C-0003' }), /لعميل آخر/],
    ['orderSave', order({ id, quoteId: q }), /تغيّرت/],
    ['orderSave', order({ quoteId: q, customerId: 'C-0003' }), /لعميل آخر/],
    ['orderSave', { order: { ...order().order, status: 'ready' } }, /لم تُقبل/],
    ['quoteSave', quote({ customerId: '' }), /اختر العميل/],
    ['quoteSave', quote({ leadId: 'L-1' }), /اختر العميل/],
    ['quoteSave', quote({ validTo: '2027-01-13' }), /مضى/],
    ['quoteSave', quote({ id: q, customerId: 'C-0003' }), /لعميل آخر/],
    ['orderPost', { id, payment: 'credit', channel: 'warehouse' }, /تغيّرت/],
    ['orderPost', { id, payment: 'credit', channel: 'pos' }, /لم تُقبل/],
    ['orderBack', { id, note: 'x' }, /تغيّرت/],
    ['orderBack', { id, note: ' ' }, /لم تُقبل/],
  ];
  for (const [t, p, why] of no) expect(() => send(t, p), JSON.stringify(p)).toThrow(why);
  pick(id);
  expect(() => post(id, { channel: 'van' })).toThrow(/المندوب/);
  expect(() => post(id, { channel: 'van', payment: 'mada' })).toThrow(/المندوب/);
  // The credit of this customer is 20,000, and 1,150 of it are used
  const big = send('orderSave', order({ lines: [line(90)] }));
  send('customerStatus', { id: 'C-0002', status: 'active', creditLimit: 5000 });
  pick(big);
  expect(() => post(big)).toThrow(/حد الائتمان/);
  post(big, { payment: 'cash' });
  send('quoteClose', { id: q, reason: 'السعر أعلى' }, 'rep');
  expect(offer(q)).toMatchObject({ status: 'refused', reason: 'السعر أعلى' });
  expect(() => send('orderSave', order({ quoteId: q }))).toThrow(/تغيّرت/);
  expect(() => send('quoteClose', { id: q, reason: 'x' })).toThrow(/تغيّرت/);
});

it('writes to the customer what he pays, and what he gets for nothing', () => {
  send('promoAdd', PROMO);
  const lines = [line(22, { discPct: 100 / 11, promoId: 'PR-001' })],
    q = quoteMessage(db, offer(send('quoteSave', quote({ lines, note: 'الدفع عند التسليم' }))));
  expect(q).toContain('QT-2027-0001');
  expect(q).toContain('20 كرتونة وكرتونتين مجاناً × 90.00 ر.س');
  expect(q).toContain('2,070.00');
  expect(q).toContain('28 يناير 2027');
  expect(q).toContain('الدفع عند التسليم');
  const id = send('orderSave', order({ lines }));
  expect(orderMessage(db, the(id))).toContain('سجّلنا طلبكم SO-2027-0001');
  pick(id);
  expect(orderMessage(db, the(id))).toContain('جاهز');
});
