import type { DB, PurchaseOrder, Shipment } from '../src/data/types';
import type { CostEntry } from '../src/data/shipOps';
import { ACC } from '../src/data/engine';
import { billForms, newForm, toDeparture, toDraft, type ShipForm } from '../src/lib/shipForm';
import { company, product, run, supplier } from './helpers';

/** The day these tests run on: every file that uses them sets the clock to it before its imports. */
export const DAY = '2027-01-14';
export const A = 'PO-2027-0001',
  B = 'PO-2027-0002';
const order = (id: string, supplierId: string, lines: PurchaseOrder['lines'], x: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id,
  supplierId,
  date: '2027-01-05',
  status: 'approved',
  currency: 'USD',
  rate: 3.75,
  incoterm: 'FCA',
  paymentTerms: '',
  lines,
  expectedDate: '2027-01-25',
  ...x,
});
/** The made-up company with two factories, a carrier, a customs agent, and an approved order at each factory. */
export function buyer() {
  const db = company();
  // the item codes of helpers.ts, now with a price and a weight, and a second factory
  run(db, 'companyImport', {
    products: [product('P-1', { costUsd: 10, cartonKg: 5 }), product('P-3', { costUsd: 4, cartonKg: 10, supplierId: '' })],
    suppliers: [
      { ...supplier, city: 'حلب' },
      { ...supplier, id: 'S-0002', name: 'مصنع ثانٍ' },
      { ...supplier, id: 'S-0003', name: 'ناقل تجريبي', kind: 'carrier' },
      { ...supplier, id: 'S-0004', name: 'مخلص تجريبي', kind: 'customs' },
    ],
  });
  run(db, 'poAdd', order(A, 'S-0001', [{ productId: 'P-1', qty: 300, priceUsd: 12 }]));
  run(db, 'poAdd', order(B, 'S-0002', [{ productId: 'P-3', qty: 100, priceUsd: 5 }]));
  return db;
}
/** Opens a shipment from orders the way the form does. */
export function open(db: DB, ids = [A, B], change: (f: ShipForm) => void = () => {}) {
  const f = newForm(db, ids);
  f.lines.forEach(l => Object.assign(l, { lot: `L-${l.productId}`, expiryDate: '2027-12-01', productionDate: '2026-12-01' }));
  change(f);
  run(db, 'shipmentSave', { shipment: toDraft(db, f) });
  return db.shipments[0];
}
export const leave = (db: DB, s: Shipment, x: Partial<Parameters<typeof toDeparture>[2]> = {}) =>
  run(
    db,
    'shipmentLeave',
    toDeparture(db, s, {
      date: DAY,
      time: '09:00',
      seal: '7781',
      bills: billForms(db, s, DAY).map(b => ({ ...b, ref: `F-${b.supplierId}` })),
      keepRest: false,
      ...x,
    }),
  );
export const cost = (
  db: DB,
  s: Shipment,
  key: string,
  amount: number,
  x: Partial<CostEntry['lines'][0]> = {},
  paper: Partial<CostEntry> = {},
) =>
  run(db, 'shipmentCost', {
    id: s.id,
    partyId: 'S-0003',
    ref: 'R',
    date: DAY,
    dueDate: DAY,
    lines: [{ key, label: key, basis: 'value', amount, vat: 0, currency: 'SAR', amountFx: amount, ...x }],
    ...paper,
  });
export const arrive = (db: DB, s: Shipment, key: string, at: string) =>
  run(db, 'shipmentMove', {
    id: s.id,
    stop: { key, at },
    status: 'at_border',
    progress: 0.3,
    event: { time: at, text: key, kind: 'info' },
  });
export const advance = (db: DB, partyId: string, amount: number) =>
  run(db, 'voucher', {
    kind: 'payment',
    date: DAY,
    partyType: 'supplier',
    partyId,
    partyName: partyId,
    method: 'transfer',
    cashAccount: ACC.bankNcb,
    amount,
    memo: 'دفعة مقدمة',
  });
