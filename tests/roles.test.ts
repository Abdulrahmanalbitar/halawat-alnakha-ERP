import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 14, 10) }));
import type { DB, Role } from '../src/data/types';
import { complete } from '../src/data/complete';
import { buildDB } from '../src/data/seed/build';
import { can, mayDo, mayOpen, mayTry, moduleOf, sees, viewFor } from '../src/lib/access';
import { alerts } from '../src/lib/alerts';
import { ask, quickQuestions } from '../src/lib/assistant';
import { realCustomers } from '../src/lib/customers';
import { TODAY, addDays } from '../src/lib/dates';
import { forecast } from '../src/lib/forecast';
import { REPORTS, seen } from '../src/lib/reports';
import { countForm, splitCount, type CountLine } from '../src/lib/shipForm';
import { setupSteps } from '../src/lib/setup';
import { company, expectHealthy, run, working } from './helpers';
import { buyer, cost, leave, open } from './shipping';

const demo = buildDB();
const atWork = working();
/** The books as they reach the screens of someone with this role. A rep is the first of them. */
const seenBy = (db: DB, role: Role): DB => {
  const rep = role.id === 'rep' ? db.reps[0].id : undefined,
    v = viewFor({ ...db, roles: [...db.roles.filter(r => r.id !== role.id), role] }, role, rep);
  return { ...v, me: { ...v.me, role: role.id, rep } };
};
/** Every default role but the manager's, and people who see just one part of the system. */
const ROLES: Role[] = [
  ...demo.roles.filter(r => r.id !== 'admin'),
  ...Object.keys(demo.roles.find(r => r.id === 'admin')!.perms).map(m => ({
    id: `only-${m}`,
    name: m,
    desc: '',
    perms: { dashboard: ['view' as const], [m]: ['view' as const] },
  })),
];
/** A figure they may not see must not come out as nothing at all, nor as a dash in the middle of a sentence. */
const HOLES = /undefined|NaN|Infinity|\[object|null|— ر\.س|بقيمة —/;

const name = (list: { name: string }[]) => list[0]?.name ?? 'لا أحد';
const asked = (db: DB) => [
  ...quickQuestions(db),
  'شو في اليوم أهم شي؟',
  'كم وصلنا من هدف الشهر؟',
  'وين الشاحنة الآن؟',
  'شو حمولة الشاحنة؟',
  'شو المستندات الناقصة للشحنات؟',
  'كم تكلف الكرتونة الواصلة؟',
  `كم تكلف ${name(db.products)}؟`,
  'شو رح تنتهي صلاحيته قريباً؟',
  'شو الأصناف بدون تاريخ صلاحية؟',
  'مين متأخر بالدفع؟',
  'كم بعنا أمس؟',
  'كم بعنا الشهر الماضي؟',
  'كم الربح هذا الشهر؟',
  'كم بعنا في الرياض؟',
  'مين لازم نزوره اليوم؟',
  'شو الأصناف الناقصة؟',
  'شو الأصناف الراكدة؟',
  'شو الأصناف السريعة؟',
  'شو العروض السارية؟',
  'كم مخزوننا؟',
  'كم عندنا سكاكر؟',
  'شو وضع العملاء المحتملين؟',
  'كم عمولات المناديب؟',
  'مين أحسن مندوب؟',
  'كم السيولة؟',
  'كم حصلنا اليوم؟',
  'كم شيك تحت التحصيل؟',
  'كم علينا للموردين؟',
  'كم الضريبة؟',
  'كم الرواتب؟',
  'أي وثائق لازم تتجدد؟',
  'شو الأكثر مبيعاً؟',
  'كم عميل عندنا؟',
  'مين العملاء الجدد؟',
  'كم فرع بحاجة تعبئة؟',
  'شو مهام خطة 90 يوم؟',
  'شو باقي لنبدأ الشغل؟',
  'سند قبض جديد 5000',
  'سند صرف للمورد',
  'اعمل فاتورة جديدة',
  'المبيعات حسب المدينة',
  'تقرير المخزون',
  'كيف أضيف صنف؟',
  'كيف أضيف شحنة؟',
  'كيف نلغي سند قبض؟',
  'كيف آخذ نسخة احتياطية؟',
  `شو وضع ${name(realCustomers(db))}؟`,
  `شو وضع ${name(db.products)}؟`,
  `شو وضع ${name(db.reps)}؟`,
  `شو وضع ${name(db.leads)}؟`,
  'شو الطلبات المطلوب تجهيزها؟',
  'شو وضع الطلبات؟',
  'الطلبات المتأخرة',
  'شو الطلبات الناقصة؟',
  'الطلبات الجاهزة',
  'شو وضع عروض الأسعار؟',
  ...db.orders.slice(0, 5).map(o => `الطلب ${o.id}`),
  ...db.quotes.slice(0, 5).map(q => `عرض السعر ${q.id}`),
  `طلبات ${name(realCustomers(db))}`,
  `سجل طلب لـ ${name(realCustomers(db))}`,
  `اعمل عرض سعر لـ ${name(realCustomers(db))}`,
  'كيف أسجل طلب عميل؟',
  'كيف أجهز طلب؟',
  'كيف ألغي طلب عميل؟',
  'كيف أعمل عرض سعر؟',
];

describe.each([
  ['the demo', demo],
  ['a company at work', atWork],
])('%s', (_, db) => {
  describe.each(ROLES.map(r => [r.id, r] as const))('as %s', (_, role) => {
    const mine = seenBy(db, role);
    it('answers what it offers, and says so when a question is not for this person', () => {
      for (const q of quickQuestions(mine)) {
        const a = ask(mine, q);
        expect([q, a.unknown, a.denied]).toEqual([q, undefined, undefined]);
      }
      // Names of customers and goods come from the whole books, as someone could have heard them
      for (const q of asked(db)) {
        const a = ask(mine, q);
        expect(JSON.stringify([q, a])).not.toMatch(HOLES);
        for (const l of a.links ?? []) expect([q, l.to, mayOpen(role, l.to)]).toEqual([q, l.to, true]);
      }
    });
    it('opens only alerts, steps and reports with everything in them', () => {
      expect(JSON.stringify(alerts(mine))).not.toMatch(HOLES);
      for (const a of alerts(mine)) expect([a.to, mayOpen(role, a.to)]).toEqual([a.to, true]);
      for (const s of setupSteps(mine)) expect([s.key, mayOpen(role, s.to)]).toEqual([s.key, true]);
      for (const r of REPORTS.filter(x => mayTry(role, x.op))) {
        const out = seen(r.run(mine, addDays(TODAY, -90), addDays(TODAY, 400)));
        expect(JSON.stringify([r.id, out])).not.toMatch(HOLES);
        expect(out.cols.length, r.id).toBeGreaterThan(1);
        expect(out.rows.flat().filter(x => Number.isNaN(x))).toEqual([]);
        if (out.chart) expect(out.cols[out.chart.col], r.id).toBeDefined();
      }
      if (sees(mine, 'batches')) expect(JSON.stringify(forecast(mine))).not.toMatch(/NaN|null,"next30"/);
    });
  });
});

describe('what a person may open', () => {
  const role = (perms: Role['perms']): Role => ({ id: 'x', name: 'x', desc: '', perms });
  const store = demo.roles.find(r => r.id === 'warehouse')!;
  it('follows the part of the system a page belongs to', () => {
    expect(['/', '/assistant', '/inventory/expiry', '/shipments/S-1', '/account'].every(p => mayOpen(store, p))).toBe(true);
    expect(['/finance', '/customers/C-1', '/sales/invoices', '/settings', '/hr', '/reports'].some(p => mayOpen(store, p))).toBe(
      false,
    );
    expect(moduleOf('/sales/pos?x=1')).toBe('pos');
    expect(mayOpen(undefined, '/')).toBe(false);
  });
  it('asks for more where a page is a form, or is all figures', () => {
    // He counts what a truck brings, but writes no shipment and sees no sales
    expect(mayOpen(store, '/shipments/S-1/receive')).toBe(true);
    expect(mayOpen(store, '/inventory/receive')).toBe(true);
    for (const p of ['/shipments/new', '/shipments/S-1/edit', '/distribution', '/distribution/plan?tab=week', '/import'])
      expect([p, mayOpen(store, p)]).toEqual([p, false]);
    expect(mayOpen(store, '/distribution/visits')).toBe(true);
    const looks = role({ finance: ['view'], inventory: ['view'], shipments: ['view'] });
    expect(mayOpen(looks, '/finance/vouchers')).toBe(true);
    for (const p of ['/finance/vouchers/new?kind=receipt', '/inventory/receive/', '/shipments/S-1/receive'])
      expect([p, mayOpen(looks, p)]).toEqual([p, false]);
  });
  it('takes no permission for an operation', () => {
    const all = role({ sales: ['view', 'create', 'approve'], finance: ['view'] });
    // Names that a button may ask for are not names of entries
    for (const op of ['sales.create', 'cost', 'money', 'admin', 'toString', '__proto__', ''])
      expect([op, mayDo(all, op, {}, demo)]).toEqual([op, false]);
    expect(mayTry(all, ['sales.create', 'money'])).toBe(true);
    expect(mayTry(all, ['sales.create', 'hr.view'])).toBe(false);
    for (const word of ['toString', 'constructor', '', 'salesXcreate']) expect(mayTry(all, word)).toBe(false);
    expect(can(role({ sales: ['create'] }), 'sales', 'create')).toBe(false);
  });
});

describe('what the system writes into an entry by itself', () => {
  const role = (id: string) => demo.roles.find(r => r.id === id)!,
    at = `${TODAY}T10:00`;
  it('is the cost of a truck, for someone who counts it without seeing what it cost', () => {
    const db = buyer(),
      s = open(db);
    leave(db, s);
    cost(db, s, 'freight', 1000);
    const lines = countForm(s),
      form: CountLine[] = splitCount(lines, lines[0]);
    // 300 were loaded: 280 are fine, 15 of them have another date, and 5 did not arrive
    Object.assign(form[0], { good: 280, loaded: 9999, was: 'P-3' });
    Object.assign(form[1], { good: 15, expiryDate: '2027-11-01' });
    const say = (p: object) => complete(db, role('warehouse'), 'receiveShipment', { id: s.id, date: TODAY, ...p }, at),
      p = say({ form, claim: { billId: db.bills[0].id, amount: 5 }, note: ' مبللة ', count: { lines: [], loss: 0 } });
    expect(p.form).toBeUndefined();
    expect(p.count.claim).toBeUndefined();
    expect(p.count.note).toBe('مبللة');
    expect(p.count.lines.map((l: any) => [l.productId, l.cartons, l.lost])).toEqual([
      ['P-1', 280, 5],
      ['P-1', 15, 0],
      ['P-3', 100, 0],
    ]);
    for (const l of p.count.lines) expect(l.unitCost).toBeGreaterThan(15);
    expect(() => say({ count: { lines: [], loss: 0 } })).toThrow('عُدّ الكراتين أولاً');
    expect(() => say({ form: form.slice(0, 2) })).toThrow('عُدّ كل ما حُمّل على الشاحنة');
    run(db, 'receiveShipment', p);
    expect(db.batches.filter(b => b.shipmentId === s.id).map(b => b.qty)).toEqual([280, 15, 100]);
    expectHealthy(db);
  });
  it('is the cost and the price of an item, for someone who may not change them', () => {
    const db = company(),
      old = db.products[0],
      save = (id: string, x: object) =>
        complete(db, role(id), 'productSave', { product: { ...old, minStock: 7, ...x } }, at).product;
    const kept = { cost: old.cost, priceWholesale: old.priceWholesale, minStock: 7 };
    expect(save('warehouse', { cost: null, priceWholesale: 1 })).toMatchObject(kept);
    expect(save('purchasing', { cost: 61, priceWholesale: 1 })).toMatchObject({ ...kept, cost: 61 });
    expect(save('sales_manager', { cost: null, priceWholesale: 95 })).toMatchObject({ ...kept, priceWholesale: 95 });
    expect(save('admin', { cost: 61, priceWholesale: 95 })).toMatchObject({ cost: 61, priceWholesale: 95 });
  });
  it('is the cost of the first goods, which are no more than the owner wrote', () => {
    const db = company(),
      p = (qty: number, more = 0) => ({
        lines: [
          { productId: 'P-2', qty, unitCost: NaN, expiryDate: '2027-10-01' },
          { productId: 'P-2', qty: more, unitCost: NaN, expiryDate: '2027-11-01' },
        ].filter(l => l.qty),
      }),
      store = role('warehouse');
    expect(complete(db, store, 'stockOpening', p(20, 5), at).lines.map((l: any) => l.unitCost)).toEqual([30, 30]);
    const may = (r: Role, x: unknown) => mayDo(r, 'stockOpening', x, db);
    expect([may(store, p(25)), may(store, p(20, 5)), may(store, p(10))]).toEqual([true, true, true]);
    expect([may(store, p(20, 6)), may(store, { lines: [{ ...p(1).lines[0], qty: null }, ...p(26).lines] })]).toEqual([
      false,
      false,
    ]);
    expect(may(role('admin'), p(26))).toBe(true);
    expect(may(store, { lines: [{ productId: 'P-1', qty: 1, unitCost: 1, expiryDate: '2027-10-01' }] })).toBe(false);
    run(db, 'stockOpening', complete(db, store, 'stockOpening', p(20, 4), at));
    expect(db.pendingStock).toEqual([]);
    expect(db.batches.filter(b => b.productId === 'P-2').map(b => b.qty)).toEqual([20, 4]);
    expectHealthy(db);
  });
});
