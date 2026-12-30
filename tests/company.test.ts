import { beforeEach, describe, expect, it, vi } from 'vitest';
// The company's screens ask what day it is, so these tests run on a fixed one: Thursday 14 January 2027.
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 14, 10) }));
import type { DB, Lead, Vehicle } from '../src/data/types';
import { ACC, invoiceOutstanding, partyBalances, stockOf } from '../src/data/engine';
import { applyOp } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import { openingCash } from '../src/lib/accounts';
import { bestOffer, freeIn } from '../src/lib/offers';
import { blankEmployee, gosiRates } from '../src/lib/payroll';
import { commissionLines } from '../src/lib/plan';
import { madeOn } from '../src/lib/selectors';
import { setupSteps } from '../src/lib/setup';
import { leftoverAtExpiry, paceKnown } from '../src/pages/inventory/shared';
import { bal, company, customer, expectHealthy, product, rep, run, sell, sum } from './helpers';

const DAY = '2027-01-14';
let db: DB;
beforeEach(() => {
  db = company();
});

describe('the first day', () => {
  it('books the stock and the old debts against the capital', () => {
    expect(bal(db, ACC.inventory)).toBe(5000);
    expect(bal(db, ACC.ar)).toBe(1150);
    expect(bal(db, ACC.capital)).toBe(-6150);
    expect(db.started).toBe('2027-01-02');
    expectHealthy(db);
  });
  it('holds back goods without an expiry date until someone writes it', () => {
    expect(stockOf(db, 'P-2')).toBe(0);
    expect(setupSteps(db).find(s => s.key === 'stock')!.done).toBe(false);
    expect(() => run(db, 'stockOpening', { lines: [{ productId: 'P-2', qty: 25, unitCost: 30, expiryDate: '' }] })).toThrow(
      /صلاحية/,
    );
    run(db, 'stockOpening', { lines: [{ productId: 'P-2', qty: 25, unitCost: 30, expiryDate: '2027-10-01' }] });
    expect(stockOf(db, 'P-2')).toBe(25);
    expect(db.pendingStock).toEqual([]);
    expectHealthy(db);
  });
  it('takes the cash and bank balances, and a second entry corrects the first', () => {
    const bank = { code: '1115', name: 'بنك التجربة', parent: '110' },
      parent = db.accounts.find(a => a.code === ACC.cash)!.parent!,
      open = (cash: number, inBank: number) =>
        run(db, 'openBalances', {
          accounts: [{ ...bank, parent }],
          lines: [
            { account: ACC.cash, amount: cash },
            { account: '1115', amount: inBank },
          ],
        });
    open(1000, 25000);
    open(1500, 24000);
    expect(bal(db, ACC.cash)).toBe(1500);
    expect(bal(db, '1115')).toBe(24000);
    expect([...openingCash(db).values()].sort((a, b) => a - b)).toEqual([1500, 24000]);
    expectHealthy(db);
  });
  it('does not open the books of the demo', () => {
    db.mode = 'demo';
    expect(() => run(db, 'companyStart', {})).toThrow();
  });
});

describe('bringing the same files in again', () => {
  it('completes records, keeps decisions, and never wipes with an empty cell', () => {
    run(db, 'customerStatus', { id: 'C-0002', status: 'hold' });
    run(db, 'minStock', { items: [{ id: 'P-1', min: 33 }] });
    run(db, 'companyImport', {
      products: [product('P-1', { priceWholesale: 95, minStock: 10, barcode: '' }), product('P-3')],
      customers: [customer('C-0002', { status: 'active', phone: '0500000000', vatNo: undefined })],
    });
    const p = db.products.find(x => x.id === 'P-1')!,
      c = db.customers.find(x => x.id === 'C-0002')!;
    expect([p.priceWholesale, p.minStock]).toEqual([95, 33]);
    expect([c.status, c.phone, c.vatNo]).toEqual(['hold', '0500000000', '300000000000003']);
    expect(db.products.map(x => x.id).sort()).toEqual(['P-1', 'P-2', 'P-3']);
    expect(db.customers.filter(x => x.id === 'C-0002')).toHaveLength(1);
  });
});

describe('sales before the ZATCA connection', () => {
  it('never claims that an invoice was sent', () => {
    const inv = sell(db, 2);
    expect(inv.zatca.status).toBe('off');
    const { ref } = run(db, 'creditNote', {
      date: DAY,
      invoiceId: inv.id,
      lines: [{ batchId: inv.lines[0].batchId, qty: 1 }],
      reason: 'اختبار',
      restock: true,
    });
    expect(db.creditNotes.find(c => c.id === ref)!.zatca.status).toBe('off');
    expect(db.audit.map(a => a.detail).join(' ')).not.toMatch(/زاتكا/);
    expectHealthy(db);
  });
  it('sells ten and one free as one discounted sale of eleven', () => {
    run(db, 'promoAdd', {
      id: 'PR-001',
      name: 'عشرة وواحدة',
      productIds: ['P-1'],
      discPct: 0,
      bonus: { buy: 10, free: 1 },
      from: '2027-01-01',
      to: '2027-01-31',
      target: '',
      status: 'active',
      replies: [],
    });
    const o = bestOffer(db, 'P-1', 10),
      inv = sell(db, o.qty, { items: [{ productId: 'P-1', qty: o.qty, price: 90, discPct: o.discPct, promoId: o.promoId }] });
    expect([o.qty, o.free]).toEqual([11, 1]);
    expect([inv.net, inv.vat, inv.total]).toEqual([900, 135, 1035]);
    expect(freeIn(db, inv.lines, inv.lines[0])).toBe(1);
    expect(stockOf(db, 'P-1')).toBe(89);
    expect(bestOffer(db, 'P-1', 9)).toMatchObject({ qty: 9, free: 0, discPct: 0 });
    expectHealthy(db);
  });
  it('gives a customer who refuses short dates only what lasts long enough', () => {
    // 66% of 12 months from 14 January is after 30 June, so the older batch does not fit
    const inv = sell(db, 5, { customerId: 'C-0003' });
    expect(db.batches.find(b => b.id === inv.lines[0].batchId)!.expiryDate).toBe('2027-12-31');
    expect(() => sell(db, 80, { customerId: 'C-0003' })).toThrow(/غير كافية/);
    expect(db.batches.find(b => b.id === sell(db, 5).lines[0].batchId)!.expiryDate).toBe('2027-06-30');
  });
  it('collects an old invoice from before the system like any other', () => {
    const { ref } = run(db, 'voucher', {
      kind: 'receipt',
      date: DAY,
      partyType: 'customer',
      partyId: 'C-0002',
      partyName: 'عميل',
      method: 'cash',
      cashAccount: ACC.cash,
      amount: 1000,
      memo: '',
      allocations: [{ docId: 'OLD-7', amount: 1000 }],
    });
    expect(invoiceOutstanding(db).get('OLD-7')).toBe(150);
    run(db, 'cancelVoucher', { id: ref, reason: 'اختبار' });
    expect(invoiceOutstanding(db).get('OLD-7')).toBe(1150);
    expectHealthy(db);
  });
});

describe('the warehouse', () => {
  it('receives goods from a supplier with their dates, as stock and as a bill', () => {
    const line = { productId: 'P-2', qty: 10, unitCost: 32.5, expiryDate: '2027-11-30' },
      p = { supplierId: 'S-0001', ref: 'F-1', date: DAY, dueDate: '2027-02-13', vat: 0, lines: [line] };
    expect(() => run(db, 'stockIn', { ...p, lines: [{ ...line, expiryDate: '' }] })).toThrow(/صلاحية/);
    expect(() => run(db, 'stockIn', { ...p, lines: [{ ...line, expiryDate: '2027-01-01' }] })).toThrow(/منتهية/);
    expect(db.bills).toHaveLength(0);
    run(db, 'stockIn', p);
    expect(stockOf(db, 'P-2')).toBe(10);
    expect(-bal(db, ACC.ap)).toBe(325);
    expect(db.products.find(x => x.id === 'P-2')!.supplierId).toBe('S-0001');
    expectHealthy(db);
  });
  it('corrects the dates of a batch and remembers what was there', () => {
    const b = db.batches[0],
      fix = (x: object) => run(db, 'batchDates', { id: b.id, expiryDate: '2027-07-31', reason: 'خطأ كتابة', ...x });
    expect(madeOn(b)).toBe('غير مسجل'); // an estimate is never shown as a fact
    expect(() => fix({ reason: ' ' })).toThrow();
    expect(() => fix({ productionDate: '2027-08-01' })).toThrow(/يسبق/);
    expect(() => fix({ productionDate: '2027-02-01' })).toThrow(/لم يأت/);
    fix({ productionDate: '2026-07-31' });
    expect([b.expiryDate, b.productionDate, madeOn(b)]).toEqual(['2027-07-31', '2026-07-31', '31 يوليو 2026']);
    expect(db.audit[0].detail).toContain('2027-06-30');
  });
  it('does not guess what will be left at expiry before two weeks of sales', () => {
    const left = () => sum([...leftoverAtExpiry({ ...db }).values()]);
    expect([paceKnown(db), left()]).toEqual([false, 0]);
    sell(db, 1);
    expect([paceKnown(db), left()]).toEqual([false, 0]); // one sale is no pace, so nothing is called at risk yet
    db.invoices.find(i => !i.opening)!.date = '2026-12-31';
    expect(paceKnown(db)).toBe(true);
    expect(left()).toBeGreaterThan(0);
  });
  it('moves a batch without changing its value', () => {
    const b = db.batches[0];
    run(db, 'batchMove', { id: b.id, location: 'B-02-1' });
    expect(b.location).toBe('B-02-1');
    expect(db.moves.at(-1)).toMatchObject({ kind: 'transfer', qty: 40, to: 'B-02-1' });
    expectHealthy(db);
  });
  it('counts the stock, and posts either the whole count or nothing', () => {
    const { ref: id } = run(db, 'stockStart', { zone: '' }),
      [a, b] = db.batches;
    expect(() => run(db, 'stockStart', { zone: '' })).toThrow(/مفتوح/);
    run(db, 'stockCount', { id, batchId: a.id, counted: 39 });
    run(db, 'stockCount', { id, batchId: b.id, counted: 0 });
    sell(db, 5, { customerId: 'C-0003' }); // five cartons of the second batch leave while the count is open
    expect(() => run(db, 'stockPost', { id })).toThrow(/أعد عدّها/);
    expect([a.qty, b.qty]).toEqual([40, 55]);
    run(db, 'stockCount', { id, batchId: b.id, counted: 59 });
    run(db, 'stockPost', { id });
    expect([a.qty, b.qty]).toEqual([39, 54]);
    expect(bal(db, ACC.damage)).toBe(100);
    expect(() => run(db, 'stockCancel', { id })).toThrow(/مرحّل/);
    expectHealthy(db);
  });
});

describe('payroll', () => {
  const hire = (x = {}) =>
    run(db, 'employeeSave', {
      employee: { ...blankEmployee('2026-06-01'), name: 'موظف تجريبي', basic: 4000, housing: 1000, transport: 500, ...x },
    }).ref!;
  it('uses the insurance shares of each kind of employee', () => {
    expect(gosiRates({ saudi: false }, '2027-01')).toEqual({ emp: 0, co: 0.02 });
    const pct = (saudi: boolean, gosiNew: boolean, month: string) => {
      const r = gosiRates({ saudi, gosiNew }, month);
      return [r.emp, r.co].map(x => +(x * 100).toFixed(2));
    };
    expect(pct(true, false, '2027-01')).toEqual([9.75, 11.75]);
    expect(pct(true, true, '2026-06')).toEqual([10.25, 12.25]);
    expect(pct(true, true, '2027-01')).toEqual([10.75, 12.75]);
    expect(pct(true, true, '2029-01')).toEqual([11.75, 13.75]);
  });
  it('pays the first and the last month by the days of service', () => {
    const full = hire(),
      joined = hire({ hireDate: '2027-01-22' }),
      left = hire({ status: 'terminated', endDate: '2027-01-15' });
    hire({ hireDate: '2027-02-01' }); // starts next month
    hire({ status: 'terminated' }); // left before the system started
    run(db, 'payrollNew', { month: '2027-01' });
    const line = new Map(db.payroll[0].lines.map(l => [l.employeeId, l]));
    expect([...line.keys()].sort()).toEqual([full, joined, left].sort());
    expect(line.get(full)!).toMatchObject({ net: 5500, gosiEmp: 0, gosiCo: 100, days: undefined });
    expect(line.get(joined)!).toMatchObject({ days: 10, basic: 1290.32 });
    expect(line.get(left)!.days).toBe(15);
  });
  it('follows the contract until it is approved, then books and pays it once', () => {
    const id = hire({ saudi: true });
    run(db, 'payrollNew', { month: '2027-01' });
    run(db, 'payrollEdit', { month: '2027-01', employeeId: id, overtime: 200, deductions: 50 });
    run(db, 'employeeSave', { employee: { ...db.employees[0], basic: 5000 } });
    const l = db.payroll[0].lines[0];
    expect(l).toMatchObject({ basic: 5000, overtime: 200, deductions: 50, gosiEmp: 585, net: 6065 });
    run(db, 'payroll', { month: '2027-01' });
    expect(() => run(db, 'payrollEdit', { month: '2027-01', employeeId: id, overtime: 0, deductions: 0 })).toThrow();
    run(db, 'payrollPay', { month: '2027-01', bank: ACC.cash });
    expect(() => run(db, 'payrollPay', { month: '2027-01' })).toThrow();
    expect(bal(db, ACC.salaries)).toBe(0);
    expect(bal(db, ACC.cash)).toBe(-6065);
    expectHealthy(db);
  });
});

describe('commissions', () => {
  const february = (t: string, p: unknown) => run(db, t, p, '2027-02-01'),
    january = () => ({ month: '2027-01', base: db.plan.commissionBase, lines: commissionLines({ ...db }, '2027-01') });
  it('waits for the end of the month, then books what each rep earned', () => {
    sell(db, 10); // 900 net for the first rep
    sell(db, 10, { customerId: 'C-0003', repId: 'R-02' });
    expect(() => run(db, 'commissionApprove', january())).toThrow(/نهاية الشهر/);
    february('commissionApprove', january());
    expect(db.commissions[0].lines.map(l => [l.repId, l.commission])).toEqual([
      ['R-01', 18],
      ['R-02', 27],
    ]);
    expect(-partyBalances(db, ACC.accrued).get('R-02')!).toBe(27);
    expect(() => february('commissionApprove', january())).toThrow(/معتمدة من قبل/);
    february('commissionPay', { month: '2027-01', bank: ACC.cash });
    expect(bal(db, ACC.accrued)).toBe(0);
    expect(() => february('commissionPay', { month: '2027-01' })).toThrow();
    expectHealthy(db);
  });
  it('can go by collected money without its VAT', () => {
    run(db, 'planRules', { patch: { commissionBase: 'collected' } });
    sell(db, 10); // on credit, so nothing is collected yet
    sell(db, 10, { payment: 'cash' });
    february('commissionApprove', january());
    expect(db.commissions[0]).toMatchObject({ base: 'collected', total: 18 });
  });
});

describe('leads, people and papers', () => {
  it('turns a lead into a customer once', () => {
    const { ref: id } = run(db, 'leadSave', {
      lead: { id: '', name: 'سوبرماركت تجريبي', date: DAY, repId: 'R-01', stage: 'account', heat: 'hot' } as Partial<Lead>,
    });
    run(db, 'leadConvert', { id, customer: customer('C-0009', { name: 'سوبرماركت تجريبي' }) });
    expect(db.leads[0]).toMatchObject({ stage: 'won', customerId: 'C-0009', closedAt: DAY });
    expect(() => run(db, 'leadConvert', { id, customer: customer('C-0010') })).toThrow();
    expect(db.customers.some(c => c.id === 'C-0010')).toBe(false);
  });
  it('lists the papers of employees and vehicles that expire', () => {
    const papers = () => db.compliance.map(d => d.title.split(' ')[0]).sort(),
      { ref: id } = run(db, 'employeeSave', {
        employee: { ...blankEmployee(DAY), name: 'موظف', idExpiry: '2027-05-01', healthCertExpiry: '2027-04-01' },
      }),
      van = { id: '', model: 'فان', plate: 'أ ب ج 1', plateEn: 'ABJ 1', type: 'فان توزيع', istimaraExpiry: '2028-01-01' };
    run(db, 'vehicleSave', { vehicle: { ...van, assignedTo: 'R-01', insuranceExpiry: '2027-08-01' } as Partial<Vehicle> });
    expect(papers()).toEqual(['إقامة', 'استمارة', 'تأمين', 'شهادة']);
    expect(db.reps[0].vehicleId).toBe(db.vehicles[0].id);
    run(db, 'employeeSave', { employee: { ...db.employees[0], idExpiry: '2028-05-01' } });
    expect(db.compliance.filter(d => d.entity === id).map(d => d.expiryDate)).toContain('2028-05-01');
    run(db, 'employeeSave', { employee: { ...db.employees[0], status: 'terminated', endDate: DAY } });
    expect(papers()).toEqual(['استمارة', 'تأمين']);
  });
  it('adds accounts under a group and refuses a second one with the same name', () => {
    const parent = db.accounts.find(a => a.code === ACC.rent)!.parent!,
      add = (code: string, name: string, under: string | undefined = parent) =>
        run(db, 'accountSave', { account: { code, name, parent: under } });
    add('5990', 'مصروف تجريبي');
    run(db, 'journal', {
      date: DAY,
      memo: 'اختبار',
      lines: [
        { account: '5990', debit: 10, credit: 0 },
        { account: ACC.cash, debit: 0, credit: 10 },
      ],
    });
    expect(bal(db, '5990')).toBe(10);
    expect(() => add('5991', 'مصروف تجريبي')).toThrow(/باسم/);
    expect(() => add('59', 'قصير')).toThrow(/أرقام/);
    expect(() => add('5992', 'بلا مجموعة', '')).toThrow(/المجموعة/);
  });
});

describe('the log of operations', () => {
  it('keeps what was entered, whatever happens to the records later', () => {
    const op = { t: 'customerAdd', at: `${DAY}T10:00`, p: customer('C-0020') };
    applyOp(db, op);
    run(db, 'customerSave', { id: 'C-0020', patch: { name: 'اسم جديد' } });
    expect(op.p.name).toBe('عميل C-0020');
  });
  it('gives the same books when it is replayed from storage', () => {
    const ops = [
      {
        t: 'companyStart',
        at: '2027-01-02T09:00',
        p: {
          products: [product('P-1')],
          reps: [rep('R-01')],
          customers: [customer('C-0002')],
          opening: [{ productId: 'P-1', qty: 9, unitCost: 50, expiryDate: '2027-09-01' }],
        },
      },
      {
        t: 'invoice',
        at: `${DAY}T10:00`,
        p: {
          date: DAY,
          time: '10:00',
          customerId: 'C-0002',
          repId: 'R-01',
          channel: 'warehouse',
          payment: 'credit',
          items: [{ productId: 'P-1', qty: 4, price: 90 }],
        },
      },
    ];
    const play = (log: typeof ops) => {
      const x = companyDB();
      for (const op of log) applyOp(x, op);
      return JSON.stringify({ j: x.journal, i: x.invoices, b: x.batches, a: x.audit });
    };
    expect(play(JSON.parse(JSON.stringify(ops)))).toBe(play(ops));
  });
});
