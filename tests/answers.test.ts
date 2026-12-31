import { describe, expect, it, vi } from 'vitest';
// The same day for the demo and for the made-up company
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 14, 10) }));
import type { DB } from '../src/data/types';
import { buildDB } from '../src/data/seed/build';
import { companyDB } from '../src/data/seed/empty';
import { ACC } from '../src/data/engine';
import { TODAY, addDays } from '../src/lib/dates';
import { ask, quickQuestions } from '../src/lib/assistant';
import { aiBrief } from '../src/lib/aiBrief';
import { alerts } from '../src/lib/alerts';
import { REPORTS } from '../src/lib/reports';
import { quarter, vatReturn } from '../src/lib/vat';
import { bal, company, expectHealthy, run, sell, working } from './helpers';

const demo = buildDB();
const atWork = working();
const BOOKS: [string, DB][] = [
  ['the demo', demo],
  ['a company on its first day', companyDB()],
  ['a company at work', atWork],
];
const HOLES = /undefined|NaN|Infinity|\[object|null/;

describe.each(BOOKS)('%s', (_, db) => {
  it.each(REPORTS.map(r => [r.id, r] as const))('report %s', (_, r) => {
    const out = r.run(db, addDays(TODAY, -90), addDays(TODAY, 400));
    expect(JSON.stringify([out, r.title, r.sub, r.empty])).not.toMatch(HOLES);
    for (const row of out.rows) {
      expect(row).toHaveLength(out.cols.length);
      row.forEach((x, i) => {
        if (['money', 'num', 'pct'].includes(out.cols[i].k) && typeof x === 'number') expect(Number.isFinite(x)).toBe(true);
      });
    }
  });
  it('answers every question it offers', () => {
    for (const q of quickQuestions(db)) {
      const a = ask(db, q);
      expect(a.unknown, q).toBeFalsy();
      expect(JSON.stringify(a), q).not.toMatch(HOLES);
    }
  });
  it('has alerts and a brief for Claude without holes', () => {
    expect(JSON.stringify(alerts(db))).not.toMatch(HOLES);
    expect(aiBrief(db)).not.toMatch(HOLES);
  });
});

describe('how to', () => {
  it.each([
    ['كيف أضيف صنف؟', '/inventory/products'],
    ['كيف أسجل بضاعة وصلت؟', '/inventory/receive'],
    ['كيف أكتب تاريخ الصلاحية؟', '/inventory/receive'],
    ['كيف أصحح تاريخ صلاحية؟', '/inventory/batches'],
    ['كيف نلغي سند قبض؟', '/finance/vouchers'],
    ['كيف ألغي فاتورة؟', '/sales/returns'],
    ['كيف أسجل شيك مرتجع؟', '/finance/banks?tab=cheques'],
    ['كيف آخذ نسخة احتياطية؟', '/settings?tab=data'],
    ['كيف أضيف شحنة؟', '/shipments/new'],
    ['كيف أكتب مكان الشاحنة؟', '/shipments/new'],
    ['كيف أعدل شحنة؟', '/shipments/list'],
    ['كيف ألغي فاتورة مورد؟', '/finance/payables'],
    ['كيف أسجل دفعة مقدمة للمصنع؟', '/purchasing/orders'],
    ['كيف أسجل الرسوم الجمركية؟', '/purchasing/customs'],
    ['كيف أطلب بضاعة من المصنع؟', '/purchasing/orders?new=1'],
    ['كيف أسجل طلب عميل؟', '/sales/orders?new=order'],
    ['كيف أجهز طلب؟', '/inventory/picking'],
    ['كيف ألغي طلب عميل؟', '/sales/orders?tab=list'],
    ['كيف أعمل عرض سعر؟', '/sales/orders?new=quote'],
    ['كيف أعدل عرض السعر؟', '/sales/orders?tab=quotes'],
    ['كيف المبيعات هذا الأسبوع؟', '/reports'],
  ])('%s', (q, to) => {
    for (const db of [demo, atWork]) expect(ask(db, q).links?.map(l => l.to)).toContain(to);
  });
});

describe('quotes and orders', () => {
  const said = (q: string) => {
    const a = ask(atWork, q);
    return [a.text, a.table?.rows.map(r => r[0]), a.links?.[0].to];
  };
  it.each([
    [
      'شو الطلبات المطلوب تجهيزها؟',
      'طلبان ينتظران التجهيز، 90 كرتونة بالمجموع، منها طلب لليوم أو قبله. وطلب واحد جاهز ينتظر التسليم. الأقرب موعداً أولاً:',
      ['SO-2027-0003', 'SO-2027-0004'],
      '/inventory/picking',
    ],
    [
      'شو وضع الطلبات؟',
      '3 طلبات مفتوحة، بقيمة 10,350 ر.س شاملة الضريبة:',
      ['SO-2027-0002', 'SO-2027-0003', 'SO-2027-0004'],
      '/sales/orders',
    ],
    ['شو الطلبات الناقصة؟', 'طلب واحد تنقصه بضاعة، بقيمة 6,210 ر.س شاملة الضريبة:', ['SO-2027-0004'], '/sales/orders'],
    ['الطلبات المتأخرة', 'لا يوجد طلب متأخر عن موعده الآن.', undefined, '/sales/orders'],
    [
      'شو وضع عروض الأسعار؟',
      'عرض سعر واحد ينتظر رد العميل، بقيمة 2,070 ر.س شاملة الضريبة. وعرض واحد ينتظر الموافقة على السعر.',
      ['QT-2027-0003', 'QT-2027-0002'],
      '/sales/orders?tab=quotes',
    ],
    [
      'سجل طلب لعميل C-0003',
      'فتحت طلباً جديداً لـ عميل C-0003. وله طلب لم يُسلّم بعد.',
      undefined,
      '/sales/orders?new=order&customer=C-0003',
    ],
    [
      'اعمل عرض سعر لعميل C-0003',
      'فتحت عرض سعر لـ عميل C-0003. أضف الأصناف والكميات، وتظهر أسعارها وحدها.',
      undefined,
      '/sales/orders?new=quote&customer=C-0003',
    ],
  ])('%s', (q, ...answer) => {
    expect(said(q)).toEqual(answer);
  });
  it.each([
    [
      'وين صار الطلب 4؟',
      'الطلب SO-2027-0004 لـ عميل C-0002، بانتظار التجهيز. موعد تسليمه 20 يناير 2027 (بعد 6 أيام). ينقص 26 كرتونة.',
    ],
    ['طلب رقم 2', 'الطلب SO-2027-0002 لـ عميل C-0002، جاهز للتسليم. موعد تسليمه 14 يناير 2027 (اليوم). كراتينه محجوزة.'],
    ['SO-2027-0001', 'الطلب SO-2027-0001 لـ عميل C-0002، سُلّم 14 يناير 2027 بالفاتورة INV-2027-00003.'],
    ['الطلب رقم 5', 'الطلب SO-2027-0005 لـ عميل C-0002، أُلغي: اكتفى العميل.'],
    ['عرض السعر 1', 'عرض السعر QT-2027-0001 لـ عميل C-0002، صار طلباً. رقم الطلب SO-2027-0001.'],
    ['عرض سعر رقم 4', 'عرض السعر QT-2027-0004 لـ عميل C-0002، لم يتم. السبب: السعر أعلى.'],
    ['عرض السعر رقم 5', 'عرض السعر QT-2027-0005 لـ عميل C-0002، انتهت مدته.'],
  ])('finds a paper by its number: %s', (q, text) => {
    expect(said(q)[0]).toBe(text);
  });
  it('do not take cartons for the number of an order', () => {
    for (const q of ['بدي الطلب 2 كرتونة', 'وصل الطلب 3 أيام', 'طلب 4']) expect(said(q)[0]).not.toMatch(/SO-2027/);
  });
  it('are part of what is said about a customer and an item', () => {
    expect(said('شو وضع عميل C-0002؟')[0]).toMatch(/وله طلبان مفتوحان\.$/);
    expect(said('شو وضع عميل C-0003؟')[0]).toMatch(/وله الطلب SO-2027-0003 \(قيد التجهيز\)، تسليمه 14 يناير 2027\.$/);
    // 74 cartons lie in the warehouse, and 10 of them belong to an order
    expect(said('شو وضع حلوى تجريبية P-1؟')[0]).toMatch(
      /المتاح 64 كرتونة .* وهناك 10 كراتين محجوزة لطلبات مجهّزة\. والمطلوب للعملاء 90 كرتونة لم تُجهّز بعد\.$/,
    );
  });
  it('show in the alerts what has to be done, and where', () => {
    const list = (db: DB) =>
      alerts(db)
        .filter(a => /^(orders|quotes)-/.test(a.key))
        .map(a => [a.key, a.tone, a.to]);
    expect(list(atWork)).toEqual([
      ['orders-pick', 'warn', '/inventory/picking'],
      ['orders-short', 'warn', '/sales/orders/SO-2027-0004'],
      ['quotes-ask', 'warn', '/sales/quotes/QT-2027-0003'],
      ['orders-go', 'info', '/sales/orders/SO-2027-0002'],
    ]);
    const stop = working();
    run(stop, 'batchStatus', { id: stop.orders.find(o => o.status === 'ready')!.picks![0].batchId, status: 'hold' });
    expect(list({ ...stop })[0]).toEqual(['orders-stopped', 'bad', '/sales/orders/SO-2027-0002']);
  });
  it('add up in their reports', () => {
    const report = (id: string) => {
      const { rows, kpis } = REPORTS.find(r => r.id === id)!.run(atWork, '2027-01-01', '2027-01-31');
      return [rows, kpis!.map(k => k.v)];
    };
    expect(report('order')).toEqual([
      [
        ['SO-2027-0002', 'عميل C-0002', 'مندوب R-01', '2027-01-14', 'جاهز للتسليم', 10, 10, 0, 0, 900],
        ['SO-2027-0003', 'عميل C-0003', 'مندوب R-02', '2027-01-14', 'قيد التجهيز', 30, 30, 0, 0, 2700],
        ['SO-2027-0004', 'عميل C-0002', 'مندوب R-01', '2027-01-20', 'بانتظار التجهيز', 60, 34, 0, 26, 5400],
      ],
      ['3', '9.0 ألف', '1', '26'],
    ]);
    expect(report('ontime')).toEqual([
      [['SO-2027-0001', 'عميل C-0002', 'مندوب R-01', TODAY, TODAY, TODAY, 0, 12, 1056]],
      ['1', '100%', '0', '0.0'],
    ]);
    // One of three quotes whose answer is known was taken. The draft was never sent, so it is not counted
    expect(report('quote')).toEqual([
      [
        ['مندوب R-01', 3, 1, 2, 0, 1 / 3, 1056],
        ['مندوب R-02', 1, 0, 0, 1, '', 0],
      ],
      ['4', '1', '33%', '1.1 ألف'],
    ]);
    expect(report('lost')).toEqual([
      [
        ['السعر أعلى', 1, 0.5, 720, 'عميل C-0002'],
        ['لم يرد على العرض', 1, 0.5, 450, 'عميل C-0002'],
      ],
      ['2', '1.2 ألف', '1'],
    ]);
  });
  it('count a delivery as late from the day after the one it was promised for', () => {
    const db = company(),
      give = (left: string, promised: string) => {
        const id = run(
          db,
          'orderSave',
          {
            order: {
              id: '',
              customerId: 'C-0002',
              repId: 'R-01',
              lines: [{ productId: 'P-1', qty: 1, price: 90 }],
              deliveryDate: promised,
            },
          },
          '2027-01-04',
        ).ref!;
        run(db, 'orderPick', { id, picks: [{ productId: 'P-1', batchId: db.batches[0].id, qty: 1 }] }, left);
        run(db, 'orderPost', { id, payment: 'cash', channel: 'warehouse' }, left);
      };
    give('2027-01-10', '2027-01-10');
    give('2027-01-12', '2027-01-10');
    give('2027-02-01', '2027-01-31');
    const { rows, kpis } = REPORTS.find(r => r.id === 'ontime')!.run({ ...db }, '2027-01-01', '2027-01-31');
    expect(rows.map(r => [r[0], r[6]])).toEqual([
      ['SO-2027-0002', 2],
      ['SO-2027-0001', 0],
    ]);
    // 6 and 8 days from the order to the delivery
    expect(kpis!.map(k => k.v)).toEqual(['2', '50%', '1', '7.0']);
  });
});

describe('figures', () => {
  it('agree between the VAT return and the ledger', () => {
    const db = company(),
      inv = sell(db, 10);
    run(db, 'creditNote', {
      date: TODAY,
      invoiceId: inv.id,
      lines: [{ batchId: inv.lines[0].batchId, qty: 2 }],
      reason: 'تالف',
      restock: false,
    });
    const v = vatReturn({ ...db }, quarter(TODAY));
    // 15% of 900 less 15% of 180; the old invoice from before the system is not part of it
    expect([v.b2b, v.ret, v.out, v.glOut, v.due]).toEqual([[900, 135], [180, 27], 108, 108, 108]);
    expect(-bal(db, ACC.vatOut)).toBe(108);
    const w = vatReturn(demo, quarter(TODAY));
    expect(w.out).toBeCloseTo(w.glOut, 0);
  });
  it('tell a new company what is missing instead of guessing', () => {
    expect(JSON.stringify(ask(companyDB(), 'شو باقي لنبدأ الشغل؟'))).toMatch(/الأصناف والأسعار/);
    expect(JSON.stringify(ask(company(), 'شو الأصناف بدون تاريخ صلاحية؟'))).toMatch(/حلوى تجريبية P-2/);
  });
});

describe('cheques', () => {
  const db = company(),
    now = () => ({ ...db }),
    pay = (method: 'cash' | 'cheque', due?: string) =>
      run(db, 'voucher', {
        kind: 'receipt',
        date: TODAY,
        partyType: 'customer',
        partyId: 'C-0002',
        partyName: 'عميل تجريبي',
        method,
        cashAccount: ACC.cash,
        amount: 400,
        memo: '',
        chequeNo: method === 'cheque' ? '77' : undefined,
        chequeDue: due,
        allocations: [{ docId: 'OLD-7', amount: 400 }],
      }).ref!;
  const keys = () => alerts(now()).map(a => a.key);
  it('are asked for on their day, and a returned one stays in sight until the customer pays', () => {
    const later = pay('cheque', addDays(TODAY, 20)),
      due = pay('cheque', TODAY);
    expect(alerts(now()).find(a => a.key === 'cheques')!.text).toBe('شيك واحد حان موعده بقيمة 400 ر.س');
    const a = ask(now(), 'كم شيك تحت التحصيل؟');
    expect(a.text).toBe('شيكان تحت التحصيل بقيمة 800 ر.س.');
    expect(a.table!.rows.map(r => r[1])).toEqual([expect.stringContaining('اليوم'), expect.stringContaining('بعد 20 يوماً')]);
    run(db, 'clearCheque', { id: due });
    expect(keys()).not.toContain('cheques');
    run(db, 'cancelVoucher', { id: due, reason: 'شيك مرتجع', bounced: true });
    expect(keys()).toContain(`bounced-${due}`);
    expect(ask(now(), 'وين صارت الشيكات؟').text).toMatch(/^شيك واحد تحت التحصيل .* والمرتجع من البنك شيك واحد/);
    run(db, 'cancelVoucher', { id: later, reason: 'سند مكرر' });
    expect(ask(now(), 'الشيكات').text).toMatch(/^لا توجد شيكات تحت التحصيل/);
    pay('cash');
    expect(keys().join()).not.toMatch(/bounced|cheques/);
    expectHealthy(db);
  });
});
