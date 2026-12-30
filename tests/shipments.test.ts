import { beforeEach, describe, expect, it, vi } from 'vitest';
// The screens ask what day it is, so these tests run on a fixed one: Thursday 14 January 2027.
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 14, 10) }));
import type { DB } from '../src/data/types';
import { ACC, billOutstanding, inTransit, landedCost, partyBalances, stockOf } from '../src/data/engine';
import { originProgress, stopProgress } from '../src/data/geo/places';
import { buildDB } from '../src/data/seed/build';
import { batchSupplier } from '../src/lib/stock';
import { quarter, vatReturn } from '../src/lib/vat';
import { billForms, countForm, formOf, leftBehind, loadChecks, toCount, toDraft, withOrders } from '../src/lib/shipForm';
import { firstExpiry, layOut, missingPapers, paperState, truckOf, whereIs } from '../src/lib/shipments';
import { bal, expectHealthy, run, sell } from './helpers';
import { A, B, DAY, advance, arrive, buyer, cost, leave, open } from './shipping';

let db: DB;
beforeEach(() => {
  db = buyer();
});
/** The return as the screens see it: they get a new copy of the books after every entry. */
const vat = (day = DAY) => vatReturn({ ...db }, quarter(day));
const ship = () => db.shipments[0];
const po = (id: string) => db.pos.find(o => o.id === id)!;

describe('loading', () => {
  it('opens a shipment with the goods of its orders', () => {
    const s = open(db);
    expect(s.id).toBe('SH-2027-001');
    expect([s.cartons, s.weightKg, s.goodsUsd]).toEqual([400, 2500, 4100]);
    expect(firstExpiry(s)).toBe('2027-12-01');
    expect([po(A).status, po(A).shipmentId, po(B).shipmentId]).toEqual(['loading', s.id, s.id]);
    expect([s.stages[0].place, s.stages.at(-1)!.planned]).toEqual(['حلب', '2027-01-21T10:00']);
    expect(whereIs(s)).toBe('التحميل في المصنع');
    // Nothing is ours yet
    expect(bal(db, ACC.transit)).toBe(0);
    expectHealthy(db);
  });
  it('gives an order back when it leaves the load, and all of them when the shipment is dropped', () => {
    const s = open(db);
    run(db, 'shipmentSave', { shipment: toDraft(db, withOrders(db, formOf(s), [B])) });
    expect([po(A).status, po(A).shipmentId, po(B).status]).toEqual(['approved', undefined, 'loading']);
    expect(ship().pallets.every(p => p.productId === 'P-3')).toBe(true);
    run(db, 'shipmentDrop', { id: s.id });
    expect(db.shipments).toEqual([]);
    expect(po(B)).toMatchObject({ status: 'approved', shipmentId: undefined });
  });
  it('does not put one order on two trucks', () => {
    open(db, [A]);
    expect(() => open(db, [A, B])).toThrow(/SH-2027-001/);
  });
  it('keeps what the form shows when it is opened and saved again', () => {
    const s = structuredClone(open(db));
    run(db, 'shipmentSave', { shipment: toDraft(db, formOf(ship())) });
    expect(ship()).toEqual(s);
  });
  it('lays the cartons out on pallets without losing any', () => {
    const pm = new Map(db.products.map(p => [p.id, p])),
      line = { productId: 'P-1', cartons: 250, pallets: 0, lot: '', productionDate: '', expiryDate: '' };
    expect(layOut([line], pm).map(p => p.cartons)).toEqual([84, 83, 83]);
    expect(layOut([{ ...line, pallets: 2 }], pm).map(p => p.cartons)).toEqual([125, 125]);
    expect(layOut([{ ...line, cartons: 2, pallets: 9 }], pm)).toHaveLength(2);
  });
  it('points out goods that expire too early, have no date, or are too heavy', () => {
    const s = open(db, [A, B], f => {
        Object.assign(f.lines[0], { cartons: 5000, expiryDate: '2027-05-01', productionDate: '2026-05-01' });
        f.lines[1].expiryDate = '';
      }),
      keys = loadChecks(db, s).map(c => c.key);
    expect(keys).toEqual(expect.arrayContaining(['weight', 'floor', 'short', 'undated', 'register']));
    expect(keys).not.toContain('dead');
    expect(loadChecks(db, s).find(c => c.key === 'short')!.sub).toContain('عميل');
  });
});

describe('leaving the factory', () => {
  it('books one invoice for each factory as goods in transit', () => {
    const s = open(db);
    leave(db, s);
    expect(s).toMatchObject({ status: 'in_transit', cur: 0, seal: '7781' });
    expect(whereIs(s)).toBe('في الطريق إلى نصيب');
    expect(db.bills.map(b => [b.supplierId, b.ref, b.amountFx, b.amount])).toEqual([
      ['S-0001', 'F-S-0001', 3600, 13500],
      ['S-0002', 'F-S-0002', 500, 1875],
    ]);
    expect(inTransit(db, s.id)).toBe(15375);
    expect([po(A).status, po(B).status]).toEqual(['shipped', 'shipped']);
    expect(db.products.find(p => p.id === 'P-3')!.supplierId).toBe('S-0002');
    expect(() => run(db, 'shipmentSave', { shipment: toDraft(db, formOf(s)) })).toThrow(/انطلقت/);
    expect(() => run(db, 'shipmentDrop', { id: s.id })).toThrow();
    expectHealthy(db);
  });
  it('takes what the factory was paid before off its invoice', () => {
    advance(db, 'S-0001', 5000);
    advance(db, 'S-0001', 20000);
    const s = open(db, [A]);
    leave(db, s);
    const [b] = db.bills;
    expect(billOutstanding(db).get(b.id)).toBe(0);
    expect(db.vouchers.map(v => v.unallocated)).toEqual([0, 11500]);
    expect(partyBalances(db, ACC.advSupplier).get('S-0001')).toBe(11500);
    expectHealthy(db);
    // Cancelling the second payment opens the invoice again
    run(db, 'cancelVoucher', { id: db.vouchers[1].id, reason: 'خطأ' });
    expect(billOutstanding(db).get(b.id)).toBe(8500);
    expect(partyBalances(db, ACC.advSupplier).get('S-0001')).toBe(0);
    expectHealthy(db);
  });
  it('uses no advance before the day it was paid, when a departure is entered late', () => {
    advance(db, 'S-0001', 5000);
    leave(db, open(db, [A]), { date: '2027-01-10' });
    const je = db.journal.find(j => j.source.kind === 'adjustment')!;
    expect([db.bills[0].date, je.date]).toEqual(['2027-01-10', DAY]);
    expectHealthy(db);
  });
  it('is taken back with its invoices, and the money paid before is free again', () => {
    advance(db, 'S-0001', 5000);
    const s = open(db, [A], f => (f.lines[0].cartons = 200));
    leave(db, s, { keepRest: true });
    expect(po('PO-2027-0003')).toMatchObject({
      status: 'approved',
      restOf: A,
      lines: [{ productId: 'P-1', qty: 100, priceUsd: 12 }],
    });
    arrive(db, s, 'nasib', '2027-01-14T20:00');
    run(db, 'shipmentRecall', { id: s.id, reason: 'خطأ في السعر' });
    expect(s).toMatchObject({ status: 'loading', cur: 0 });
    expect(inTransit(db, s.id)).toBe(0);
    expect(bal(db, ACC.transit)).toBe(0);
    expect(partyBalances(db, ACC.advSupplier).get('S-0001')).toBe(5000);
    expect(db.pos.some(o => o.restOf)).toBe(false);
    expectHealthy(db);
    // Entered again with the right price: the truck is still where it had been seen
    const f = formOf(s);
    f.lines[0].priceUsd = 11;
    run(db, 'shipmentSave', { shipment: toDraft(db, f) });
    leave(db, s);
    expect(inTransit(db, s.id)).toBe(8250);
    expect([whereIs(s), s.progress]).toEqual(['الوصول إلى معبر نصيب', 0.3]);
    expectHealthy(db);
  });
  it('leaves its number to the bills that were taken back', () => {
    const s = open(db, [A]);
    leave(db, s);
    run(db, 'shipmentRecall', { id: s.id, reason: 'ألغى المصنع الطلب' });
    run(db, 'shipmentDrop', { id: s.id });
    expect([s.id, open(db, [B]).id]).toEqual(['SH-2027-001', 'SH-2027-002']);
  });
  it('cannot be taken back once a factory was paid for it', () => {
    const s = open(db, [A]);
    leave(db, s);
    run(db, 'voucher', {
      kind: 'payment',
      date: DAY,
      partyType: 'supplier',
      partyId: 'S-0001',
      partyName: 'مورد',
      method: 'cash',
      cashAccount: ACC.cash,
      amount: 100,
      allocations: [{ docId: db.bills[0].id, amount: 100 }],
      memo: '',
    });
    expect(() => run(db, 'shipmentRecall', { id: s.id, reason: 'خطأ' })).toThrow(/PV-2027-00001/);
  });
  it('lists what was ordered and stayed behind', () => {
    const s = open(db, [A, B], f => {
      f.lines[0].cartons = 260;
      f.lines.push({ ...f.lines[0], key: 99, cartons: 15, lot: 'L-2' });
    });
    expect(leftBehind(db, s).map(x => [x.order.id, x.lines[0].qty])).toEqual([[A, 25]]);
  });
});

describe('on the road', () => {
  it('stands where someone last saw it, and an earlier stop corrects a wrong one', () => {
    const s = open(db);
    expect(() => arrive(db, s, 'nasib', '2027-01-14T18:00')).toThrow(/لم تنطلق/);
    leave(db, s);
    arrive(db, s, 'nasib', '2027-01-14T18:00');
    arrive(db, s, 'haditha', '2027-01-17T09:00');
    expect(s.stages.filter(x => x.actual).map(x => x.key)).toEqual(['loading', 'nasib', 'haditha']);
    arrive(db, s, 'jaber', '2027-01-16T12:00');
    expect([s.stages[s.cur].key, s.stages.find(x => x.key === 'haditha')!.actual]).toEqual(['jaber', undefined]);
    expect(s.events.map(e => e.kind)).toEqual(['info', 'ok', 'info', 'info', 'info']);
  });
  it('changes trucks at the border', () => {
    const s = open(db, [A], f => {
      f.truckSy.driver = 'سائق أول';
      f.truckSa.driver = 'سائق ثانٍ';
    });
    leave(db, s);
    expect(truckOf(s).driver).toBe('سائق أول');
    arrive(db, s, 'transship', '2027-01-15T09:00');
    expect(truckOf(s).driver).toBe('سائق ثانٍ');
  });
  it('asks for each paper at the stop that needs it', () => {
    const s = open(db),
      state = (k: string) =>
        paperState(
          s,
          s.docs.find(d => d.key === k)!,
        );
    expect(missingPapers(s)).toEqual([]);
    leave(db, s);
    expect([state('origin'), state('transit'), state('customs')]).toEqual(['missing', 'pending', 'pending']);
    run(db, 'shipmentDoc', { id: s.id, doc: { key: 'origin', label: 'شهادة المنشأ', status: 'ok', ref: '55', date: DAY } });
    run(db, 'shipmentDoc', { id: s.id, doc: { key: 'halal', label: 'شهادة الحلال', status: 'na' } });
    arrive(db, s, 'haditha', '2027-01-17T09:00');
    run(db, 'shipmentDoc', { id: s.id, doc: { key: 'customs', label: 'البيان الجمركي', status: 'review', ref: '9001' } });
    expect([state('origin'), state('halal'), state('transit'), state('customs')]).toEqual(['ok', 'na', 'missing', 'review']);
    expect(s.declarationNo).toBe('9001');
  });
  it('has its stops in order along the road', () => {
    const at = open(db).stages.map(x => stopProgress(x.key));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect([at[0], at.at(-1)]).toEqual([0, 1]);
    expect(originProgress('دمشق - عدرا الصناعية')).toBeGreaterThan(originProgress('حماة'));
    expect(originProgress('مكان غير معروف')).toBe(0);
  });
});

describe('costs of the trip', () => {
  it('books each one with its bill, and shares it out over the goods', () => {
    const s = open(db);
    leave(db, s);
    cost(db, s, 'main_freight', 3000, { basis: 'weight' });
    cost(db, s, 'duty', 1000, { vat: 2456.25, importVat: true }, { partyId: 'S-0004' });
    // the same cost can come twice, such as waiting fees at two borders
    cost(db, s, 'port', 200, { basis: 'carton' });
    cost(db, s, 'port', 200, { basis: 'carton' });
    expect(inTransit(db, s.id)).toBe(15375 + 4400);
    const lc = landedCost(db, s),
      [p1, p3] = lc.rows;
    expect([lc.goodsSar, lc.extras, lc.importVat]).toEqual([15375, 4400, 2456.25]);
    expect([p1.share.main_freight, p3.share.main_freight]).toEqual([1800, 1200]);
    expect([p1.share.port, p3.share.port]).toEqual([300, 100]);
    expect(p1.unitCost).toBeCloseTo((13500 + 1800 + 1000 * (13500 / 15375) + 300) / 300, 2);
    expect(vat().cust).toEqual([2456.25 / 0.15, 2456.25]);
    expectHealthy(db);
  });
  it('takes several costs from one paper, each with its own VAT, and pays them with one voucher', () => {
    const s = open(db);
    leave(db, s);
    const line = { basis: 'value', currency: 'SAR', amount: 400, amountFx: 400 } as const;
    cost(db, s, '', 0, undefined, {
      partyId: 'S-0004',
      ref: 'CB-7',
      lines: [
        { ...line, key: 'duty', label: 'الرسوم', vat: 2300, importVat: true },
        { ...line, key: 'clearance', label: 'الأتعاب', vat: 60 },
      ],
      pay: { account: ACC.bankNcb, method: 'transfer' },
    });
    expect(s.costs.map(c => [c.key, c.vatRecoverable])).toEqual([
      ['duty', 2300],
      ['clearance', undefined],
    ]);
    expect(db.vouchers.at(-1)).toMatchObject({ amount: 3160, unallocated: 0 });
    expect(vat()).toMatchObject({ cust: [2300 / 0.15, 2300], loc: [400, 60] });
    expectHealthy(db);
  });
  it('uses the value when the weight of an item is not known', () => {
    db.products.find(p => p.id === 'P-3')!.cartonKg = 0;
    const s = open(db);
    leave(db, s);
    cost(db, s, 'main_freight', 1000, { basis: 'weight' });
    expect(landedCost(db, s).rows.map(r => r.share.main_freight)).toEqual([878.05, 121.95]);
  });
  it('takes a wrong one back, but not one that was paid', () => {
    const s = open(db);
    leave(db, s);
    cost(db, s, 'main_freight', 3000);
    cost(db, s, 'insurance', 90, {}, { pay: { account: ACC.cash, method: 'cash' } });
    const [freight, ins] = s.costs;
    expect(billOutstanding(db).get(ins.billId!)).toBe(0);
    run(db, 'shipmentCostDrop', { id: s.id, billId: freight.billId, reason: 'مكرر' });
    expect(() => run(db, 'shipmentCostDrop', { id: s.id, billId: ins.billId, reason: 'مكرر' })).toThrow(/السند/);
    expect(s.costs.map(c => c.key)).toEqual(['insurance']);
    expect(inTransit(db, s.id)).toBe(15375 + 90);
    expectHealthy(db);
  });
});

describe('receiving', () => {
  const ready = () => {
    const s = open(db);
    leave(db, s);
    cost(db, s, 'main_freight', 3000, { basis: 'weight' });
    return s;
  };
  it('puts everything on the shelves at its landed cost', () => {
    const s = ready();
    run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, countForm(s)) });
    expect(s).toMatchObject({ status: 'delivered', deliveredDate: DAY, progress: 1 });
    expect(whereIs(s)).toBe('في المستودع');
    expect(inTransit(db, s.id)).toBe(0);
    expect(stockOf(db, 'P-1')).toBe(400);
    expect(db.batches.slice(-2).map(b => [b.id, b.lot, b.expiryDate, b.unitCost])).toEqual([
      ['B-27001-01', 'L-P-1', '2027-12-01', 51],
      ['B-27001-02', 'L-P-3', '2027-12-01', 30.75],
    ]);
    expect(batchSupplier(db, db.batches.at(-1)!)!.name).toBe('مصنع ثانٍ');
    // Stops that nobody wrote down stay without a time
    expect(s.stages.filter(x => x.actual).map(x => x.key)).toEqual(['loading', 'warehouse']);
    expect([po(A).status, po(B).status]).toEqual(['received', 'received']);
    expect(() => run(db, 'receiveShipment', { id: s.id })).toThrow(/استُلمت/);
    expectHealthy(db);
  });
  it('writes off what is missing, and takes the part of the factory off its invoice', () => {
    const s = ready(),
      lines = countForm(s),
      bill = db.bills[0];
    lines[0].good = 290;
    run(db, 'receiveShipment', {
      id: s.id,
      date: DAY,
      count: toCount(db, s, lines, { billId: bill.id, amount: 450 }, 'كراتين مبللة'),
    });
    expect(s.count).toMatchObject({ loss: 510, claim: { amount: 450 }, note: 'كراتين مبللة' });
    expect(bal(db, ACC.damage)).toBe(60);
    expect(billOutstanding(db).get(bill.id)).toBe(13050);
    expect(stockOf(db, 'P-1')).toBe(390);
    expect(inTransit(db, s.id)).toBe(0);
    expectHealthy(db);
  });
  it('keeps a bill that a claim was taken off', () => {
    const s = ready(),
      lines = countForm(s),
      bill = db.bills.at(-1)!;
    lines[0].good = 290;
    run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, lines, { billId: bill.id, amount: 510 }) });
    expect(bal(db, ACC.damage)).toBe(0);
    expect(() => run(db, 'shipmentCostDrop', { id: s.id, billId: bill.id, reason: 'خطأ' })).toThrow(/بدل نقص/);
    expect(s.costs).toHaveLength(1);
    expectHealthy(db);
  });
  it('shares the cost over more cartons when the factory sent some extra', () => {
    const s = ready(),
      lines = countForm(s);
    lines[0].good = 306;
    run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, lines) });
    expect(db.batches.at(-2)).toMatchObject({ qty: 306, unitCost: 50 });
    expect(inTransit(db, s.id)).toBe(0);
    expectHealthy(db);
  });
  it('lets nothing in without a valid expiry date, and changes nothing', () => {
    const s = ready(),
      lines = countForm(s),
      before = db.batches.length;
    lines[1].expiryDate = '';
    expect(() => run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, lines) })).toThrow(/صلاحية/);
    lines[1].expiryDate = '2027-01-10';
    expect(() => run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, lines) })).toThrow(/منتهية/);
    expect(db.batches).toHaveLength(before);
    // Unless none of it goes in
    lines[1].good = 0;
    run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, lines) });
    expect(db.batches).toHaveLength(before + 1);
    expectHealthy(db);
  });
  it('refuses a claim above the loss or above what is still owed', () => {
    const s = ready(),
      lines = countForm(s),
      id = db.bills[0].id;
    lines[0].good = 299;
    const go = (amount: number) =>
      run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, lines, { billId: id, amount }) });
    expect(() => go(52)).toThrow(/قيمة النقص/);
    db.bills[0].credited = 13490;
    expect(() => go(20)).toThrow(/المتبقي/);
  });
  it('spreads a bill that comes late over what is left and what was sold', () => {
    const s = ready();
    run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, countForm(s)) });
    // from the old stock first, then 50 cartons of this shipment
    db.batches.filter(b => b.productId === 'P-1' && b.id !== 'B-27001-01').forEach(b => (b.status = 'hold'));
    sell(db, 50);
    const cogs = bal(db, ACC.cogs),
      b = db.batches.find(x => x.id === 'B-27001-01')!;
    cost(db, s, 'clearance', 800, { basis: 'carton', vat: 120 }, { date: '2027-01-10', partyId: 'S-0004' });
    expect(b.unitCost).toBe(53);
    expect(bal(db, ACC.cogs) - cogs).toBeCloseTo(100, 2);
    expect(inTransit(db, s.id)).toBe(0);
    expect(vat().loc).toEqual([800, 120]);
    expectHealthy(db);
    run(db, 'shipmentCostDrop', { id: s.id, billId: s.costs.at(-1)!.billId, reason: 'ليست لنا' });
    expect(b.unitCost).toBe(51);
    expect(bal(db, ACC.cogs)).toBeCloseTo(cogs, 2);
    expect(inTransit(db, s.id)).toBe(0);
    expect(vat().loc).toEqual([0, 0]);
    expectHealthy(db);
  });
  it('takes in goods that cost nothing', () => {
    const s = open(db, [A], f => (f.lines[0].priceUsd = 0));
    leave(db, s);
    expect(db.bills).toEqual([]);
    run(db, 'receiveShipment', { id: s.id, date: DAY, count: toCount(db, s, countForm(s)) });
    expect(db.batches.at(-1)).toMatchObject({ qty: 300, unitCost: 0 });
    expectHealthy(db);
  });
});

describe('suppliers’ bills', () => {
  const bill = () =>
    run(db, 'billAdd', {
      supplierId: 'S-0002',
      ref: 'K-1',
      date: DAY,
      dueDate: DAY,
      desc: 'خدمة',
      amount: 200,
      vat: 30,
      currency: 'SAR',
      amountFx: 200,
      debitAccount: ACC.misc,
    }).ref!;
  it('are cancelled by a reversing entry, in the return of that quarter', () => {
    const id = bill();
    run(db, 'billCancel', { id, reason: 'مكررة' }, '2027-04-03');
    expect(billOutstanding(db).get(id)).toBe(0);
    expect(vat().loc).toEqual([200, 30]);
    expect(vat('2027-04-03').loc).toEqual([-200, -30]);
    expect(() => run(db, 'billCancel', { id, reason: 'مكررة' })).toThrow();
    expectHealthy(db);
  });
  it('can use an earlier payment, up to what is left of it', () => {
    advance(db, 'S-0002', 100);
    const id = bill();
    expect(() => run(db, 'advanceApply', { billId: id, amount: 101 })).toThrow(/أقل/);
    run(db, 'advanceApply', { billId: id, amount: 100 });
    expect(billOutstanding(db).get(id)).toBe(130);
    expectHealthy(db);
  });
  it('stay as they are when they brought goods or belong to a truck', () => {
    const s = open(db, [A]);
    leave(db, s);
    expect(() => run(db, 'billCancel', { id: db.bills[0].id, reason: 'x' })).toThrow(s.id);
    run(db, 'stockIn', {
      supplierId: 'S-0002',
      ref: 'F-9',
      date: DAY,
      dueDate: DAY,
      vat: 0,
      lines: [{ productId: 'P-3', qty: 5, unitCost: 20, expiryDate: '2027-09-01' }],
    });
    expect(() => run(db, 'billCancel', { id: db.bills.at(-1)!.id, reason: 'x' })).toThrow(/المستودع/);
  });
});

describe('the demo', () => {
  it('lets a visitor take the truck at the factory all the way', () => {
    db = buildDB();
    const s = db.shipments.find(x => x.status === 'loading')!,
      day = db.journal.at(-1)!.date;
    leave(db, s, { date: day, bills: billForms(db, s, day).map(b => ({ ...b, ref: 'F' })) });
    expect(db.bills.slice(-2).map(b => b.supplierId)).toEqual(['S-0008', 'S-0009']);
    cost(db, s, 'main_freight', 9000, {}, { date: day, partyId: 'S-0021' });
    const n = db.batches.length;
    run(db, 'receiveShipment', { id: s.id, date: day, count: toCount(db, s, countForm(s)) });
    expect(db.batches.length).toBeGreaterThan(n);
    expect(new Set(db.batches.map(b => b.id)).size).toBe(db.batches.length);
    expect(inTransit(db, s.id)).toBe(0);
    expectHealthy(db);
  });
});
