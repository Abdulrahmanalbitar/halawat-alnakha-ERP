import { beforeEach, describe, expect, it, vi } from 'vitest';
// The advice counts from today, so these tests run on a fixed day: Thursday 14 January 2027.
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 14, 10) }));
import type { DB, Shipment } from '../src/data/types';
import { ACC, inTransit, landedCost } from '../src/data/engine';
import { stopProgress } from '../src/data/geo/places';
import { buildDB } from '../src/data/seed/build';
import { alerts } from '../src/lib/alerts';
import { aheadPart, orderReady, orderText, restDue } from '../src/lib/orders';
import { shipChecks } from '../src/lib/shipAdvice';
import { costProblems, costRow, costTotal, importVat, nextCost, toCost, type CostForm } from '../src/lib/shipCost';
import {
  billForms,
  claimBills,
  countForm,
  countProblem,
  freeOrders,
  lostOf,
  newForm,
  problems,
  splitCount,
  tripDays,
  type ShipForm,
} from '../src/lib/shipForm';
import { newArrival, nextSpot, saysSomething, spots, toMove, type MoveForm } from '../src/lib/shipMove';
import { arrivesIn, expectedAt, travelled, usualCosts, whereIs } from '../src/lib/shipments';
import { bal, run, sum } from './helpers';
import { A, B, DAY, buyer, cost, leave, open } from './shipping';

let db: DB;
beforeEach(() => {
  db = buyer();
});
/** What the driver said, on top of what the dialog shows when it opens. */
const said = (s: Shipment, spot: string, x: Partial<MoveForm> = {}): MoveForm => ({
  spot,
  date: DAY,
  time: '10:00',
  held: false,
  eta: s.eta,
  etaTime: s.etaTime,
  note: '',
  ...x,
});
const move = (s: Shipment, spot: string, x: Partial<MoveForm> = {}) => run(db, 'shipmentMove', toMove(s, said(s, spot, x)));
/** A truck that left some days ago and is expected on a given day. */
const gone = (departDate: string, eta: string, change: (f: ShipForm) => void = () => {}) => {
  const s = open(db, [A, B], f => {
    Object.assign(f, { departDate, eta });
    change(f);
  });
  leave(db, s, { date: departDate });
  return s;
};
const keys = (s: Shipment) => shipChecks(db, s).map(c => c.key);
const check = (s: Shipment, key: string) => shipChecks(db, s).find(c => c.key === key);

describe('where the truck is', () => {
  it('offers the places in the order a truck passes them, from its own factory on', () => {
    const names = (s: Shipment) => spots(s).map(x => x.label);
    expect(names(open(db))).toEqual([
      'حماة',
      'حمص',
      'دمشق',
      'معبر نصيب',
      'ساحة المناقلة',
      'معبر جابر',
      'خرجت من جابر',
      'الأزرق',
      'معبر العمري',
      'منفذ الحديثة',
      'خرجت من الحديثة',
      'القريات',
      'سكاكا',
      'حائل',
      'بريدة',
    ]);
    run(db, 'shipmentDrop', { id: 'SH-2027-001' });
    const s = open(db, [A], f => Object.assign(f, { origin: 'دمشق - عدرا', transship: false }));
    expect(names(s).slice(0, 2)).toEqual(['معبر نصيب', 'معبر جابر']);
  });
  it('follows the truck from town to border and on', () => {
    const s = gone('2027-01-11', '2027-01-18');
    expect([whereIs(s), nextSpot(s)!.id]).toEqual(['في الطريق إلى نصيب', 'nasib']);
    move(s, 'حمص', { date: '2027-01-11', time: '15:00' });
    expect([s.status, whereIs(s), s.events.at(-1)!.text]).toEqual(['in_transit', 'في حمص', 'الشاحنة في حمص']);
    move(s, 'nasib', { date: '2027-01-12' });
    expect([s.status, s.progress, nextSpot(s)!.id]).toEqual(['at_border', +stopProgress('nasib').toFixed(3), 'transship']);
    // The first news from a town in Jordan also tells that the truck left the border
    move(s, 'الأزرق', { date: '2027-01-13' });
    expect([s.status, s.stages[s.cur].key, whereIs(s)]).toEqual(['in_transit', 'transit', 'في الأزرق']);
    move(s, 'haditha');
    expect([nextSpot(s)!.id, arrivesIn(s)]).toEqual(['onroad', 'تصل بعد 4 أيام']);
    move(s, 'onroad');
    expect([s.status, whereIs(s)]).toEqual(['in_transit', 'الطريق إلى الرياض']);
    // Back to an earlier place, because the last news was wrong
    move(s, 'omari', { date: '2027-01-13', time: '20:00' });
    expect([s.stages[s.cur].key, s.stages.find(x => x.key === 'haditha')!.actual]).toEqual(['omari', undefined]);
    expect(s.stages.filter(x => x.actual).map(x => x.key)).toEqual(['loading', 'nasib', 'transit', 'omari']);
  });
  it('counts the way from the factory it left, not from Aleppo', () => {
    const s = gone('2027-01-11', '2027-01-18', f => Object.assign(f, { origin: 'دمشق - عدرا' }));
    expect(travelled(s)).toBeCloseTo(0, 2);
    move(s, 'nasib', { date: '2027-01-12' });
    expect([travelled(s) > 0, travelled(s) < s.progress]).toEqual([true, true]);
    move(s, 'بريدة', { date: '2027-01-13' });
    expect([travelled(s) > 0.7, travelled(s) < 1]).toEqual([true, true]);
    expect(travelled({ ...s, status: 'delivered' })).toBe(1);
  });
  it('is held at a border and let go again', () => {
    const s = gone('2027-01-12', '2027-01-19');
    move(s, 'nasib', { date: '2027-01-13', held: true, note: 'طُلبت عينة' });
    expect([s.status, s.events.at(-1)!.kind, s.events.at(-1)!.text]).toEqual([
      'customs',
      'bad',
      'وصلت الشاحنة إلى معبر نصيب، الشاحنة محتجزة في معبر نصيب، طُلبت عينة',
    ]);
    // Still held, and only the arrival changed
    move(s, '', { held: true, eta: '2027-01-21' });
    expect([s.status, s.eta, s.events.at(-1)!.text]).toEqual(['customs', '2027-01-21', 'الوصول المتوقع 21 يناير 10:00']);
    move(s, '');
    expect([s.status, s.events.at(-1)!.text]).toEqual(['at_border', 'انتهى الاحتجاز في معبر نصيب']);
  });
  it('works out a new arrival from the rest of the plan', () => {
    const s = gone('2027-01-11', '2027-01-18'),
      at = (id: string) => spots(s).find(x => x.id === id)!,
      planned = (key: string) => s.stages.find(x => x.key === key)!.planned;
    expect(newArrival(s, at('omari'), planned('omari'))).toBe('2027-01-18T10:00');
    const day = planned('omari').slice(0, 8) + String(Number(planned('omari').slice(8, 10)) + 1).padStart(2, '0');
    expect(newArrival(s, at('omari'), day + planned('omari').slice(10))).toBe('2027-01-19T10:00');
    // Further on the same leg, less of it is left
    expect(newArrival(s, at('حائل'), '2027-01-17T08:00') < newArrival(s, at('سكاكا'), '2027-01-17T08:00')).toBe(true);
  });
  it('writes nothing down when nothing was said', () => {
    const s = gone('2027-01-12', '2027-01-19');
    expect(saysSomething(s, said(s, ''))).toBe(false);
    expect(saysSomething(s, said(s, '', { note: 'ينتظر الدور' }))).toBe(true);
    expect(saysSomething(s, said(s, '', { etaTime: '14:00' }))).toBe(true);
  });
});

describe('what a shipment still needs', () => {
  it('names what is missing before it leaves, the most urgent first', () => {
    const s = open(db, [A, B], f => {
      Object.assign(f, { departDate: '2027-01-12', eta: '2027-01-20' });
      f.lines[0].expiryDate = '';
      f.lines[1].priceUsd = '';
    });
    expect(keys(s)).toEqual(['undated', 'leave', 'unpriced', 'papers', 'register', 'room', 'driver']);
    expect(check(s, 'unpriced')!.text).toBe('صنف بدون سعر');
    expect(usualCosts(s)).toEqual(['main_freight', 'duty']);
  });
  it('asks for the customs declaration two days before the Saudi border', () => {
    const s = gone('2027-01-11', '2027-01-18');
    s.docs.filter(d => d.key !== 'customs').forEach(d => (d.status = 'ok'));
    expect(expectedAt(s, 'haditha').slice(0, 10)).toBe('2027-01-14');
    expect(check(s, 'declare')!.tone).toBe('bad');
    move(s, '', { eta: '2027-01-21' });
    expect([expectedAt(s, 'haditha').slice(0, 10), check(s, 'declare')!.tone]).toEqual(['2027-01-17', 'warn']);
    move(s, '', { eta: '2027-01-26' });
    expect(check(s, 'declare')).toBeUndefined();
    run(db, 'shipmentDoc', { id: s.id, doc: { key: 'customs', label: 'البيان الجمركي', status: 'review', ref: '9001' } });
    move(s, '', { eta: '2027-01-18' });
    expect(check(s, 'declare')).toBeUndefined();
  });
  it('says when nobody heard from the driver, when it is late, and when it is held', () => {
    const s = gone('2027-01-10', '2027-01-19');
    expect(check(s, 'quiet')!.text).toBe('لا خبر عن الشاحنة منذ 4 أيام');
    move(s, 'nasib');
    expect(check(s, 'quiet')).toBeUndefined();
    move(s, '', { held: true });
    expect(shipChecks(db, s)[0]).toMatchObject({ key: 'held', tone: 'bad', text: 'الشاحنة متوقفة في معبر نصيب' });
    move(s, 'onroad');
    s.eta = '2027-01-12';
    expect([check(s, 'late')!.text, arrivesIn(s)]).toEqual(['تأخرت عن موعدها يومين', 'متأخرة يومين']);
    // At a border on the day it should arrive it waits for its release, whatever the plan said
    move(s, 'haditha');
    expect([keys(s)[0], arrivesIn(s)]).toEqual(['held', 'تنتظر الفسح']);
  });
  it('prepares the warehouse the day before, and asks for the costs after the border', () => {
    const s = gone('2027-01-08', '2027-01-15');
    expect([check(s, 'room')!.text, check(s, 'costs')]).toEqual(['تصل غداً الساعة 10:00', undefined]);
    move(s, 'onroad');
    expect(check(s, 'costs')!.text).toBe('لم تُسجَّل أجرة الشاحنة إلى السعودية، ولا الرسوم الجمركية');
    cost(db, s, 'main_freight', 3000);
    expect([usualCosts(s), check(s, 'costs')!.text]).toEqual([['duty'], 'لم تُسجَّل الرسوم الجمركية']);
  });
  it('shows up in the bell of the company, one line for each shipment', () => {
    const s = gone('2027-01-08', '2027-01-15'),
      list = () => alerts({ ...db }).filter(a => a.key.startsWith('ship-'));
    expect(list().map(a => a.key)).toEqual([`ship-${s.id}-declare`, `ship-${s.id}-room`]);
    expect(list()[0]).toMatchObject({ tone: 'bad', to: `/shipments/${s.id}` });
    const { rows } = landedCost(db, s);
    run(db, 'receiveShipment', {
      id: s.id,
      date: DAY,
      time: '12:00',
      count: {
        lines: rows.map(r => ({
          productId: r.productId,
          lot: 'L',
          expiryDate: '2027-12-01',
          cartons: r.cartons,
          lost: 0,
          unitCost: r.unitCost,
        })),
        loss: 0,
      },
    });
    expect(list().map(a => a.key)).toEqual([`ship-${s.id}-costs`]);
  });
});

describe('the form of a shipment', () => {
  it('names what has to be written before it can be saved', () => {
    const f = newForm(db, [A]);
    expect(problems(f)).toEqual([]);
    expect(problems({ ...f, origin: ' ', rate: '', eta: f.departDate, etaTime: '07:00' })).toEqual([
      'اكتب مكان التحميل',
      'موعد الوصول قبل موعد الانطلاق',
      'اكتب سعر الدولار',
    ]);
    expect(problems(newForm(db, []))).toEqual(['أضف صنفاً واحداً على الأقل مع عدد كراتينه']);
    const [l] = f.lines;
    expect(problems({ ...f, lines: [l, { ...l, cartons: '' }] })).toEqual(['أكمل الصنف والكمية في كل سطر']);
    expect(problems({ ...f, lines: [{ ...l, productionDate: '2027-01-02', expiryDate: '2027-01-01' }] })).toEqual([
      'تاريخ انتهاء قبل تاريخ الإنتاج',
    ]);
  });
  it('offers the orders that wait at a factory, and the days of the last trips', () => {
    expect(freeOrders(db).map(o => o.id)).toEqual([B, A]);
    expect(tripDays(db)).toBe(7);
    const s = open(db, [A]);
    expect([freeOrders(db).map(o => o.id), freeOrders(db, s.id).map(o => o.id)]).toEqual([[B], [B, A]]);
    Object.assign(s, { departDate: '2027-01-01', deliveredDate: '2027-01-12' });
    expect(tripDays(db)).toBe(11);
  });
});

describe('counting the cartons', () => {
  it('takes some of a line apart for another date and still knows what is missing', () => {
    const s = gone('2027-01-08', '2027-01-14'),
      start = countForm(s),
      lines = splitCount(start, start[0]);
    expect(lines.map(l => [l.productId, l.loaded, l.good])).toEqual([
      ['P-1', 300, 300],
      ['P-1', 0, ''],
      ['P-3', 100, 100],
    ]);
    Object.assign(lines[0], { good: 250 });
    Object.assign(lines[1], { good: 45 });
    expect([lostOf(lines, lines[0]), lostOf(lines, lines[1])]).toEqual([
      { loaded: 300, good: 295 },
      { loaded: 300, good: 295 },
    ]);
    // A second part of the same line belongs to the line it came from
    expect(splitCount(lines, lines[1]).map(l => l.key)).toHaveLength(4);
    expect(new Set(splitCount(lines, lines[1]).map(l => l.key)).size).toBe(4);
    expect(countProblem(lines[1], DAY)).toBe('مطلوب، اقرأه من الكرتونة');
    expect(countProblem({ ...lines[1], expiryDate: DAY }, DAY)).toBe('منتهية، اكتبها مع التالف');
    expect(countProblem({ ...lines[1], good: 0 }, DAY)).toBe('');
  });
  it('offers the bills that a loss can be taken off', () => {
    const s = gone('2027-01-08', '2027-01-14');
    cost(db, s, 'main_freight', 3000);
    cost(db, s, 'clearance', 800, { vat: 120 }, { partyId: 'S-0004' });
    expect(claimBills({ ...db }, s).map(x => [x.bill.supplierId, x.open])).toEqual([
      ['S-0001', 13500],
      ['S-0002', 1875],
      ['S-0003', 3000],
    ]);
  });
});

describe('the paper of a cost', () => {
  const form = (x: Partial<CostForm> = {}): CostForm => ({
    partyId: 'S-0003',
    ref: '77',
    date: DAY,
    dueDate: '2027-02-13',
    currency: 'SAR',
    rate: 3.75,
    rows: [{ ...costRow('main_freight'), amount: 1000 }],
    account: '',
    payRef: '',
    ...x,
  });
  it('is asked for in the order the bills come', () => {
    const s = gone('2027-01-08', '2027-01-15');
    expect(nextCost(s)).toBe('main_freight');
    cost(db, s, 'main_freight', 3000);
    expect(nextCost(s)).toBe('duty');
    expect(importVat(s, 15375, 1000)).toBe(2906.25);
  });
  it('is complete before it is saved', () => {
    expect(costProblems(form(), () => 0)).toEqual([]);
    expect(costProblems(form({ partyId: '', ref: ' ', rows: [costRow('other')] }), () => 0)).toEqual([
      'اختر الجهة التي أصدرت الفاتورة',
      'اكتب رقم الفاتورة أو البيان',
      'اكتب مبلغ كل بند',
      'اكتب اسم المصروف',
    ]);
    expect(costProblems(form({ account: ACC.cash }), () => 999)).toEqual(['رصيد الحساب المختار لا يكفي']);
    expect(costProblems(form({ account: ACC.cash }), () => 1000)).toEqual([]);
  });
  it('keeps dollars and riyals apart, and pays at once from an account', () => {
    const s = gone('2027-01-08', '2027-01-15'),
      usd = form({ currency: 'USD', account: ACC.bankNcb, payRef: ' 5 ' });
    expect(costTotal(usd)).toBe(3750);
    const entry = toCost(s, usd, 'transfer');
    expect(entry).toMatchObject({ dueDate: DAY, pay: { account: ACC.bankNcb, method: 'transfer', ref: '5' } });
    expect(entry.lines[0]).toMatchObject({ amount: 3750, amountFx: 1000, currency: 'USD' });
    run(db, 'shipmentCost', entry);
    expect(landedCost(db, s).total).toBe(15375 + 3750);
    // Only the VAT that customs collects at the border counts as import VAT
    const duty = form({ rows: [{ ...costRow('duty'), amount: 500, vat: 100 }] });
    expect(toCost(s, duty, 'cash').lines[0].importVat).toBe(true);
    expect(
      toCost(s, form({ rows: [{ ...costRow('main_freight'), amount: 1, vat: 1 }] }), 'cash').lines[0].importVat,
    ).toBeUndefined();
  });
});

describe('orders to the factory', () => {
  it('reads the part that is paid ahead from the terms', () => {
    expect(['30% مقدم والباقي عند التحميل', 'مقدم 40٪', '50 % دفعة مقدمة', 'آجل 30 يوم', '', 'مقدم 0%'].map(aheadPart)).toEqual([
      0.3,
      0.4,
      0.5,
      undefined,
      undefined,
      undefined,
    ]);
  });
  it('reads from them when the rest is due', () => {
    const due = (terms: string) => restDue(terms, '2027-01-14', '2027-01-21');
    expect(
      ['آجل 60 يوماً', 'آجل ١٠ أيام', '30% مقدم والباقي عند التحميل', '30% مقدماً و70% عند الوصول', '15 يوماً بعد التسليم', ''].map(
        due,
      ),
    ).toEqual(['2027-03-15', '2027-01-24', '2027-01-14', '2027-01-21', '2027-02-05', '2027-02-13']);
    const s = open(db);
    db.pos.find(o => o.id === A)!.paymentTerms = '30% مقدم والباقي عند التحميل';
    expect(billForms(db, s, DAY).map(b => b.dueDate)).toEqual([DAY, '2027-02-13']);
  });
  it('becomes a message that asks for the dates', () => {
    const o = db.pos.find(x => x.id === A)!,
      text = orderText(db, { ...o, paymentTerms: '30% مقدم' });
    expect(text).toContain('أمر شراء PO-2027-0001');
    expect(text).toContain('الإجمالي: 3,600.00 دولار');
    expect(text).toContain('الدفع: 30% مقدم');
    expect(text).toContain('تاريخ الانتهاء');
  });
  it('waits at the factory until it is on a truck', () => {
    expect(db.pos.map(orderReady)).toEqual([true, true]);
    open(db, [A]);
    expect(db.pos.filter(orderReady).map(o => o.id)).toEqual([B]);
  });
});

describe('the demo', () => {
  it('has every shipment on the road in the books at its landed cost', () => {
    db = buildDB();
    const road = db.shipments.filter(s => !['delivered', 'planned', 'loading'].includes(s.status));
    expect(road.length).toBeGreaterThan(1);
    for (const s of road) {
      expect(inTransit(db, s.id)).toBeCloseTo(landedCost(db, s).total, 0);
      expect(s.stages.slice(0, s.cur + 1).every(x => x.actual)).toBe(true);
    }
    expect(sum(db.shipments.map(s => inTransit(db, s.id)))).toBeCloseTo(bal(db, ACC.transit), 0);
    for (const s of db.shipments)
      expect(shipChecks(db, s).every(c => c.text && !/undefined|NaN|null/.test(c.text + c.sub))).toBe(true);
  });
});
