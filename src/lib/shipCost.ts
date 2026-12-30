import type { PayMethod, Shipment } from '../data/types';
import type { CostEntry } from '../data/shipOps';
import { VAT, inSar } from '../data/engine';
import { r2, sumBy } from './num';
import { COSTS, costGroup, usualCosts } from './shipments';

/** One cost on the paper of a carrier or a clearing agent. */
export interface CostRow {
  id: number;
  key: string;
  label: string;
  basis: CostEntry['lines'][number]['basis'];
  amount: number | '';
  vat: number | '';
}
export interface CostForm {
  partyId: string;
  ref: string;
  date: string;
  dueDate: string;
  currency: 'SAR' | 'USD';
  rate: number | '';
  rows: CostRow[];
  /** Paid on the spot from this account. Empty leaves it owed. */
  account: string;
  payRef: string;
}
let ids = 0;
export const costRow = (key: string): CostRow => ({
  id: ++ids,
  key,
  label: key === 'other' ? '' : COSTS[key].label,
  basis: COSTS[key].basis,
  amount: '',
  vat: '',
});
/** The cost that is most likely to be entered next. */
export const nextCost = (s: Shipment) =>
  usualCosts(s)[0] ?? Object.keys(COSTS).find(k => k !== 'other' && !s.costs.some(c => c.key === k)) ?? 'other';

/** VAT that is due at the border: 15% of the goods, their freight and insurance, and the duty itself. The declaration has the exact figure. */
export function importVat(s: Shipment, goodsSar: number, duty: number) {
  const carried = sumBy(
    s.costs.filter(c => ['freight', 'ins'].includes(costGroup(c.key))),
    c => inSar(c, s.rate),
  );
  return r2((goodsSar + carried + duty) * VAT);
}
export const toSar = (f: Pick<CostForm, 'currency' | 'rate'>, n: number | '') =>
  r2(Number(n) * (f.currency === 'USD' ? Number(f.rate) : 1));
export const costTotal = (f: CostForm) => sumBy(f.rows, r => toSar(f, r.amount) + toSar(f, r.vat));

export function costProblems(f: CostForm, balance: (account: string) => number): string[] {
  const no: [boolean, string][] = [
    [!f.partyId, 'اختر الجهة التي أصدرت الفاتورة'],
    [!f.ref.trim(), 'اكتب رقم الفاتورة أو البيان'],
    [f.rows.some(r => !(Number(r.amount) > 0)), 'اكتب مبلغ كل بند'],
    [f.rows.some(r => !r.label.trim()), 'اكتب اسم المصروف'],
    [f.currency === 'USD' && !(Number(f.rate) > 0), 'اكتب سعر الدولار'],
    [!!f.account && balance(f.account) + 0.005 < costTotal(f), 'رصيد الحساب المختار لا يكفي'],
  ];
  return no.filter(([is]) => is).map(([, text]) => text);
}
export function toCost(s: Shipment, f: CostForm, method: PayMethod): CostEntry {
  return {
    id: s.id,
    partyId: f.partyId,
    ref: f.ref.trim(),
    date: f.date,
    dueDate: f.account ? f.date : f.dueDate,
    lines: f.rows.map(r => ({
      key: r.key,
      label: r.label.trim(),
      basis: r.basis,
      amount: toSar(f, r.amount),
      vat: toSar(f, r.vat),
      currency: f.currency,
      amountFx: Number(r.amount),
      ...(COSTS[r.key].vat === 'import' && Number(r.vat) > 0 ? { importVat: true } : {}),
    })),
    pay: f.account ? { account: f.account, method, ref: f.payRef.trim() || undefined } : undefined,
  };
}
