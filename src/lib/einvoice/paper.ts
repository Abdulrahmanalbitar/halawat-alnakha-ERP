import type { Company, CreditNote, Customer, DB, Invoice, InvoiceLine, ZatcaInfo } from '../../data/types';
import { VAT } from '../../data/engine';
import { WALK_IN } from '../customers';
import { rightNow } from '../dates';
import { r2 } from '../num';
import { customerMap, productMap } from '../selectors';
import { hoursBetween } from '../shipments';
import { isValidVatNo, kindFor } from '../zatca';
import type { Address, EInvoice, ELine, Party } from './ubl';

/** What the forms and the messages call the pieces of a national address. */
export const PLACE = {
  street: 'الشارع',
  building: 'رقم المبنى',
  plot: 'الرقم الفرعي',
  district: 'الحي',
  postal: 'الرمز البريدي',
  city: 'المدينة',
} as const;
type Placed = Partial<Pick<Customer, keyof typeof PLACE>>;
/** Four digits for a building and the number after it, five for the postal code. */
export const DIGITS = { building: 4, plot: 4, postal: 5 } as const;
/** Why a piece of an address cannot be right, or nothing. An empty one is only missing. */
export const oddPiece = (k: keyof typeof DIGITS, value = '') =>
  value && !new RegExp(`^\\d{${DIGITS[k]}}$`).test(value) ? `${DIGITS[k]} أرقام` : undefined;

const placeGaps = (x: Placed) =>
  (Object.keys(PLACE) as (keyof typeof PLACE)[])
    .filter(k => (k !== 'plot' && !x[k]?.trim()) || (k in DIGITS && oddPiece(k as keyof typeof DIGITS, x[k])))
    .map(k => PLACE[k]);
/** Whether one of the numbers in an address cannot be right. */
export const oddAddress = (x: Placed) => (Object.keys(DIGITS) as (keyof typeof DIGITS)[]).some(k => oddPiece(k, x[k]));
/** The postal code with the number after it. The invisible mark (LRM) in front keeps the two in this order inside Arabic text. */
const postalLine = ({ postal, plot }: Placed) => (plot ? `\u200E${postal}-${plot}` : postal);
/** The national address on one line, or nothing while a piece of it is missing. */
export const addressLine = (x: Placed) =>
  placeGaps(x).length ? '' : `${x.building} ${x.street}، ${x.district}، ${x.city} ${postalLine(x)}`;
/** Where the company is, for the head of its papers. The words from before the national address stay until that is complete. */
export const companyPlace = (c: Company) => addressLine(c) || [c.address, c.city].filter(Boolean).join('، ');
/** The customer on a paper: his national address once it is complete, else what is known of it. */
export const customerPlace = (c: Placed) => addressLine(c) || [c.district, c.city].filter(Boolean).join('، ');
/** What a tax invoice says about the seller and the company has not written yet. */
export const companyGaps = (c: Company) => [
  ...(c.name.trim() ? [] : ['اسم الشركة']),
  ...(isValidVatNo(c.vatNo) ? [] : ['الرقم الضريبي']),
  ...(c.crNo.trim() ? [] : ['السجل التجاري']),
  ...placeGaps(c),
];
/** What a full tax invoice says about the customer and his card does not hold yet. A simplified one needs nothing of it. */
export const buyerGaps = (c: Placed & Pick<Customer, 'vatNo' | 'crNo' | 'fullInvoice'>, kind: Invoice['kind'] = kindFor(c)) =>
  kind === 'simplified' ? [] : [...(c.vatNo || c.crNo?.trim() ? [] : ['الرقم الضريبي أو السجل التجاري']), ...placeGaps(c)];
/** A price that cannot be written on a tax invoice: the authority takes no more than halalas. */
export const oddPrice = (price: number) => Math.abs(r2(price) - price) > 1e-9;

const address = (x: Placed): Address => ({
  street: x.street!.trim(),
  building: x.building!,
  plot: x.plot ?? '',
  district: x.district!.trim(),
  city: x.city!.trim(),
  postal: x.postal!,
});
/** The number a business is registered under. The unified one begins with a seven. */
const register = (no: string | undefined) => {
  const digits = (no ?? '').replace(/[^\dA-Za-z]/g, '');
  return digits ? { scheme: /^7\d{9}$/.test(digits) ? '700' : 'CRN', no: digits } : undefined;
};
/** The company, as every one of its tax documents names it. */
export const sellerOf = (co: Company): Party => ({
  name: co.name.trim(),
  vatNo: co.vatNo,
  id: register(co.crNo),
  address: address(co),
});
function buyer(c: Customer, kind: Invoice['kind']): Party | undefined {
  if (kind === 'simplified') return c.id === WALK_IN ? undefined : { name: c.name.trim() };
  return { name: c.name.trim(), vatNo: c.vatNo, id: register(c.crNo), address: address(c) };
}
/** The amounts of a row, rounded the way the electronic invoice has them. */
export const figures = ({ qty, price, discPct }: Pick<InvoiceLine, 'qty' | 'price' | 'discPct'>) => {
  const off = r2((qty * price * discPct) / 100),
    net = r2(r2(qty * price) - off),
    vat = r2(net * VAT);
  return { off, net, vat, total: r2(net + vat) };
};
const line = (db: DB, l: InvoiceLine): ELine => {
  const { off, net, vat } = figures(l);
  return { name: productMap(db).get(l.productId)?.name ?? l.productId, qty: l.qty, price: l.price, off, net, vat };
};

/** Whether the sales papers of these books are the company's tax invoices. The demo plays it. */
export const issuesTax = (db: DB) => db.mode === 'demo' || !!db.zatca;
/** Whether they go to the authority as well. */
export const sendsPapers = (db: DB) => db.mode === 'demo' || db.zatca?.stage === 'linked';
/** What is missing on a customer's card for the invoice that he would get now, or for a paper of the kind that is named. */
export const taxGaps = (db: DB, c: Customer | undefined, kind?: Invoice['kind']) => (db.zatca && c ? buyerGaps(c, kind) : []);

/** A sale or a return of goods, as the books have it. */
export type TaxDoc = Invoice | CreditNote;
export const isNote = (d: TaxDoc): d is CreditNote => 'invoiceId' in d;
export const taxDoc = (db: DB, id: string): TaxDoc | undefined =>
  db.invoices.find(i => i.id === id) ?? db.creditNotes.find(n => n.id === id);
/** The papers that wait for the authority, the older ones first. */
export const waitingDocs = (db: DB): TaxDoc[] => [
  ...db.invoices.filter(i => i.zatca.status === 'pending'),
  ...db.creditNotes.filter(n => n.zatca.status === 'pending'),
];
/** The invoice that a note belongs to. A note is of the same kind. */
export const saleOf = (db: DB, d: TaxDoc) => (isNote(d) ? db.invoices.find(i => i.id === d.invoiceId)! : d);
/** Refused by the authority and then taken back as a whole: the customer never had this invoice. The same for its note. */
export const voided = (db: DB, d: TaxDoc) => {
  const { status, error } = saleOf(db, d).zatca;
  return status === 'off' && !!error;
};
/** When a document was issued. Until the link to the authority that was the hour of the sale. */
export const issuedAt = (d: TaxDoc) => d.zatca.issued ?? `${d.date}T${isNote(d) ? '00:00' : d.time}`;

/** What the chain gives a document: its name for ever, its place and the hash of the one before it. */
export type Link = Pick<EInvoice, 'uuid' | 'icv' | 'pih'>;
/** The document as the authority wants it, out of the books. */
export function toEInvoice(db: DB, d: TaxDoc, link: Link): EInvoice {
  const sale = saleOf(db, d),
    co = db.company,
    [date, time] = issuedAt(d).split('T'),
    c = customerMap(db).get(d.customerId)!,
    gaps = [...companyGaps(co), ...buyerGaps(c, sale.kind)];
  if (gaps.length) throw new Error(`بيانات ناقصة: ${gaps.join('، ')}`);
  return {
    ...link,
    kind: sale.kind,
    type: isNote(d) ? 'credit' : 'invoice',
    no: d.id,
    date,
    time: `${time}:00`,
    supplied: sale.date,
    seller: sellerOf(co),
    buyer: buyer(c, sale.kind),
    pay: sale.payment,
    ...(isNote(d) ? { of: d.of || d.invoiceId, reason: d.reason } : {}),
    lines: d.lines.map(l => line(db, l)),
    net: d.net,
    vat: d.vat,
    total: d.total,
  };
}

/** Minutes that a customer is asked to wait for the approval of his invoice while the line to the authority is down. */
const PATIENCE = 5;
/** How many hours a paper has been on its way to the authority. */
export const hoursOnWay = ({ status, issued }: ZatcaInfo) =>
  status === 'pending' && issued ? hoursBetween(issued, rightNow()) : 0;
/** Nothing has come back for a paper that went out some minutes ago. */
export const unanswered = (z: ZatcaInfo) => hoursOnWay(z) * 60 >= PATIENCE;
/**
 * Whether the paper has to wait: a full tax invoice is one only once the authority has approved it. When it does not answer, the
 * goods and the paper go, and the approved one follows.
 */
export const heldBack = (kind: Invoice['kind'], z: ZatcaInfo) =>
  !!z.issued && kind === 'standard' && (z.status === 'rejected' || (z.status === 'pending' && !unanswered(z)));
