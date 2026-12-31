import { afterAll, expect, it } from 'vitest';
import type { DB, OrderStatus } from '../src/data/types';
import { prepare } from '../src/data/entry';
import { applyOp, fromLog, toLog, type Op } from '../src/data/ops';
import { addDays, newDay } from '../src/lib/dates';
import { alerts } from '../src/lib/alerts';
import { allocate, fillOf, pickPlan } from '../src/lib/salesOrders';
import { company, expectHealthy } from './helpers';

/**
 * People enter things in any order, and often what no longer fits. Whatever they send, the books stay sound, an entry that is refused
 * leaves nothing behind, and the log gives the same books again. The walks are the same on every run: the seed decides them.
 */
const WALKS = 25,
  STEPS = 220;
afterAll(() => newDay());

/** Numbers from 0 to 1 that only look as if they were thrown. */
function dice(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const plain = (db: DB) => {
  const { me: _, accountIndex: __, ...rest } = JSON.parse(JSON.stringify(db));
  return rest;
};

const done = new Map<string, number>();
it.each(Array.from({ length: WALKS }, (_, i) => i + 1))('walk %i', seed => {
  const roll = dice(seed),
    int = (a: number, b: number) => a + Math.floor(roll() * (b - a + 1)),
    one = <T>(l: T[]): T => l[Math.floor(roll() * l.length)],
    log: Op[] = [];
  let db = company(),
    day = '2027-01-03';
  newDay(day);
  function send(t: string, p: unknown, role = roll() < 0.85 ? 'admin' : one(['sales_manager', 'rep', 'warehouse'])) {
    const who = db.roles.find(r => r.id === role)!,
      at = `${day}T10:00`,
      was = JSON.stringify(db);
    try {
      const rep = role === 'rep' ? one(['R-01', 'R-02']) : undefined,
        op = { t, at, p: toLog(prepare(db, who, t, fromLog(toLog(p)), at, rep)), by: { id: who.id, name: who.name } };
      applyOp(db, op);
      log.push(op);
      done.set(t, (done.get(t) ?? 0) + 1);
      db = { ...db };
    } catch (e) {
      // A reason that someone can read, and never a fault inside
      expect((e as Error).message, `${t} ${JSON.stringify(p)}`).toMatch(/[\u0600-\u06ff]/);
      expect(JSON.stringify(db) === was, `${t} left something behind`).toBe(true);
    }
    expectHealthy(db);
  }

  const customer = () => one(db.customers.slice(1)).id,
    /** An order in one of these states, or now and then in any other. */
    order = (...states: OrderStatus[]) => {
      const fit = db.orders.filter(o => states.includes(o.status));
      return one(fit.length && roll() < 0.9 ? fit : db.orders);
    },
    /** The first item, the second one, or both. */
    lines = (which = int(1, 3)) =>
      db.products
        .filter((_, i) => which & (i + 1))
        .map(p => ({ productId: p.id, qty: int(1, roll() < 0.2 ? 90 : 20), price: roll() < 0.1 ? 40 : p.priceRetail })),
    paper = () => ({ id: '', customerId: customer(), repId: one(['', 'R-01', 'R-02']), lines: lines() });
  const MOVES: [weight: number, () => [t: string, p: unknown] | undefined][] = [
    [18, () => ['orderSave', { order: { ...paper(), deliveryDate: addDays(day, int(0, 9)) } }]],
    [
      4,
      () => {
        const { id, customerId, repId, quoteId } = order('new');
        return [
          'orderSave',
          { order: { id, customerId, repId, quoteId, lines: lines(), deliveryDate: addDays(day, int(-1, 5)) } },
        ];
      },
    ],
    [
      5,
      () => {
        const { id: quoteId, customerId, lines } = one(db.quotes);
        return ['orderSave', { order: { ...paper(), customerId, lines, quoteId, deliveryDate: day } }];
      },
    ],
    [6, () => ['quoteSave', { quote: { ...paper(), validTo: addDays(day, int(-1, 14)) }, send: roll() < 0.7 }]],
    [2, () => ['quoteClose', { id: one(db.quotes).id, reason: 'السعر أعلى' }]],
    [5, () => ['orderStart', { id: order('new').id }]],
    [
      18,
      () => {
        const o = order('new', 'picking');
        return ['orderPick', { id: o.id, picks: pickPlan(db, o).picks }];
      },
    ],
    [3, () => ['orderBack', { id: order('picking', 'ready').id, note: 'كرتونة تالفة' }]],
    [3, () => ['orderCancel', { id: order('new', 'picking', 'ready').id, reason: 'ألغى العميل' }]],
    [
      4,
      () => {
        const o = order('new'),
          rest = o.lines.map(l => ({ productId: l.productId, qty: int(1, l.qty) }));
        return ['orderSplit', { id: o.id, rest: rest.slice(0, int(1, rest.length)), deliveryDate: addDays(day, 3) }];
      },
    ],
    [12, () => ['orderPost', { id: order('ready').id, payment: one(['cash', 'credit']), channel: one(['warehouse', 'van']) }]],
    [
      6,
      () => {
        const { customerId, repId, lines: items } = paper();
        return ['invoice', { date: day, time: '10:00', customerId, repId, items, channel: 'warehouse', payment: 'cash' }];
      },
    ],
    [3, () => ['dispose', { batchId: one(db.batches).id, qty: int(1, 12), reason: 'تلف' }]],
    [4, () => ['batchStatus', { id: one(db.batches).id, status: one(['hold', 'available', 'available', 'recalled']) }]],
    [
      3,
      () => {
        const inv = one(db.invoices.filter(i => !i.opening));
        return (
          inv && [
            'creditNote',
            {
              date: day,
              invoiceId: inv.id,
              reason: 'أخرى',
              lines: [{ batchId: inv.lines[0].batchId, qty: int(1, 3) }],
              restock: roll() < 0.7,
            },
          ]
        );
      },
    ],
    [
      6,
      () => [
        'stockIn',
        {
          supplierId: 'S-0001',
          ref: `F-${log.length}`,
          date: day,
          dueDate: addDays(day, 30),
          vat: 0,
          lines: [{ productId: one(db.products).id, qty: int(5, 60), unitCost: 40, expiryDate: addDays(day, int(20, 300)) }],
        },
      ],
    ],
    [3, () => ['customerStatus', { id: customer(), status: one(['active', 'active', 'hold']), creditLimit: int(0, 40) * 1000 }]],
  ];
  const wheel = MOVES.flatMap(([n, move]) => Array<typeof move>(n).fill(move));

  send('stockOpening', { lines: [{ productId: 'P-2', qty: 25, unitCost: 30, expiryDate: '2027-02-10' }] }, 'admin');
  send('orderSave', { order: { ...paper(), repId: 'R-01', deliveryDate: day } }, 'admin');
  send('quoteSave', { quote: { ...paper(), validTo: '2027-01-20' }, send: true }, 'admin');
  for (let i = 0; i < STEPS; i++) {
    if (roll() < 0.12) newDay((day = addDays(day, int(1, 3))));
    const move = one(wheel)();
    if (move) send(...move);
    if (i % 25) continue;
    // A stock count, in which a few cartons are missing
    send('stockStart', { zone: '' });
    const st = db.stocktakes.find(x => x.status === 'open' || x.status === 'counting');
    for (const l of st?.lines ?? [])
      send('stockCount', { id: st!.id, batchId: l.batchId, counted: Math.max(0, l.system - (roll() < 0.2 ? 3 : 0)) });
    if (st) send('stockPost', { id: st.id });
    if (st) send('stockCancel', { id: st.id });
    // What the screens work out of it
    allocate(db);
    for (const o of db.orders) {
      const f = fillOf(db, o);
      if (f) expect([f.here >= 0, f.missing >= 0, f.here + f.missing <= f.all], o.id).toEqual([true, true, true]);
    }
    expect(JSON.stringify(alerts(db))).not.toMatch(/undefined|NaN|null/);
  }
  let again = company();
  for (const op of JSON.parse(JSON.stringify(log)) as Op[]) {
    applyOp(again, op);
    again = { ...again };
  }
  expect(plain(again)).toEqual(plain(db));
});
it('has tried every kind of entry around an order', () => {
  for (const t of [
    'quoteSave',
    'quoteClose',
    'orderSave',
    'orderSplit',
    'orderStart',
    'orderPick',
    'orderBack',
    'orderCancel',
    'orderPost',
  ])
    expect(done.get(t) ?? 0, t).toBeGreaterThan(20);
  for (const t of ['invoice', 'dispose', 'creditNote', 'stockPost', 'batchStatus'])
    expect(done.get(t) ?? 0, t).toBeGreaterThan(5);
});
