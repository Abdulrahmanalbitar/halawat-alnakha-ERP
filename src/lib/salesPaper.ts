import { invoiceTotals } from '../data/engine';
import type { DB, Invoice, ZatcaInfo } from '../data/types';
import { fmtDate, fmtHijri } from './dates';
import { companyPlace, customerPlace, figures, isNote, issuedAt, saleOf, type TaxDoc } from './einvoice/paper';
import { freeIn } from './offers';
import { batchMap, customerMap, productMap } from './selectors';
import { tafqit } from './tafqit';

export const PAYMENT = { credit: 'آجل', cash: 'نقد', mada: 'مدى' } as const;
export const INTERNAL = 'نسخة داخلية، وليست فاتورة ضريبية';
/** What every paper says while the books are not the company's own server, so that it never passes for a real document. */
export const TRIAL: Record<DB['mode'], string> = {
  demo: 'نسخة عرض ببيانات تجريبية، لا يُعتد بهذا المستند',
  company: 'صادر من النسخة التجريبية للنظام قبل الربط مع هيئة الزكاة والضريبة والجمارك',
};

/** What a sales document is called on paper. Only one that ZATCA knows carries the title and the code of a tax invoice. */
export const paperOf = (i: Pick<Invoice, 'kind' | 'zatca'>) =>
  i.zatca.status === 'off'
    ? { title: 'فاتورة مبيعات', en: 'Sales Invoice', official: false }
    : i.kind === 'standard'
      ? { title: 'فاتورة ضريبية', en: 'Tax Invoice', official: true }
      : { title: 'فاتورة ضريبية مبسطة', en: 'Simplified Tax Invoice', official: true };
/** The same for a return of goods. */
const notePaperOf = (kind: Invoice['kind'], zatca: ZatcaInfo) =>
  zatca.status === 'off'
    ? { title: 'إشعار مرتجع', en: 'Return Note', official: false }
    : kind === 'standard'
      ? { title: 'إشعار دائن لفاتورة ضريبية', en: 'Credit Note', official: true }
      : { title: 'إشعار دائن لفاتورة ضريبية مبسطة', en: 'Simplified Credit Note', official: true };

/** Who sells and who buys. */
export interface PaperSide {
  name: string;
  place: string;
  vatNo?: string;
  crNo?: string;
}
/** One row of the goods. The amounts are the ones of the electronic invoice. */
export interface PaperRow {
  name: string;
  nameEn: string;
  lot: string;
  expiry?: string;
  qty: number;
  price: number;
  /** The discount in riyals and in percent. */
  off: number;
  offPct: number;
  net: number;
  vat: number;
  total: number;
  /** Free cartons in it, said once for each item. */
  free: number;
}
/** A sales paper as it is read: on the screen, in print, and in the PDF for the customer. */
export interface SalesPaper {
  no: string;
  title: string;
  en: string;
  official: boolean;
  seller: PaperSide;
  buyer: PaperSide;
  /** `to`: the page of the system that it leads to. */
  facts: { name: string; value: string; to?: string }[];
  rows: PaperRow[];
  totals: { subtotal: number; discount: number; net: number; vat: number; total: number };
  words: string;
  /** What the company writes under its invoices. */
  foot: string;
}

export function salesPaper(db: DB, d: TaxDoc): SalesPaper {
  const sale = saleOf(db, d),
    note = isNote(d),
    co = db.company,
    c = customerMap(db).get(d.customerId)!,
    [day, time] = issuedAt(d).split('T'),
    pm = productMap(db),
    bm = batchMap(db),
    fact = (name: string, value?: string | false, to?: string) => (value ? [{ name, value, to }] : []);
  return {
    no: d.id,
    ...(note ? notePaperOf(sale.kind, d.zatca) : paperOf(d)),
    seller: { name: co.name, place: companyPlace(co), vatNo: co.vatNo, crNo: co.crNo },
    buyer: {
      name: c.name,
      place: customerPlace(c),
      vatNo: c.vatNo,
      crNo: sale.kind === 'standard' ? c.crNo : undefined,
    },
    facts: note
      ? [
          ...fact('رقم الإشعار', d.id),
          ...fact('التاريخ', d.zatca.issued ? `${fmtDate(day)} ${time}` : fmtDate(day)),
          ...fact('هجري', fmtHijri(day)),
          ...fact('عن الفاتورة', d.of ?? d.invoiceId, `/sales/invoices/${d.invoiceId}`),
          ...fact('السبب', d.reason),
        ]
      : [
          ...fact('رقم الفاتورة', d.id),
          ...fact('التاريخ', `${fmtDate(day)} ${time}`),
          ...fact('هجري', fmtHijri(day)),
          ...fact('التوريد', day !== d.date && fmtDate(d.date)),
          ...fact('الدفع', PAYMENT[d.payment]),
          ...fact('الاستحقاق', fmtDate(d.dueDate)),
          ...fact('الطلب', d.orderId, `/sales/orders/${d.orderId}`),
        ],
    rows: d.lines.map((l, k) => {
      const p = pm.get(l.productId)!,
        b = bm.get(l.batchId),
        first = d.lines.findIndex(x => x.productId === l.productId) === k;
      return {
        name: p.name,
        nameEn: p.nameEn,
        lot: b?.lot ?? '',
        expiry: b?.expiryDate,
        qty: l.qty,
        price: l.price,
        offPct: l.discPct,
        ...figures(l),
        free: note || !first ? 0 : freeIn(db, d.lines, l),
      };
    }),
    totals: { ...invoiceTotals(d.lines), net: d.net, vat: d.vat, total: d.total },
    words: tafqit(d.total),
    foot: note ? '' : (co.invoiceNote ?? ''),
  };
}
