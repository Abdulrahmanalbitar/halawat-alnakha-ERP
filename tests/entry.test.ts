import { beforeEach, describe, expect, it } from 'vitest';
import type { DB } from '../src/data/types';
import { NotAllowed, OddEntry, prepare } from '../src/data/entry';
import { applyOp, fromLog, toLog } from '../src/data/ops';
import { SHAPES } from '../src/data/shapes';
import { OPS } from '../src/lib/access';
import { blankEmployee } from '../src/lib/payroll';
import { company, expectHealthy, product } from './helpers';

const DAY = '2027-01-14';
let db: DB;
/** One entry on its way into the books, as the server takes it: checked, completed, then recorded. */
function send(t: string, p: unknown, { role = 'admin', at = `${DAY}T10:00` } = {}) {
  const entry = toLog(
    prepare(
      db,
      db.roles.find(r => r.id === role),
      t,
      fromLog(toLog(p)),
      at,
    ),
  );
  const ref = applyOp(db, { t, at, p: entry }).ref!;
  db = { ...db }; // so that nothing worked out from the books before is used again
  return { entry: entry as any, ref };
}
const item = (qty: number, x: object = {}) => ({ productId: 'P-1', qty, price: 90, ...x }),
  sale = (qty: number, x: object = {}) => ({
    date: DAY,
    time: '10:00',
    customerId: 'C-0002',
    repId: 'R-01',
    channel: 'warehouse',
    payment: 'credit',
    items: [item(qty)],
    ...x,
  }),
  receipt = (amount: number, x: object = {}) => ({
    kind: 'receipt',
    date: DAY,
    partyType: 'customer',
    partyId: 'C-0002',
    partyName: '',
    method: 'cash',
    cashAccount: '1101',
    amount,
    memo: '',
    ...x,
  }),
  payment = (amount: number, x: object = {}) =>
    receipt(amount, { kind: 'payment', partyType: 'supplier', partyId: 'S-0001', method: 'transfer', cashAccount: '1111', ...x }),
  goods = (x: object = {}) => ({
    supplierId: 'S-0001',
    ref: 'F-1',
    date: DAY,
    dueDate: '2027-02-14',
    vat: 150,
    poId: undefined,
    lines: [{ productId: 'P-1', qty: 20, unitCost: 50, expiryDate: '2028-01-01' }],
    ...x,
  }),
  back = (qty: number, x: object = {}) => ({
    date: DAY,
    invoiceId: inv,
    reason: 'أخرى',
    lines: [{ batchId: batch, qty }],
    restock: true,
    ...x,
  }),
  journal = (debit: string, credit: string, amount = 100, date = DAY) => ({
    date,
    memo: 'قيد تجريبي',
    lines: [
      { account: debit, debit: amount, credit: 0 },
      { account: credit, debit: 0, credit: amount },
    ],
  });

/** The company after two weeks: an invoice with a return on it, goods bought on credit, money in the cash box and in a bank. */
let inv: string, bill: string, batch: string;
beforeEach(() => {
  db = company();
  send('openBalances', {
    accounts: [],
    lines: [
      { account: '1101', amount: 5000 },
      { account: '1111', amount: 20000 },
    ],
  });
  inv = send('invoice', sale(10)).ref;
  batch = db.invoices.find(i => i.id === inv)!.lines[0].batchId;
  send('creditNote', back(4));
  send('stockIn', goods());
  bill = db.bills.at(-1)!.id;
});

it('knows the form of every operation', () => {
  expect(Object.keys(SHAPES).sort()).toEqual([...OPS].sort());
});

describe('an entry that does not fit the books', () => {
  const refused: [what: string, t: string, p: () => unknown, why: RegExp][] = [
    // goods
    ['more goods back than are left on the invoice', 'creditNote', () => back(7), /أكبر من المتبقي/],
    [
      'the same goods twice on one return',
      'creditNote',
      () => back(3, { lines: [2, 2].map(qty => ({ batchId: batch, qty })) }),
      /مكررة/,
    ],
    [
      'goods back that were not on the invoice',
      'creditNote',
      () => back(1, { lines: [{ batchId: 'B-OPEN-X', qty: 1 }] }),
      /أكبر من/,
    ],
    ['a return on an old invoice without goods', 'creditNote', () => back(1, { invoiceId: 'OLD-7' }), /مرتجع/],
    ['more thrown away than there is', 'dispose', () => ({ batchId: batch, qty: 41, reason: 'تلف' }), /أكبر من الموجود/],
    ['goods for a price of nothing', 'invoice', () => sale(1, { items: [item(1, { price: 0 })] }), /سعر بيع/],
    ['the same item twice on one invoice', 'invoice', () => sale(1, { items: [item(1), item(2)] }), /مكرر/],
    ['credit beyond the limit', 'invoice', () => sale(100, { items: [item(100, { price: 200 })] }), /حد الائتمان/],
    ['credit at the counter', 'invoice', () => sale(1, { channel: 'pos' }), /نقطة البيع/],
    ['the number of another item for a new one', 'productSave', () => ({ product: product('P-1'), isNew: true }), /مستخدم/],
    ['goods that arrive tomorrow', 'stockIn', () => goods({ date: '2027-01-15' }), /لم يأت/],
    ['a bill that was due before it came', 'stockIn', () => goods({ dueDate: '2027-01-13' }), /الاستحقاق/],
    [
      'goods that will be made next month',
      'stockIn',
      () => goods({ lines: [{ ...goods().lines[0], productionDate: '2027-02-01' }] }),
      /إنتاج/,
    ],
    ['a tax of ten percent', 'stockIn', () => goods({ vat: 100 }), /15%/],
    // money
    ['a payment out of an account that holds no money', 'voucher', () => payment(100, { cashAccount: '4101' }), /الصندوق أو/],
    ['more money than there is in the bank', 'voucher', () => payment(20000.5), /لا يكفي/],
    ['cash that goes into the bank by itself', 'voucher', () => receipt(100, { cashAccount: '1111' }), /طريقة الدفع/],
    [
      'the invoice of another customer',
      'voucher',
      () => receipt(100, { partyId: 'C-0003', allocations: [{ docId: inv, amount: 100 }] }),
      /لا يخص/,
    ],
    [
      'more than is left on an invoice',
      'voucher',
      () => receipt(5000, { allocations: [{ docId: inv, amount: 900 }] }),
      /المتبقي/,
    ],
    [
      'more than the money on its invoices',
      'voucher',
      () => payment(10, { allocations: [{ docId: bill, amount: 100 }] }),
      /التوزيع/,
    ],
    ['more cash from a rep than he has', 'voucher', () => receipt(100, { partyType: 'rep', partyId: 'R-01' }), /العهدة/],
    ['a payment to a customer', 'voucher', () => payment(100, { partyType: 'customer', partyId: 'C-0002' }), /الجهة/],
    [
      'an expense on the capital',
      'voucher',
      () => payment(9, { partyType: 'expense', partyId: '3101', partyName: 'x', expenseAccount: '3101' }),
      /المصروف/,
    ],
    ['a cheque without a number', 'voucher', () => payment(100, { method: 'cheque' }), /رقم الشيك/],
    ['a journal entry on what customers owe', 'journal', () => journal('1210', '1101'), /من مستنداته/],
    ['a journal entry on the stock', 'journal', () => journal('1301', '1101'), /من مستنداته/],
    ['a journal entry of tomorrow', 'journal', () => journal('5290', '1101', 100, '2027-01-15'), /لم يأت/],
    [
      'the number of another account for a new one',
      'accountSave',
      () => ({ account: { code: '1101', name: 'x' }, isNew: true }),
      /مستخدم/,
    ],
    [
      'an opening balance of what customers owe',
      'openBalances',
      () => ({ accounts: [], lines: [{ account: '1210', amount: 5 }] }),
      /للصندوق/,
    ],
    // people and settings
    ['a leave that ends before it starts', 'leaveAdd', () => leave('2027-01-20', '2027-01-19'), /قبل بدايتها/],
    ['a leave of other days than it says', 'leaveAdd', () => leave('2027-01-20', '2027-01-22', 9), /عدد أيام/],
    ['a payroll of next month', 'payrollNew', () => ({ month: '2027-02' }), /لم يبدأ/],
    ['a tax number that is none', 'companySave', () => ({ company: { vatNo: '123' } }), /15 رقماً/],
    ['fewer rights for the manager', 'rolePerm', () => ({ role: 'admin', module: 'finance', perm: 'view' }), /كاملة/],
    ['an answer of the tax authority', 'zatcaResubmit', () => ({ id: inv }), /زاتكا/],
  ];
  const leave = (from: string, to: string, days = 1) => {
    const { ref: employeeId } = send('employeeSave', { employee: { ...blankEmployee('2027-01-02'), name: 'موظف', basic: 4000 } });
    return { id: 'LV-001', employeeId, type: 'إجازة سنوية', from, to, days, status: 'pending' };
  };
  it.each(refused)('is refused: %s', (_, t, p, why) => {
    const entry = p(),
      was = JSON.stringify(db);
    expect(() => send(t, entry)).toThrow(why);
    expect(JSON.stringify(db)).toBe(was);
  });
  it('is refused the second time, when somebody else was quicker', () => {
    const twice = (t: string, p: unknown) => {
      send(t, p);
      expect(() => send(t, p), t).toThrow(/[\u0600-\u06ff]/);
    };
    twice('creditNote', back(6));
    twice('dispose', { batchId: batch, qty: db.batches.find(b => b.id === batch)!.qty, reason: 'تلف' });
    twice('voucher', payment(1150, { allocations: [{ docId: bill, amount: 1150 }] }));
    const { ref } = send('stockStart', { zone: '' });
    for (const l of db.stocktakes.at(-1)!.lines) send('stockCount', { id: ref, batchId: l.batchId, counted: l.system });
    twice('stockPost', { id: ref });
    send('promoAdd', {
      id: 'PR-001',
      name: 'خصم',
      productIds: ['P-1'],
      discPct: 10,
      from: DAY,
      to: '2027-01-30',
      target: 'كل العملاء',
      status: 'active',
      replies: [],
      reason: '',
    });
    twice('promoEnd', { id: 'PR-001' });
    expectHealthy(db);
  });
});

describe('what the sender writes', () => {
  const odd: [what: string, t: string, p: () => unknown, place: string][] = [
    ['a field that no form has', 'customerSave', () => ({ id: 'C-0002', patch: { balance: 0 } }), 'patch.balance'],
    ['a price that is not a number', 'invoice', () => sale(1, { items: [item(1, { price: '90' })] }), 'items[1].price'],
    ['half a carton', 'invoice', () => sale(1, { items: [item(1), item(1.5, { productId: 'P-2' })] }), 'items[2].qty'],
    ['less than nothing', 'creditNote', () => back(-3), 'lines[1].qty'],
    ['a payment the other way round', 'voucher', () => payment(-5), 'amount'],
    ['money without end', 'journal', () => journal('5290', '1101', 1e12), 'lines[1].debit'],
    ['a day that is not in the calendar', 'stockIn', () => goods({ dueDate: '2027-02-30' }), 'dueDate'],
    ['no reason', 'dispose', () => ({ batchId: batch, qty: 1, reason: ' ' }), 'reason'],
    ['nothing at all', 'invoice', () => undefined, ''],
  ];
  it.each(odd)('is refused with its place: %s', (_, t, p, place) => {
    const entry = p();
    expect(() => send(t, entry)).toThrow(OddEntry);
    expect(() => send(t, entry)).toThrow(place);
  });
  it('loses the signs that nobody sees', () => {
    const phone = '\u202a+966 50 000 0000\u202c',
      note = '\ufeffسطر\u0000أول\nسطر\tثان';
    send('customerSave', { id: 'C-0002', patch: { phone, note } });
    expect(db.customers.find(c => c.id === 'C-0002')).toMatchObject({ phone: '+966 50 000 0000', note: 'سطر أول\nسطر ثان' });
  });
  it('is completed with the day, the hour and the name in the books', () => {
    const old = { date: '2020-01-01', time: '03:00' };
    expect(send('voucher', receipt(10, { ...old, partyName: 'اسم آخر' })).entry).toMatchObject({
      date: DAY,
      time: '10:00',
      partyName: 'عميل C-0002',
    });
    expect(send('invoice', sale(1, { ...old, visitId: 'VS-1' })).entry).toEqual(sale(1, { visitId: null }));
    expect(send('creditNote', back(1, { date: '2020-01-01' })).entry.date).toBe(DAY);
    expectHealthy(db);
  });
  it('is not more than his role may do, also inside one entry', () => {
    const cost = {
      id: 'SH-2027-001',
      partyId: 'S-0001',
      ref: 'K-1',
      date: DAY,
      dueDate: DAY,
      lines: [{ key: 'duty', label: 'رسوم', basis: 'value', amount: 100, vat: 0, currency: 'SAR', amountFx: 100 }],
    };
    // Whoever buys may write down a cost. Paying it on the spot is for those who handle money
    expect(() => send('shipmentCost', cost, { role: 'purchasing' })).toThrow('الشحنة غير موجودة');
    expect(() => send('shipmentCost', { ...cost, pay: { account: '1111', method: 'transfer' } }, { role: 'purchasing' })).toThrow(
      NotAllowed,
    );
    expect(() => send('voucher', receipt(10), { role: 'auditor' })).toThrow(NotAllowed);
  });
});
