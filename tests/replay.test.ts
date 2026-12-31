import { writeFileSync } from 'node:fs';
import { afterAll, expect, it, vi } from 'vitest';
import type { DB, SalesOrder } from '../src/data/types';
import type { Op } from '../src/data/ops';

/**
 * A company's books are rebuilt from its log each time the app is opened, so a log has to give the same books on every later day.
 * This is a made-up month of work. As in real use, each day starts by opening what the day before had saved.
 */
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-02T09:00') });
afterAll(() => void vi.useRealTimers());

type Lib = typeof import('../src/lib/plan') & typeof import('../src/lib/shipForm');
type Step = [t: string, p: object | ((db: DB, lib: Lib) => object)];
const customer = (db: DB, id: string) => db.customers.find(c => c.id === id)!;
/** An order as its form sends it back. */
const asForm = ({ id, customerId, repId, lines, deliveryDate, note, quoteId }: SalesOrder) => ({
  id,
  customerId,
  repId,
  lines,
  deliveryDate,
  note,
  quoteId,
});
const batch = (db: DB, productId: string, i = 0) => db.batches.filter(b => b.productId === productId && b.qty > 0)[i];
const pay = (x: object) => ({
  kind: 'receipt',
  partyType: 'customer',
  partyId: 'C-0002',
  partyName: 'عميل C-0002',
  method: 'cash',
  cashAccount: '1101',
  amount: 100,
  memo: '',
  ...x,
});
const sale = (x: object) => ({
  time: '10:00',
  customerId: 'C-0002',
  repId: 'R-01',
  channel: 'warehouse',
  payment: 'credit',
  items: [{ productId: 'P-1', qty: 10, price: 90 }],
  ...x,
});
const task = { phase: 'الأول', title: 'زيارة السوق', owner: 'المندوب', from: '2027-01-03', to: '2027-01-09', status: 'todo' };
const lead = {
  id: '',
  date: '2027-01-04',
  repId: 'R-01',
  name: 'محل تجريبي',
  type: 'بقالة',
  city: 'الرياض',
  district: '',
  contact: '',
  phone: '',
  heat: 'hot',
  stage: 'new',
  monthly: 3000,
  action: 'اتصال',
  nextDate: '2027-01-06',
};
const employee = {
  id: '',
  name: 'موظف تجريبي',
  title: 'محاسب',
  dept: 'المالية',
  nationality: 'سعودي',
  saudi: true,
  idNo: '1000000000',
  idExpiry: '2027-05-01',
  hireDate: '2027-01-11',
  contractEnd: '2028-01-10',
  basic: 6000,
  housing: 1500,
  transport: 600,
  other: 0,
  iban: '',
  phone: '',
  status: 'active',
  leaveBalance: 21,
};
const vehicle = {
  id: '',
  plate: 'أ ب ج 1234',
  plateEn: 'ABJ 1234',
  type: 'van',
  model: 'فان تجريبي',
  year: 2024,
  assignedTo: 'R-01',
  istimaraExpiry: '2027-08-01',
  insuranceExpiry: '2027-08-01',
  inspectionExpiry: '',
  opCardExpiry: '',
  odometer: 1000,
  nextServiceKm: 6000,
  fuelPct: 50,
  reefer: false,
  status: 'active',
  maintenance: [],
  fuelLog: [],
};
const order = {
  id: 'PO-2027-0001',
  supplierId: 'S-0001',
  date: '2027-01-04',
  status: 'pending',
  currency: 'USD',
  rate: 3.75,
  incoterm: 'EXW',
  paymentTerms: '',
  lines: [{ productId: 'P-2', qty: 30, unitPrice: 8 }],
  expectedDate: '2027-01-20',
};
const truckload = { ...order, id: 'PO-2027-0002', status: 'approved', lines: [{ productId: 'P-1', qty: 200, priceUsd: 12 }] };
/** A cost of the only shipment. */
const cost = (key: string, amount: number, x: object = {}) => ({
  id: 'SH-2027-001',
  partyId: 'S-0002',
  ref: 'N-1',
  date: '2027-01-21',
  dueDate: '2027-02-21',
  lines: [{ key, label: key, basis: 'value', amount, vat: 0, currency: 'SAR', amountFx: amount }],
  ...x,
});
const depart = (db: DB, lib: Lib) =>
  lib.toDeparture(db, db.shipments[0], {
    date: '2027-01-21',
    time: '12:00',
    seal: '',
    bills: lib.billForms(db, db.shipments[0], '2027-01-21').map(b => ({ ...b, ref: 'CI-1' })),
    keepRest: true,
  });
const promo = {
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
const bill = {
  supplierId: 'S-0002',
  ref: 'K-1',
  date: '2027-02-01',
  dueDate: '2027-02-15',
  desc: 'كهرباء',
  amount: 200,
  vat: 30,
  debitAccount: '5290',
};
const visit = {
  repId: 'R-01',
  customerId: 'C-0002',
  date: '2027-01-06',
  plannedTime: '10:00',
  kind: 'visit',
  goal: 'order',
  status: 'planned',
};
const line = (qty: number, x: object = {}) => ({ productId: 'P-1', qty, price: 90, ...x });
const quote = { id: '', customerId: 'C-0002', repId: 'R-01', lines: [line(12, { price: 88 })], validTo: '2027-01-20' };
const wanted = { id: '', customerId: 'C-0003', repId: 'R-02', lines: [line(50)], deliveryDate: '2027-01-27' };
const ADDRESS = { street: 'شارع تجريبي', building: '1234', district: 'حي تجريبي', city: 'الرياض', postal: '12345' };
/** Some cartons of the last sale come back. */
const back = (qty: number) => (db: DB) => ({
  date: '2027-02-08',
  invoiceId: db.invoices.at(-1)!.id,
  lines: [{ batchId: db.invoices.at(-1)!.lines[0].batchId, qty }],
  reason: 'تالف',
  restock: false,
});
const MONTH: [string, Step[]][] = [
  [
    '2027-01-02',
    [
      [
        'openBalances',
        {
          accounts: [{ code: '1112', name: 'بنك ثانٍ', parent: '110' }],
          lines: [
            { account: '1101', amount: 5000 },
            { account: '1112', amount: 20000 },
          ],
        },
      ],
      [
        'companySave',
        { company: { name: 'شركة تجريبية', vatNo: '300000000000003' }, me: { name: 'مدير تجريبي', title: 'المدير' } },
      ],
      ['accountSave', { account: { code: '5290', name: 'مصروف تجريبي', parent: '520' } }],
      ['repSave', { rep: { id: 'R-01', target: 32000 } }],
      ['planRules', { patch: { goal: 70000 } }],
      ['taskSave', { task: { ...task, id: '' } }],
      ['supplierSave', { supplier: { id: '', name: 'مورد خدمات', currency: 'SAR' } }],
      [
        'branchSave',
        {
          branch: {
            id: '',
            customerId: 'C-0002',
            name: 'فرع',
            city: 'الرياض',
            district: '',
            manager: '',
            phone: '',
            grade: 'A',
            shelf: 'good',
          },
        },
      ],
    ],
  ],
  [
    '2027-01-04',
    [
      ['poAdd', order],
      ['poStatus', { id: order.id, status: 'approved' }],
      ['promoAdd', promo],
      ['invoice', sale({ date: '2027-01-04' })],
      [
        'invoice',
        sale({
          date: '2027-01-04',
          customerId: 'C-0003',
          repId: 'R-02',
          payment: 'cash',
          items: [{ productId: 'P-1', qty: 4, price: 90 }],
        }),
      ],
      ['leadSave', { lead }],
      ['leadSave', { lead: { ...lead, name: 'محل آخر', stage: 'contact' } }],
      ['quoteSave', { quote: { ...quote, customerId: '', leadId: 'LD-002', lines: [line(5, { price: 100 })] }, send: true }],
      ['visitAdd', { visit }],
      ['visitAdd', { visit: { ...visit, date: '2027-01-08' } }],
      ['promoReply', { id: promo.id, customerId: 'C-0002', reply: 'accepted' }],
    ],
  ],
  [
    '2027-01-06',
    [
      [
        'visitClose',
        {
          id: 'VS-2027-00001',
          patch: { status: 'done', result: 'طلب بضاعة', action: 'فاتورة', nextDate: '2027-01-12' },
          shelf: 'mid',
        },
      ],
      ['visitMove', { id: 'VS-2027-00002', date: '2027-01-12', plannedTime: '11:00' }],
      [
        'leadConvert',
        db => ({ id: 'LD-001', customer: { ...customer(db, 'C-0002'), id: 'C-0004', name: 'محل تجريبي', since: '2027-01-06' } }),
      ],
      ['leadLost', { id: 'LD-002', reason: 'السعر' }],
      ['stockOpening', { lines: [{ productId: 'P-2', qty: 25, unitCost: 30, expiryDate: '2027-01-22' }] }],
      ['productSave', db => ({ product: { ...db.products[0], id: 'P-3', name: 'صنف ثالث' } })],
      ['priceUpdate', { id: 'P-2', priceKey: 62, priceWholesale: 62, priceRetail: 72 }],
      ['minStock', { items: [{ id: 'P-1', min: 15 }] }],
    ],
  ],
  [
    '2027-01-11',
    [
      [
        'stockIn',
        {
          poId: order.id,
          supplierId: 'S-0001',
          ref: 'F-1',
          date: '2027-01-11',
          dueDate: '2027-02-10',
          vat: 0,
          lines: [{ productId: 'P-2', qty: 30, unitCost: 30, expiryDate: '2027-02-05' }],
        },
      ],
      ['batchDates', db => ({ id: batch(db, 'P-2', 1).id, expiryDate: '2027-02-08', reason: 'خطأ في القراءة' })],
      ['batchMove', db => ({ id: batch(db, 'P-1').id, location: 'B-02-1' })],
      ['batchStatus', db => ({ id: batch(db, 'P-1', 1).id, status: 'hold' })],
      ['batchStatus', db => ({ id: batch(db, 'P-1', 1).id, status: 'available' })],
      ['employeeSave', { employee }],
      ['employeeSave', { employee: { ...employee, name: 'موظف ثانٍ', hireDate: '2027-01-02' } }],
      ['vehicleSave', { vehicle }],
      [
        'docSave',
        {
          doc: {
            id: '',
            kind: 'تراخيص',
            title: 'رخصة البلدية',
            ref: '1',
            entity: '',
            issueDate: '2026-02-01',
            expiryDate: '2027-02-01',
            owner: '',
            authority: '',
          },
        },
      ],
      ['attendanceSave', { date: '2027-01-11', rows: [{ employeeId: 'E-001', status: 'present', in: '08:00', out: '17:00' }] }],
      ['customerSave', { id: 'C-0004', patch: { phone: '0500000000', district: undefined } }],
      ['voucher', pay({ date: '2027-01-11', amount: 1150, allocations: [{ docId: 'OLD-7', amount: 1150 }] })],
      ['voucher', pay({ date: '2027-01-11', method: 'cheque', chequeNo: '7', chequeDue: '2027-01-20', amount: 500 })],
      ['voucher', pay({ date: '2027-01-11', method: 'cheque', chequeNo: '8', chequeDue: '2027-01-20', amount: 200 })],
    ],
  ],
  [
    '2027-01-12',
    [
      ['quoteClose', { id: 'QT-2027-0001', reason: 'السعر أعلى' }],
      ['quoteSave', { quote, send: false }],
      ['quoteSave', { quote: { ...quote, id: 'QT-2027-0002', validTo: '2027-01-25', note: 'الدفع عند التسليم' }, send: true }],
      ['quoteSave', { quote: { ...quote, validTo: '2027-02-20' }, send: true }],
      [
        'orderSave',
        {
          order: { ...wanted, customerId: 'C-0002', repId: 'R-01', lines: quote.lines, quoteId: 'QT-2027-0002' },
          visitId: 'VS-2027-00002',
        },
      ],
      ['orderSave', { order: { ...wanted, note: 'الباب الخلفي' } }],
      ['orderSplit', { id: 'SO-2027-0002', rest: [{ productId: 'P-1', qty: 20 }], deliveryDate: '2027-02-03' }],
      ['orderStart', { id: 'SO-2027-0002' }],
      ['orderPick', db => ({ id: 'SO-2027-0002', picks: [{ productId: 'P-1', batchId: batch(db, 'P-1', 1).id, qty: 30 }] })],
    ],
  ],
  [
    '2027-01-14',
    [
      ['orderPick', db => ({ id: 'SO-2027-0001', picks: [{ productId: 'P-1', batchId: batch(db, 'P-1').id, qty: 12 }] })],
      ['orderBack', { id: 'SO-2027-0001', note: 'كرتونة مبللة' }],
      ['orderSave', db => ({ order: { ...asForm(db.orders.at(-1)!), lines: [line(11, { price: 88 })] } })],
      [
        'orderPick',
        db => ({
          id: 'SO-2027-0001',
          picks: [
            { productId: 'P-1', batchId: batch(db, 'P-1').id, qty: 4 },
            { productId: 'P-1', batchId: batch(db, 'P-1', 1).id, qty: 7 },
          ],
        }),
      ],
      ['orderPost', { id: 'SO-2027-0001', payment: 'credit', channel: 'warehouse' }],
    ],
  ],
  [
    '2027-01-20',
    [
      // From a batch that will have expired two days later
      ['invoice', sale({ date: '2027-01-20', items: [{ productId: 'P-2', qty: 12, price: 62 }] })],
      [
        'creditNote',
        db => ({
          date: '2027-01-20',
          invoiceId: db.invoices.at(-1)!.id,
          lines: [{ batchId: db.invoices.at(-1)!.lines[0].batchId, qty: 2 }],
          reason: 'تالف',
          restock: false,
        }),
      ],
      ['clearCheque', { id: 'RV-2027-00002', bank: '1112' }],
      ['clearCheque', { id: 'RV-2027-00003', bank: '1112' }],
      ['cancelVoucher', { id: 'RV-2027-00003', reason: 'شيك مرتجع', bounced: true }],
      ['stockStart', { zone: '' }],
      ['stockCount', db => ({ id: db.stocktakes[0].id, batchId: batch(db, 'P-1').id, counted: batch(db, 'P-1').qty - 1 })],
      ['stockPost', db => ({ id: db.stocktakes[0].id })],
      ['stockStart', { zone: '' }],
      ['stockCancel', db => ({ id: db.stocktakes[1].id })],
      [
        'journal',
        {
          date: '2027-01-20',
          memo: 'رسوم',
          lines: [
            { account: '5270', debit: 25, credit: 0 },
            { account: '1112', debit: 0, credit: 25 },
          ],
        },
      ],
      ['reverseJournal', db => ({ id: db.journal.at(-1)!.id, reason: 'تصحيح' })],
      ['weekNote', { repId: 'R-01', week: '2027-01-16', note: 'ممتاز' }],
      [
        'userAdd',
        {
          id: 'U-02',
          name: 'محاسب',
          email: 'a@example.com',
          role: 'accountant',
          status: 'active',
          lastLogin: '',
          mfa: false,
          avatar: 'م',
        },
      ],
      ['userStatus', { id: 'U-02', status: 'disabled' }],
      ['rolePerm', { role: 'accountant', module: 'sales', perm: 'view' }],
      ['docRenew', db => ({ id: db.compliance.find(d => d.title === 'رخصة البلدية')!.id, expiryDate: '2028-02-01' })],
      [
        'leaveAdd',
        { id: 'LV-1', employeeId: 'E-001', type: 'سنوية', from: '2027-01-24', to: '2027-01-26', days: 3, status: 'pending' },
      ],
      ['leave', { id: 'LV-1', status: 'approved' }],
      ['customerStatus', { id: 'C-0002', status: 'hold', creditLimit: 5000 }],
    ],
  ],
  [
    '2027-01-21',
    [
      ['poAdd', truckload],
      [
        'voucher',
        pay({
          kind: 'payment',
          date: '2027-01-21',
          partyType: 'supplier',
          partyId: 'S-0001',
          partyName: 'مورد تجريبي',
          cashAccount: '1112',
          amount: 1500,
        }),
      ],
      [
        'shipmentSave',
        (db, lib) => {
          const f = lib.newForm(db, [truckload.id]);
          Object.assign(f.lines[0], { cartons: 180, lot: 'L-1', expiryDate: '2027-12-01' });
          return { shipment: lib.toDraft(db, f) };
        },
      ],
      ['shipmentSave', (db, lib) => ({ shipment: { ...lib.toDraft(db, lib.newForm(db, [])), pallets: [], cartons: 0 } })],
      ['shipmentDrop', { id: 'SH-2027-002' }],
      ['shipmentLeave', depart],
      ['shipmentRecall', { id: 'SH-2027-001', reason: 'خطأ في السعر' }],
      ['shipmentLeave', depart],
      ['shipmentCost', cost('main_freight', 900)],
      ['shipmentCost', cost('port', 60)],
      ['shipmentCostDrop', db => ({ id: 'SH-2027-001', billId: db.shipments[0].costs[1].billId, reason: 'مكرر' })],
      ['shipmentDoc', { id: 'SH-2027-001', doc: { key: 'origin', label: 'شهادة المنشأ', status: 'ok', ref: '7' } }],
    ],
  ],
  [
    '2027-01-27',
    [
      [
        'shipmentMove',
        {
          id: 'SH-2027-001',
          stop: { key: 'haditha', at: '2027-01-27T08:00' },
          status: 'at_border',
          progress: 0.32,
          eta: '2027-01-28',
          event: { time: '2027-01-27T08:00', text: 'وصلت الحديثة', kind: 'info' },
        },
      ],
      [
        'receiveShipment',
        (db, lib) => {
          const lines = lib.countForm(db.shipments[0]),
            bill = db.bills.find(b => b.shipmentId && !b.cancelled)!;
          lines[0].good = 175;
          return { id: 'SH-2027-001', count: lib.toCount(db, db.shipments[0], lines, { billId: bill.id, amount: 100 }) };
        },
      ],
      ['invoice', sale({ date: '2027-01-27', items: [{ productId: 'P-1', qty: 5, price: 90, batchId: 'B-27001-01' }] })],
      ['shipmentCost', cost('clearance', 350, { pay: { account: '1112', method: 'transfer' } })],
      ['orderPost', { id: 'SO-2027-0002', payment: 'cash', channel: 'van' }],
      ['orderPick', { id: 'SO-2027-0003', picks: [{ productId: 'P-1', batchId: 'B-27001-01', qty: 20 }] }],
      ['orderCancel', { id: 'SO-2027-0003', reason: 'اكتفى العميل' }],
      ['orderSave', { order: { ...wanted, lines: [line(6)], deliveryDate: '2027-02-10' } }],
      ['orderPick', { id: 'SO-2027-0004', picks: [{ productId: 'P-1', batchId: 'B-27001-01', qty: 6 }] }],
      ['billAdd', { ...bill, ref: 'K-0' }],
      [
        'voucher',
        pay({ kind: 'payment', date: '2027-01-27', partyType: 'supplier', partyId: 'S-0002', partyName: 'خدمات', amount: 50 }),
      ],
      ['advanceApply', db => ({ billId: db.bills.at(-1)!.id, amount: 50 })],
      ['billCancel', db => ({ id: db.bills.at(-1)!.id, reason: 'مكررة' })],
    ],
  ],
  [
    '2027-02-01',
    [
      ['dispose', db => ({ batchId: batch(db, 'P-2').id, qty: batch(db, 'P-2').qty, reason: 'منتهي الصلاحية' })],
      ['promoEnd', { id: promo.id }],
      ['payrollNew', { month: '2027-01' }],
      ['payrollEdit', { month: '2027-01', employeeId: 'E-001', overtime: 200, deductions: 50 }],
      ['payroll', db => ({ month: '2027-01', lines: db.payroll[0].lines })],
      [
        'commissionApprove',
        (db, lib) => ({ month: '2027-01', base: 'sales', lines: lib.commissionLines(db, '2027-01').filter(l => l.amount > 0) }),
      ],
      ['billAdd', bill],
      ['companyImport', db => ({ products: [{ ...db.products[0], cost: 55 }], tasks: [{ ...task, id: 'T-09' }] })],
    ],
  ],
  [
    '2027-02-07',
    [
      ['payrollPay', { month: '2027-01', bank: '1112' }],
      ['commissionPay', { month: '2027-01', bank: '1112' }],
      [
        'voucher',
        {
          ...pay({
            kind: 'payment',
            partyType: 'supplier',
            partyId: 'S-0001',
            partyName: 'مورد تجريبي',
            date: '2027-02-07',
            method: 'transfer',
            cashAccount: '1112',
            amount: 900,
          }),
          allocations: [{ docId: 'BL-2027-00001', amount: 900 }],
        },
      ],
      ['voucher', pay({ date: '2027-02-07' })],
      ['cancelVoucher', db => ({ id: db.vouchers.at(-1)!.id, reason: 'سند مكرر' })],
      ['optimiseRoute', { repId: 'R-01' }],
      [
        'visitPlan',
        {
          repId: 'R-02',
          date: '2027-02-07',
          visits: [
            { customerId: 'C-0003', kind: 'visit', goal: 'collect', plannedTime: '11:00' },
            { customerId: 'C-0002', kind: 'visit', goal: 'order', plannedTime: '12:00' },
          ],
        },
      ],
      ['visitArrive', db => ({ id: db.visits.at(-2)!.id, spot: { lat: 24.7, lon: 46.7, m: 12 } })],
      [
        'visitClose',
        db => ({ id: db.visits.at(-2)!.id, patch: { status: 'done', result: 'تحصيل', action: 'زيارة', nextDate: '2027-02-14' } }),
      ],
      ['optimiseRoute', { repId: 'R-02', from: { lat: 24.8, lon: 46.8 } }],
      ['invoice', sale({ date: '2027-02-07', customerId: 'C-0003', repId: 'R-02', items: [line(3)] })],
      [
        'repCollect',
        db => ({
          ...{ repId: 'R-02', customerId: 'C-0003', method: 'cash', amount: 250, memo: 'دفعة' },
          allocations: [{ docId: db.invoices.at(-1)!.id, amount: 250 }],
        }),
      ],
      ['repCollect', { repId: 'R-01', customerId: 'C-0002', method: 'mada', amount: 90, memo: '' }],
      [
        'repCollect',
        {
          ...{ repId: 'R-01', customerId: 'C-0002', method: 'cheque', amount: 70, memo: '' },
          ...{ chequeNo: '9', chequeBank: 'بنك', chequeDue: '2027-03-01' },
        },
      ],
      ['repSettle', { repId: 'R-02' }],
      // A customer is given to the other rep, who takes money for what the first one sold
      ['customerSave', { id: 'C-0002', patch: { repId: 'R-02', pinned: true, lat: 24.71, lon: 46.72 } }],
      ['repCollect', { repId: 'R-02', customerId: 'C-0002', method: 'cash', amount: 320, memo: '' }],
      ['orderSave', { order: { ...wanted, customerId: 'C-0002', lines: [line(2)], deliveryDate: '2027-02-09' } }],
    ],
  ],
  [
    '2027-02-08',
    [
      ['companySave', { company: { crNo: '1010000000', ...ADDRESS, plot: '7714' } }],
      ['customerSave', { id: 'C-0002', patch: { vatNo: '311111111111113', ...ADDRESS } }],
      ['zatcaStart', { stage: 'phase1' }],
      ['invoice', sale({ date: '2027-02-08', payment: 'cash', items: [line(4)] })],
      ['zatcaStop', {}],
      // A tax invoice keeps its kind of return, and the next sale is a copy for the office
      ['creditNote', back(1)],
      ['invoice', sale({ date: '2027-02-08', payment: 'cash', items: [line(4)] })],
      // The link itself, as the server writes it down
      ['zatcaStart', { stage: 'linked', seq: { 'INV-2027': 40 } }],
      ['creditNote', db => ({ ...back(1)(db), of: 'OLD-88' })],
      ['zatcaAnswer', db => ({ id: db.creditNotes.at(-1)!.id, status: 'cleared' })],
      ['invoice', sale({ date: '2027-02-08', payment: 'cash', items: [line(3)] })],
      ['zatcaAnswer', db => ({ id: db.invoices.at(-1)!.id, status: 'rejected', error: 'BR-KSA-44' })],
      ['zatcaAgain', db => ({ id: db.invoices.at(-1)!.id })],
      ['zatcaAnswer', db => ({ id: db.invoices.at(-1)!.id, status: 'cleared' })],
      ['invoice', sale({ date: '2027-02-08', payment: 'cash', items: [line(2)] })],
      ['zatcaAnswer', db => ({ id: db.invoices.at(-1)!.id, status: 'rejected', error: 'BR-KSA-44' })],
      ['creditNote', back(2)],
      ['invoice', sale({ date: '2027-02-08', customerId: 'C-0003', repId: 'R-02', payment: 'cash', items: [line(1)] })],
      ['zatcaAnswer', db => ({ id: db.invoices.at(-1)!.id, status: 'reported' })],
    ],
  ],
];

/** The app as someone opens it on that day: every module starts afresh, then the saved log is applied. */
async function openOn(day: string, saved: string) {
  vi.setSystemTime(new Date(`${day}T10:00`));
  vi.resetModules();
  const { applyOp, toLog } = await import('../src/data/ops'),
    { companyDB } = await import('../src/data/seed/empty'),
    lib = { ...(await import('../src/lib/plan')), ...(await import('../src/lib/shipForm')) },
    log = JSON.parse(saved) as Op[];
  let db = companyDB();
  for (const op of log) {
    applyOp(db, op);
    db = { ...db };
  }
  return {
    db: () => db,
    log,
    act([t, p]: Step) {
      const op = { t, at: `${day}T10:00`, p: toLog(typeof p === 'function' ? p(db, lib) : p) };
      applyOp(db, op);
      db = { ...db };
      log.push(op);
    },
  };
}

it('gives the same books whenever the log is opened', async () => {
  const { START } = await import('./helpers');
  let saved = '[]',
    books = '';
  for (const [day, steps] of [['2027-01-02', [['companyStart', START]]] as [string, Step[]], ...MONTH]) {
    const app = await openOn(day, saved);
    if (books) expect(JSON.stringify(app.db()), day).toBe(books);
    for (const s of steps) {
      try {
        app.act(s);
      } catch (e) {
        throw new Error(`${day} ${s[0]}: ${e}`, { cause: e });
      }
    }
    saved = JSON.stringify(app.log);
    books = JSON.stringify(app.db());
  }
  for (const day of ['2027-02-08', '2027-07-01', '2028-02-29']) {
    const app = await openOn(day, saved);
    expect(JSON.stringify(app.db()) === books, day).toBe(true);
    (await import('./helpers')).expectHealthy(app.db());
  }
  // An operation that is added later belongs in this month too
  const done = new Set((JSON.parse(saved) as Op[]).map(o => o.t));
  for (const file of ['salesOps', 'fieldOps', 'orderOps', 'taxOps', 'companyOps', 'adminOps', 'shipOps'] as const) {
    const ops = Object.values(await import(`../src/data/${file}.ts`)).findLast(x => typeof x === 'object') as object;
    for (const t of Object.keys(ops)) expect(done, `${file}: ${t}`).toContain(t);
  }
  // At a release: RELEASED=2027-01-31 npx vitest run tests/replay.test.ts   keeps this month for released.test.ts
  if (process.env.RELEASED) {
    const app = await openOn('2027-02-08', saved),
      show = JSON.stringify((await import('./helpers')).figures(app.db()), null, 1);
    writeFileSync(
      new URL(`released/${process.env.RELEASED}.json`, import.meta.url),
      `{"log": [\n${app.log.map(o => JSON.stringify(o)).join(',\n')}\n],\n"figures": ${show}}\n`,
    );
  }
});
