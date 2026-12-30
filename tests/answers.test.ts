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
import { bal, company, expectHealthy, run, sell } from './helpers';

const demo = buildDB();
/** The made-up company after a few sales, so its reports have something to show. */
const working = (() => {
  const db = company();
  sell(db, 10);
  sell(db, 4, { customerId: 'C-0003', repId: 'R-02', payment: 'cash' });
  return { ...db };
})();
const BOOKS: [string, DB][] = [
  ['the demo', demo],
  ['a company on its first day', companyDB()],
  ['a company at work', working],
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
    ['كيف المبيعات هذا الأسبوع؟', '/reports'],
  ])('%s', (q, to) => {
    for (const db of [demo, working]) expect(ask(db, q).links?.map(l => l.to)).toContain(to);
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
