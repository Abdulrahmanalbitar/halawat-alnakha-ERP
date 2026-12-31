import type {
  DB,
  JLine,
  JournalEntry,
  SourceKind,
  Invoice,
  InvoiceLine,
  Voucher,
  Allocation,
  Batch,
  CreditNote,
  Bill,
  PayMethod,
  PartyType,
  Shipment,
  ShipCount,
  CostLine,
  CommissionRun,
  Product,
  Customer,
  ZatcaInfo,
  ZatcaLink,
} from './types';
import { r2, sumBy, pad } from '../lib/num';
import { addDays, yearOf, TODAY, diffDays, fmtDate, fmtMonth } from '../lib/dates';
import { demoHash, demoUuid, kindFor } from '../lib/zatca';

export const VAT = 0.15;
export const ACC = {
  cash: '1101',
  repCash: '1102',
  bankNcb: '1111',
  bankRajhi: '1112',
  cheques: '1115',
  mada: '1120',
  advSupplier: '1150',
  empAdv: '1160',
  vatIn: '1180',
  ar: '1210',
  inventory: '1301',
  transit: '1310',
  prepaid: '1401',
  vehicles: '1501',
  furniture: '1502',
  computers: '1503',
  accDep: '1509',
  custAdv: '2105',
  ap: '2110',
  vatOut: '2120',
  salaries: '2130',
  gosi: '2140',
  accrued: '2150',
  eosb: '2201',
  capital: '3101',
  retained: '3201',
  partner: '3301',
  sales: '4101',
  salesRet: '4102',
  salesDisc: '4103',
  otherInc: '4201',
  cogs: '5101',
  damage: '5102',
  wages: '5201',
  gosiExp: '5202',
  rent: '5210',
  fuel: '5220',
  maint: '5221',
  utilities: '5230',
  telecom: '5240',
  govFees: '5250',
  commission: '5260',
  bankFees: '5270',
  rounding: '5275',
  depreciation: '5280',
  misc: '5290',
  marketing: '5295',
} as const;

export const SYSTEM_USER = 'النظام';
/** Stands in for the shipment number on stock that was there before the system started. */
export const OPENING_REF = 'رصيد افتتاحي';

export function nextSeq(db: DB, key: string, date: string, prefix: string, width = 5) {
  const y = yearOf(date);
  const k = `${key}-${y}`;
  db.seq[k] = (db.seq[k] ?? 0) + 1;
  return `${prefix}-${y}-${pad(db.seq[k], width)}`;
}

export class PostingError extends Error {}

export function postJE(
  db: DB,
  e: { date: string; memo: string; source: { kind: SourceKind; ref?: string }; lines: JLine[]; user?: string; time?: string },
): JournalEntry {
  const lines = e.lines
    .map(l => ({ ...l, debit: r2(l.debit || 0), credit: r2(l.credit || 0) }))
    .filter(l => l.debit !== 0 || l.credit !== 0);
  const dr = sumBy(lines, l => l.debit),
    cr = sumBy(lines, l => l.credit);
  if (!lines.length) throw new PostingError('القيد بدون مبالغ');
  if (Math.abs(dr - cr) > 0.005) throw new PostingError(`القيد غير متوازن: مدين ${dr} دائن ${cr}`);
  for (const l of lines) {
    if (!db.accountIndex?.has(l.account)) throw new PostingError(`حساب غير معروف ${l.account}`);
  }
  const id = nextSeq(db, 'JE', e.date, 'JE', 6);
  const je: JournalEntry = {
    id,
    no: id,
    date: e.date,
    memo: e.memo,
    source: e.source,
    lines,
    status: 'posted',
    createdBy: e.user ?? SYSTEM_USER,
    createdAt: `${e.date}T${e.time ?? '09:00'}`,
  };
  db.journal.push(je);
  return je;
}

export function reverseJE(db: DB, jeId: string, date: string, reason: string, user = db.me.name) {
  const je = db.journal.find(j => j.id === jeId);
  if (!je) throw new PostingError('القيد غير موجود');
  if (je.status === 'reversed') throw new PostingError('القيد معكوس مسبقاً');
  const rev = postJE(db, {
    date,
    memo: `عكس القيد ${je.no}: ${reason}`,
    source: { kind: 'reversal', ref: je.id },
    user,
    lines: je.lines.map(l => ({ ...l, debit: l.credit, credit: l.debit })),
  });
  rev.reversalOf = je.id;
  je.status = 'reversed';
  je.reversedBy = rev.id;
  return rev;
}

// ---------- inventory ----------
/** Cartons of a batch that nobody waits for. What stands aside for an order leaves with that order only. */
export const freeOf = (b: Batch) => b.qty - (b.held ?? 0);
export const batchAvailable = (b: Batch) => b.status === 'available' && freeOf(b) > 0;
/** The earliest expiry a customer accepts: some, such as hypermarkets, refuse goods with too little of their shelf life left. */
export const minExpiry = (p: Product, c: Customer | undefined, date: string) =>
  c?.minShelfPct ? addDays(date, Math.ceil((p.shelfLifeMonths * 30.4 * c.minShelfPct) / 100)) : date;
/** First-expiry-first-out pick, from the batches that expire on or after `earliest`. */
export function pickFEFO(db: DB, productId: string, qty: number, onDate: string, earliest = onDate) {
  const cands = db.batches
    .filter(
      b =>
        b.productId === productId &&
        batchAvailable(b) &&
        b.expiryDate > onDate &&
        b.receivedDate <= onDate &&
        b.expiryDate >= earliest,
    )
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.receivedDate.localeCompare(b.receivedDate));
  const picks: { batch: Batch; qty: number }[] = [];
  let left = qty;
  for (const b of cands) {
    if (left <= 0) break;
    const q = Math.min(left, freeOf(b));
    picks.push({ batch: b, qty: q });
    left -= q;
  }
  return { picks, short: left };
}
export const stockOf = (db: DB, productId: string) =>
  db.batches.filter(b => b.productId === productId && b.status === 'available').reduce((s, b) => s + freeOf(b), 0);

// ---------- sales ----------
export function invoiceTotals(lines: InvoiceLine[]) {
  const subtotal = sumBy(lines, l => l.qty * l.price);
  const discount = sumBy(lines, l => r2((l.qty * l.price * l.discPct) / 100));
  const net = r2(subtotal - discount);
  const vat = r2(net * VAT);
  return { subtotal, discount, net, vat, total: r2(net + vat) };
}

/** The chain of invoice hashes that ZATCA asks for starts here, and skips invoices from before the system. */
const FIRST_HASH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';
function lastHash(db: DB) {
  for (let k = db.invoices.length - 1; k >= 0; k--) if (!db.invoices[k].opening) return db.invoices[k].zatca.hash;
  return FIRST_HASH;
}

/** The demo plays the answer of ZATCA. A company's paper says the truth: nothing is sent before the real connection is made. */
const zatcaAnswer = (db: DB, kind: Invoice['kind']) =>
  db.mode === 'company' ? 'off' : kind === 'standard' ? 'cleared' : 'reported';
const NO_CHAIN = { uuid: '', icv: 0, pih: '', hash: '' };
/** A new paper of a company that issues its tax invoices here. Its place in the chain and its seal come from the server. */
const taxPaper = (
  stage: ZatcaLink['stage'] | undefined,
  { date, time }: { date: string; time?: string },
): ZatcaInfo | undefined =>
  stage && { status: stage === 'phase1' ? 'issued' : 'pending', ...NO_CHAIN, issued: `${date}T${time}` };
/** Whether this paper is a tax invoice, and not a copy for the office. One that was refused is none until it is corrected. */
export const isTaxPaper = ({ status }: ZatcaInfo) => status !== 'off' && status !== 'rejected';

interface InvoiceInput {
  date: string;
  time: string;
  customerId: string;
  repId?: string;
  channel: Invoice['channel'];
  payment: Invoice['payment'];
  items: { productId: string; qty: number; price: number; discPct?: number; batchId?: string; promoId?: string }[];
  user?: string;
  note?: string;
  orderId?: string;
}
export function postInvoice(db: DB, inp: InvoiceInput): Invoice {
  const cust = db.customers.find(c => c.id === inp.customerId);
  if (!cust) throw new PostingError('العميل غير موجود');
  // plan every line first so a shortage on a later item never leaves stock half-deducted
  const reserved = new Map<string, number>();
  const plan: { batch: Batch; qty: number; item: InvoiceInput['items'][number] }[] = [];
  for (const it of inp.items) {
    const prod = db.products.find(p => p.id === it.productId);
    if (!prod) throw new PostingError('الصنف غير موجود');
    if (it.batchId) {
      const b = db.batches.find(x => x.id === it.batchId);
      if (!b || freeOf(b) - (reserved.get(b.id) ?? 0) < it.qty)
        throw new PostingError(`الكمية غير متوفرة في الدفعة ${b?.lot ?? ''}`);
      reserved.set(b.id, (reserved.get(b.id) ?? 0) + it.qty);
      plan.push({ batch: b, qty: it.qty, item: it });
      continue;
    }
    const earliest = minExpiry(prod, cust, inp.date);
    const cands = db.batches
      .filter(
        b =>
          b.productId === it.productId &&
          batchAvailable(b) &&
          b.expiryDate > inp.date &&
          b.receivedDate <= inp.date &&
          b.expiryDate >= earliest,
      )
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.receivedDate.localeCompare(b.receivedDate));
    let left = it.qty;
    for (const b of cands) {
      if (left <= 0) break;
      const free = freeOf(b) - (reserved.get(b.id) ?? 0);
      if (free <= 0) continue;
      const q = Math.min(left, free);
      reserved.set(b.id, (reserved.get(b.id) ?? 0) + q);
      plan.push({ batch: b, qty: q, item: it });
      left -= q;
    }
    if (left > 0) throw new PostingError(`الكمية غير كافية من ${prod.name} (ناقص ${left} كرتونة)`);
  }
  const lines: InvoiceLine[] = [];
  let cost = 0;
  for (const p of plan) {
    p.batch.qty -= p.qty;
    cost += p.qty * p.batch.unitCost;
    lines.push({
      productId: p.item.productId,
      batchId: p.batch.id,
      qty: p.qty,
      price: p.item.price,
      discPct: p.item.discPct ?? 0,
      ...(p.item.promoId ? { promoId: p.item.promoId } : {}),
    });
  }
  cost = r2(cost);
  const t = invoiceTotals(lines);
  const id = nextSeq(db, 'INV', inp.date, 'INV', 5);
  const kind: Invoice['kind'] = kindFor(cust);
  const zPrev = lastHash(db);
  const icv = (db.seq['ICV'] = (db.seq['ICV'] ?? 0) + 1);
  const hash = demoHash(`${id}|${t.total}|${zPrev}`);
  const inv: Invoice = {
    id,
    date: inp.date,
    time: inp.time,
    customerId: cust.id,
    repId: inp.repId,
    kind,
    channel: inp.channel,
    payment: inp.payment,
    lines,
    ...t,
    cost,
    dueDate: inp.payment === 'credit' ? addDays(inp.date, cust.termsDays) : inp.date,
    status: 'posted',
    note: inp.note,
    ...(inp.orderId ? { orderId: inp.orderId } : {}),
    zatca: taxPaper(db.zatca?.stage, inp) ?? {
      status: zatcaAnswer(db, kind),
      uuid: demoUuid(id),
      icv,
      pih: zPrev,
      hash,
      submittedAt: `${inp.date}T${inp.time}`,
    },
  };
  const debitAcc =
    inp.payment === 'credit'
      ? ACC.ar
      : inp.payment === 'mada'
        ? ACC.mada
        : inp.repId && inp.channel === 'van'
          ? ACC.repCash
          : ACC.cash;
  const party = inp.payment === 'credit' ? cust.id : debitAcc === ACC.repCash ? inp.repId : undefined;
  const je = postJE(db, {
    date: inp.date,
    time: inp.time,
    user: inp.user,
    memo: `فاتورة مبيعات ${id} - ${cust.name}`,
    source: { kind: inp.channel === 'pos' ? 'pos' : 'invoice', ref: id },
    lines: [
      { account: debitAcc, debit: t.total, credit: 0, party },
      ...(t.discount ? [{ account: ACC.salesDisc, debit: t.discount, credit: 0 }] : []),
      { account: ACC.sales, debit: 0, credit: t.subtotal },
      { account: ACC.vatOut, debit: 0, credit: t.vat },
      { account: ACC.cogs, debit: cost, credit: 0 },
      { account: ACC.inventory, debit: 0, credit: cost },
    ],
  });
  inv.jeId = je.id;
  db.invoices.push(inv);
  return inv;
}

/** Amount still owed on each credit invoice, after receipt allocations and credit notes. */
export function invoiceOutstanding(db: DB) {
  const paid = new Map<string, number>();
  for (const v of db.vouchers)
    if (v.status === 'posted' && v.kind === 'receipt')
      for (const a of v.allocations) paid.set(a.docId, (paid.get(a.docId) ?? 0) + a.amount);
  for (const c of db.creditNotes) paid.set(c.invoiceId, (paid.get(c.invoiceId) ?? 0) + c.applied);
  const out = new Map<string, number>();
  for (const i of db.invoices) {
    if (i.status !== 'posted') continue;
    const due = i.payment === 'credit' ? i.total : 0;
    out.set(i.id, r2(due - (paid.get(i.id) ?? 0)));
  }
  return out;
}
export function billOutstanding(db: DB) {
  const paid = new Map<string, number>();
  for (const v of db.vouchers)
    if (v.status === 'posted' && v.kind === 'payment')
      for (const a of v.allocations) paid.set(a.docId, (paid.get(a.docId) ?? 0) + a.amount);
  const out = new Map<string, number>();
  for (const b of db.bills) out.set(b.id, b.cancelled ? 0 : r2(b.amount + b.vat - (b.credited ?? 0) - (paid.get(b.id) ?? 0)));
  return out;
}

/** Oldest-first allocation of a receipt or payment across open documents. */
export function autoAllocate(
  open: { id: string; date: string; outstanding: number }[],
  amount: number,
): { allocations: Allocation[]; unallocated: number } {
  let left = r2(amount);
  const allocations: Allocation[] = [];
  for (const d of [...open].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    if (left <= 0) break;
    if (d.outstanding <= 0) continue;
    const a = r2(Math.min(left, d.outstanding));
    allocations.push({ docId: d.id, amount: a });
    left = r2(left - a);
  }
  return { allocations, unallocated: left };
}

export interface VoucherInput {
  kind: Voucher['kind'];
  date: string;
  partyType: PartyType;
  partyId: string;
  partyName: string;
  method: PayMethod;
  cashAccount: string;
  amount: number;
  currency?: 'SAR' | 'USD';
  rate?: number;
  allocations?: Allocation[];
  memo: string;
  ref?: string;
  chequeNo?: string;
  chequeBank?: string;
  chequeDue?: string;
  expenseAccount?: string;
  vatAmount?: number;
  /** The rep who took the money from a customer. His cash is on his account until he hands it over. */
  repId?: string;
  user?: string;
  time?: string;
}
/** The journal lines a voucher will post. The editor shows them live before saving. */
export function voucherLines(
  v: VoucherInput,
  amountSar: number,
  allocated: number,
): { cashAcc: string; lines: JLine[]; unallocated: number } {
  const rest = r2(amountSar - allocated);
  // A dollar payment can miss the bill by a few halalas once converted: that is rounding, not an advance.
  const rounding =
    v.kind === 'payment' && v.partyType === 'supplier' && v.currency === 'USD' && allocated > 0 && rest < 0.05 ? rest : 0;
  const unallocated = r2(rest - rounding);
  const cashAcc = v.method === 'cheque' && v.kind === 'receipt' ? ACC.cheques : v.cashAccount,
    holder = cashAcc === ACC.repCash ? (v.repId ?? v.partyId) : undefined;
  const lines: JLine[] = [];
  if (v.kind === 'receipt') {
    lines.push({ account: cashAcc, debit: amountSar, credit: 0, party: holder });
    if (v.partyType === 'customer') {
      if (allocated) lines.push({ account: ACC.ar, debit: 0, credit: allocated, party: v.partyId });
      if (unallocated) lines.push({ account: ACC.custAdv, debit: 0, credit: unallocated, party: v.partyId });
    } else if (v.partyType === 'rep') {
      lines.push({ account: ACC.repCash, debit: 0, credit: amountSar, party: v.partyId });
    } else if (v.partyType === 'employee') {
      lines.push({ account: ACC.empAdv, debit: 0, credit: amountSar, party: v.partyId });
    } else {
      lines.push({ account: v.expenseAccount ?? ACC.otherInc, debit: 0, credit: amountSar });
    }
  } else {
    if (v.partyType === 'supplier') {
      if (allocated) lines.push({ account: ACC.ap, debit: allocated, credit: 0, party: v.partyId });
      if (rounding) lines.push({ account: ACC.rounding, debit: rounding, credit: 0 });
      if (unallocated) lines.push({ account: ACC.advSupplier, debit: unallocated, credit: 0, party: v.partyId });
    } else if (v.partyType === 'employee') {
      lines.push({ account: v.expenseAccount ?? ACC.empAdv, debit: amountSar, credit: 0, party: v.partyId });
    } else if (v.partyType === 'customer') {
      lines.push({ account: ACC.custAdv, debit: amountSar, credit: 0, party: v.partyId });
    } else {
      const vat = r2(v.vatAmount ?? 0);
      lines.push({ account: v.expenseAccount ?? ACC.misc, debit: r2(amountSar - vat), credit: 0 });
      if (vat) lines.push({ account: ACC.vatIn, debit: vat, credit: 0 });
    }
    lines.push({ account: cashAcc, debit: 0, credit: amountSar, party: holder });
  }
  return { cashAcc, lines, unallocated };
}
export function postVoucher(db: DB, v: VoucherInput): Voucher {
  const currency = v.currency ?? 'SAR',
    rate = currency === 'USD' ? (v.rate ?? 3.75) : 1;
  const amountSar = r2(v.amount * rate);
  const allocations = (v.allocations ?? []).filter(a => a.amount > 0).map(a => ({ ...a, amount: r2(a.amount) }));
  const allocated = sumBy(allocations, a => a.amount);
  if (allocated - amountSar > 0.005) throw new PostingError('مجموع التوزيع أكبر من مبلغ السند');
  const id = nextSeq(db, v.kind === 'receipt' ? 'RV' : 'PV', v.date, v.kind === 'receipt' ? 'RV' : 'PV', 5);
  const { cashAcc, lines, unallocated } = voucherLines(v, amountSar, allocated);
  const je = postJE(db, {
    date: v.date,
    time: v.time,
    user: v.user,
    memo: `${v.kind === 'receipt' ? 'سند قبض' : 'سند صرف'} ${id} - ${v.partyName}${v.memo ? ' - ' + v.memo : ''}`,
    source: { kind: v.kind, ref: id },
    lines,
  });
  const vch: Voucher = {
    id,
    kind: v.kind,
    date: v.date,
    partyType: v.partyType,
    partyId: v.partyId,
    partyName: v.partyName,
    method: v.method,
    cashAccount: cashAcc,
    amount: r2(v.amount),
    currency,
    rate,
    amountSar,
    allocations,
    unallocated,
    memo: v.memo,
    ref: v.ref,
    chequeNo: v.chequeNo,
    chequeBank: v.chequeBank,
    chequeDue: v.chequeDue,
    chequeStatus: v.method === 'cheque' ? 'collecting' : undefined,
    expenseAccount: v.expenseAccount,
    vatAmount: v.vatAmount,
    status: 'posted',
    jeId: je.id,
    createdBy: v.user ?? db.me.name,
    createdAt: `${v.date}T${v.time ?? '10:00'}`,
    ...(v.repId ? { repId: v.repId } : {}),
  };
  db.vouchers.push(vch);
  return vch;
}
/** Takes a voucher back by a reversing entry. `bounced` says that the bank returned its cheque. */
export function cancelVoucher(db: DB, id: string, reason: string, date = TODAY, bounced = false) {
  const v = db.vouchers.find(x => x.id === id);
  if (!v || v.status !== 'posted') throw new PostingError('لا يمكن إلغاء هذا السند');
  // A cheque that reached the bank has a second entry. Both go, or the bank would keep money that came back out of it.
  if (v.chequeStatus === 'cleared') {
    const paid = db.journal.find(j => j.status === 'posted' && j.source.kind === 'adjustment' && j.source.ref === v.id);
    if (paid) reverseJE(db, paid.id, date, reason);
  }
  for (const a of v.allocations) if (a.jeId) reverseJE(db, a.jeId, date, reason);
  if (v.jeId) reverseJE(db, v.jeId, date, reason);
  v.status = 'cancelled';
  v.cancelReason = reason;
  if (v.chequeStatus) v.chequeStatus = bounced ? 'bounced' : undefined;
}
export function clearCheque(db: DB, id: string, date: string, bank = ACC.bankNcb) {
  const v = db.vouchers.find(x => x.id === id);
  // A cheque the company wrote left its bank account with the voucher itself
  if (!v || v.kind !== 'receipt' || v.chequeStatus !== 'collecting') throw new PostingError('الشيك ليس تحت التحصيل');
  postJE(db, {
    date,
    memo: `تحصيل الشيك ${v.chequeNo} - ${v.partyName}`,
    source: { kind: 'adjustment', ref: v.id },
    lines: [
      { account: bank, debit: v.amountSar, credit: 0 },
      { account: ACC.cheques, debit: 0, credit: v.amountSar },
    ],
  });
  v.chequeStatus = 'cleared';
}

/** Payments to a supplier that no bill has used up yet, oldest first. */
export const openAdvances = (db: DB, supplierId: string) =>
  db.vouchers.filter(
    v =>
      v.kind === 'payment' &&
      v.status === 'posted' &&
      v.partyType === 'supplier' &&
      v.partyId === supplierId &&
      v.unallocated > 0,
  );
/** Takes money that a supplier was paid ahead of time off one of his bills. */
export function applyAdvance(db: DB, billId: string, amount: number, date = TODAY, user = db.me.name) {
  const bill = db.bills.find(b => b.id === billId);
  if (!bill) throw new PostingError('الفاتورة غير موجودة');
  const have = openAdvances(db, bill.supplierId);
  if (amount - sumBy(have, v => v.unallocated) > 0.005) throw new PostingError('الدفعات المقدمة لهذا المورد أقل من المبلغ');
  if (amount - (billOutstanding(db).get(billId) ?? 0) > 0.005) throw new PostingError('المبلغ أكبر من المتبقي على الفاتورة');
  let left = r2(amount);
  for (const v of have) {
    if (left <= 0) break;
    const a = r2(Math.min(left, v.unallocated));
    const je = postJE(db, {
      // The bill of a departure that is entered late can be older than the payment: no money is used before it was paid
      date: date > v.date ? date : v.date,
      user,
      memo: `خصم الدفعة المقدمة ${v.id} من فاتورة ${bill.ref || bill.id}`,
      source: { kind: 'adjustment', ref: v.id },
      lines: [
        { account: ACC.ap, debit: a, credit: 0, party: bill.supplierId },
        { account: ACC.advSupplier, debit: 0, credit: a, party: bill.supplierId },
      ],
    });
    v.allocations.push({ docId: billId, amount: a, jeId: je.id });
    v.unallocated = r2(v.unallocated - a);
    left = r2(left - a);
  }
}
/** Takes a supplier's bill back by a reversing entry. Money that was paid ahead of it is his advance again. */
export function cancelBill(db: DB, id: string, reason: string, date = TODAY) {
  const b = db.bills.find(x => x.id === id);
  if (!b || b.cancelled) throw new PostingError('لا يمكن إلغاء هذه الفاتورة');
  if (b.credited) throw new PostingError(`خُصم من فاتورة ${b.ref || b.id} بدل نقص أو تلف، فلا يمكن إلغاؤها`);
  const on = db.vouchers.filter(v => v.status === 'posted' && v.kind === 'payment' && v.allocations.some(a => a.docId === id)),
    paid = on.find(v => v.allocations.some(a => a.docId === id && !a.jeId));
  if (paid) throw new PostingError(`فاتورة ${b.ref || b.id} مدفوعة بالسند ${paid.id}، ألغِ السند أولاً`);
  for (const v of on) {
    for (const a of v.allocations.filter(x => x.docId === id)) {
      reverseJE(db, a.jeId!, date, reason);
      v.unallocated = r2(v.unallocated + a.amount);
    }
    v.allocations = v.allocations.filter(a => a.docId !== id);
  }
  if (b.jeId) reverseJE(db, b.jeId, date, reason);
  b.cancelled = date;
  b.cancelReason = reason;
}

export function postBill(db: DB, b: Omit<Bill, 'id' | 'jeId'> & { debitAccount: string; user?: string }): Bill {
  const id = nextSeq(db, 'BILL', b.date, 'BL', 5);
  const je = postJE(db, {
    date: b.date,
    user: b.user,
    memo: `فاتورة مورد ${b.ref} - ${b.desc}`,
    source: { kind: 'shipment', ref: b.shipmentId ?? id },
    lines: [
      { account: b.debitAccount, debit: b.amount, credit: 0 },
      ...(b.vat ? [{ account: ACC.vatIn, debit: b.vat, credit: 0 }] : []),
      { account: ACC.ap, debit: 0, credit: r2(b.amount + b.vat), party: b.supplierId },
    ],
  });
  const bill: Bill = {
    id,
    supplierId: b.supplierId,
    date: b.date,
    dueDate: b.dueDate,
    ref: b.ref,
    desc: b.desc,
    amount: b.amount,
    vat: b.vat,
    currency: b.currency,
    amountFx: b.amountFx,
    shipmentId: b.shipmentId,
    jeId: je.id,
    ...(b.importVat ? { importVat: true } : {}),
  };
  db.bills.push(bill);
  return bill;
}

export function postCreditNote(
  db: DB,
  inp: {
    date: string;
    invoiceId: string;
    lines: { batchId: string; qty: number }[];
    reason: string;
    restock: boolean;
    /** Number of the invoice in the program that it was issued with, when that was not this one. */
    of?: string;
    user?: string;
    time?: string;
  },
): CreditNote {
  const inv = db.invoices.find(i => i.id === inp.invoiceId)!;
  const lines: InvoiceLine[] = inp.lines.map(l => {
    const il = inv.lines.find(x => x.batchId === l.batchId)!;
    return { ...il, qty: l.qty };
  });
  const t = invoiceTotals(lines);
  let cost = 0;
  for (const l of lines) {
    const b = db.batches.find(x => x.id === l.batchId)!;
    cost += l.qty * b.unitCost;
    if (inp.restock) b.qty += l.qty;
  }
  cost = r2(cost);
  const id = nextSeq(db, 'CN', inp.date, 'CN', 5);
  const prev = lastHash(db);
  const credit = inv.payment === 'credit';
  const applied = credit ? r2(Math.min(t.total, Math.max(0, invoiceOutstanding(db).get(inv.id) ?? 0))) : 0;
  const je = postJE(db, {
    date: inp.date,
    user: inp.user,
    memo: `إشعار دائن ${id} على ${inv.id}: ${inp.reason}`,
    source: { kind: 'return', ref: id },
    lines: [
      { account: ACC.salesRet, debit: t.net, credit: 0 },
      { account: ACC.vatOut, debit: t.vat, credit: 0 },
      ...(credit
        ? [
            { account: ACC.ar, debit: 0, credit: applied, party: inv.customerId },
            { account: ACC.custAdv, debit: 0, credit: r2(t.total - applied), party: inv.customerId },
          ]
        : [{ account: ACC.cash, debit: 0, credit: t.total }]),
      ...(inp.restock
        ? [
            { account: ACC.inventory, debit: cost, credit: 0 },
            { account: ACC.cogs, debit: 0, credit: cost },
          ]
        : []),
    ],
  });
  // A note goes where its invoice went. An invoice that was refused is taken back as a whole, and nobody has to be told
  const official = isTaxPaper(inv.zatca) || !!inp.of,
    // A tax invoice from here gets its tax note from here, also after the company went back to another program
    stage = db.zatca?.stage ?? (inv.zatca.status === 'issued' ? 'phase1' : undefined);
  if (db.zatca && inv.zatca.status === 'rejected') inv.zatca.status = 'off';
  const cn: CreditNote = {
    id,
    date: inp.date,
    invoiceId: inv.id,
    customerId: inv.customerId,
    lines,
    net: t.net,
    vat: t.vat,
    total: t.total,
    applied,
    reason: inp.reason,
    restock: inp.restock,
    jeId: je.id,
    ...(inp.of ? { of: inp.of } : {}),
    zatca: stage
      ? (official && taxPaper(stage, inp)) || { status: 'off', ...NO_CHAIN }
      : {
          status: zatcaAnswer(db, inv.kind),
          uuid: demoUuid(id),
          icv: (db.seq['ICV'] = (db.seq['ICV'] ?? 0) + 1),
          pih: prev,
          hash: demoHash(id + prev),
        },
  };
  db.creditNotes.push(cn);
  return cn;
}

export function disposeBatch(db: DB, batchId: string, qty: number, reason: string, date = TODAY, user = db.me.name) {
  const b = db.batches.find(x => x.id === batchId);
  if (!b || b.qty < qty) throw new PostingError('الكمية غير متوفرة');
  const value = r2(qty * b.unitCost);
  b.qty -= qty;
  if (b.qty === 0) b.status = 'disposed';
  postJE(db, {
    date,
    user,
    memo: `إتلاف ${qty} كرتونة من الدفعة ${b.lot}: ${reason}`,
    source: { kind: 'disposal', ref: b.id },
    lines: [
      { account: ACC.damage, debit: value, credit: 0 },
      { account: ACC.inventory, debit: 0, credit: value },
    ],
  });
  db.moves.push({
    id: nextSeq(db, 'MV', date, 'MV', 6),
    date,
    kind: 'dispose',
    productId: b.productId,
    batchId: b.id,
    qty: -qty,
    ref: reason,
    user,
  });
  return value;
}

// ---------- landed cost ----------
export interface LandedRow {
  productId: string;
  cartons: number;
  valueSar: number;
  weight: number;
  alloc: number;
  unitCost: number;
  share: Record<string, number>;
}
type Basis = CostLine['basis'];
interface Weights {
  value: number;
  weight: number;
  carton: number;
}
/** The part of a cost that each row bears. A basis that some rows have no figure for falls back on one that all of them have. */
function shares(rows: Weights[], basis: Basis): number[] {
  const by = (k: keyof Weights) => {
      const t = rows.reduce((s, r) => s + r[k], 0);
      return t > 0 ? rows.map(r => r[k] / t) : undefined;
    },
    known = basis === 'weight' && rows.some(r => r.weight <= 0) ? 'value' : basis;
  return (known === 'none' ? undefined : by(known)) ?? by('value') ?? by('carton') ?? rows.map(() => 0);
}
export const inSar = (c: CostLine, rate: number) => (c.currency === 'USD' ? r2(c.amount * rate) : c.amount);
/** Spreads every shipment cost over its products: value-based costs by goods value, freight by weight, fixed fees by carton. */
export function landedCost(db: DB, sh: Shipment, basisOverride?: 'value' | 'weight' | 'carton') {
  const byProd = new Map<string, { cartons: number; usd: number }>();
  for (const p of sh.pallets) {
    const x = byProd.get(p.productId) ?? { cartons: 0, usd: 0 };
    x.cartons += p.cartons;
    x.usd += p.cartons * (p.priceUsd ?? db.products.find(y => y.id === p.productId)!.costUsd);
    byProd.set(p.productId, x);
  }
  const rows: LandedRow[] = [...byProd.entries()].map(([productId, { cartons, usd }]) => {
    const valueSar = r2(usd * sh.rate);
    return {
      productId,
      cartons,
      valueSar,
      weight: cartons * db.products.find(p => p.id === productId)!.cartonKg,
      alloc: valueSar,
      unitCost: 0,
      share: { goods: valueSar } as Record<string, number>,
    };
  });
  const of = rows.map(r => ({ value: r.valueSar, weight: r.weight, carton: r.cartons }));
  for (const c of sh.costs) {
    const amt = inSar(c, sh.rate),
      part = shares(of, basisOverride ?? (c.basis === 'none' ? 'value' : c.basis));
    rows.forEach((r, i) => {
      r.share[c.key] = r2((r.share[c.key] ?? 0) + amt * part[i]);
      r.alloc += amt * part[i];
    });
  }
  for (const r of rows) {
    r.alloc = r2(r.alloc);
    r.unitCost = r2(r.alloc / r.cartons);
  }
  const goodsSar = sumBy(rows, r => r.valueSar),
    total = r2(goodsSar + sumBy(sh.costs, c => inSar(c, sh.rate)));
  return {
    rows,
    total,
    importVat: sumBy(sh.costs, c => c.vatRecoverable ?? 0),
    goodsSar,
    extras: r2(total - goodsSar),
    uplift: goodsSar ? total / goodsSar - 1 : 0,
  };
}

const ZONE_BY_ICON: Record<string, string> = {
  lollipop: 'A',
  toffee: 'A',
  mint: 'A',
  candy: 'A',
  chocolate: 'B',
  wafer: 'B',
  gummy: 'C',
  marshmallow: 'C',
  gum: 'C',
  cotton: 'C',
  dragee: 'B',
  biscuit: 'D',
  delight: 'D',
  halawa: 'D',
};
/** Put-away: each product family has its zone (chocolate stays in the cooled one), then the next slot in that zone. */
function nextLocation(db: DB, productId: string) {
  const zone = ZONE_BY_ICON[db.products.find(p => p.id === productId)!.icon] ?? 'A';
  const n = (db.seq[`LOC-${zone}`] = (db.seq[`LOC-${zone}`] ?? 0) + 1) - 1;
  const slot = (n * 7) % 48;
  return `${zone}-${pad((slot % 12) + 1, 2)}-${Math.floor(slot / 12) + 1}`;
}
/** What the books still hold as goods in transit for one shipment. */
export const inTransit = (db: DB, shipmentId: string) =>
  sumBy(
    db.journal
      .filter(j => j.source.ref === shipmentId && j.status !== 'reversed')
      .flatMap(j => j.lines.filter(l => l.account === ACC.transit)),
    l => l.debit - l.credit,
  );
/** The load as it was written, for a truck that arrived with everything on it. */
const asLoaded = (sh: Shipment, unit: Map<string, number>): ShipCount['lines'] => {
  const m = new Map<string, ShipCount['lines'][number]>();
  for (const p of sh.pallets) {
    const key = `${p.productId}|${p.lot}|${p.expiryDate}`,
      x = m.get(key);
    if (x) x.cartons += p.cartons;
    else
      m.set(key, {
        productId: p.productId,
        lot: p.lot,
        expiryDate: p.expiryDate,
        productionDate: p.productionDate,
        cartons: p.cartons,
        lost: 0,
        unitCost: unit.get(p.productId)!,
      });
  }
  return [...m.values()];
};
/**
 * Moves the goods of a truck from "in transit" to the shelves at their landed cost. With a count, only what was counted goes in,
 * and what was lost becomes an expense, except for the part that a supplier or the carrier bears.
 */
export function receiveShipment(db: DB, shipmentId: string, date: string, user = SYSTEM_USER, count?: ShipCount) {
  const sh = db.shipments.find(s => s.id === shipmentId);
  if (!sh || sh.deliveredDate) throw new PostingError('الشحنة غير موجودة أو استُلمت من قبل');
  const lines =
    count?.lines.filter(l => l.cartons > 0) ?? asLoaded(sh, new Map(landedCost(db, sh).rows.map(r => [r.productId, r.unitCost])));
  for (const l of lines) {
    const p = db.products.find(x => x.id === l.productId);
    if (!p) throw new PostingError('الصنف غير موجود');
    if (!l.expiryDate) throw new PostingError(`تاريخ صلاحية ${p.name} ناقص`);
    if (count && l.expiryDate <= date) throw new PostingError(`صلاحية ${p.name} منتهية في ${fmtDate(l.expiryDate)}`);
  }
  const value = sumBy(lines, l => l.cartons * l.unitCost),
    loss = r2(count?.loss ?? 0),
    claim = r2(count?.claim?.amount ?? 0),
    bill = db.bills.find(b => b.id === count?.claim?.billId);
  if (claim && (!bill || claim - (billOutstanding(db).get(bill.id) ?? 0) > 0.005))
    throw new PostingError('التعويض أكبر من المتبقي على الفاتورة');
  if (claim - loss > 0.005) throw new PostingError('التعويض أكبر من قيمة النقص');
  // Unit costs are rounded to the halala, so the bills and the stock can differ by a few riyals: close that here.
  const rest = r2(inTransit(db, sh.id) - value - loss),
    small = Math.abs(rest) <= sumBy(sh.pallets, p => p.cartons) * 0.01;
  if (count && !small) throw new PostingError(`قيمة الاستلام لا تطابق حساب الشحنة، الفرق ${rest.toLocaleString('en-US')} ر.س`);
  const rounding = small ? rest : 0,
    out = r2(value + loss + rounding);
  if (value || out)
    postJE(db, {
      date,
      user,
      memo: `استلام الشحنة ${sh.id} في المستودع بالتكلفة الواصلة`,
      source: { kind: 'shipment', ref: sh.id },
      lines: [
        { account: ACC.inventory, debit: value, credit: 0 },
        ...(claim ? [{ account: ACC.ap, debit: claim, credit: 0, party: bill!.supplierId }] : []),
        ...(loss - claim > 0 ? [{ account: ACC.damage, debit: r2(loss - claim), credit: 0 }] : []),
        ...(rounding ? [{ account: ACC.rounding, debit: Math.max(rounding, 0), credit: Math.max(-rounding, 0) }] : []),
        { account: ACC.transit, debit: 0, credit: out },
      ],
    });
  if (bill && claim) bill.credited = r2((bill.credited ?? 0) + claim);
  const code = db.mode === 'company' ? sh.id.slice(-6).replace('-', '') : sh.id.slice(-3);
  lines.forEach((l, i) => {
    const p = db.products.find(x => x.id === l.productId)!,
      // Without a count a batch has the number of its first pallet
      n = count ? i : sh.pallets.findIndex(x => x.productId === l.productId && x.lot === l.lot);
    db.batches.push({
      id: `B-${code}-${pad(n + 1, 2)}`,
      productId: p.id,
      lot: l.lot || `SH${code}-${pad(n + 1, 2)}`,
      shipmentId: sh.id,
      productionDate: l.productionDate || producedFrom(p, l.expiryDate),
      ...(l.productionDate ? {} : { productionUnknown: true }),
      expiryDate: l.expiryDate,
      receivedDate: date,
      qtyReceived: l.cartons,
      qty: l.cartons,
      unitCost: l.unitCost,
      warehouseId: db.warehouses[0].id,
      location: nextLocation(db, p.id),
      status: 'available',
    });
  });
  Object.assign(sh, { status: 'delivered', deliveredDate: date, cur: sh.stages.length - 1, progress: 1, count });
  // The demo's trucks report every stop. Anywhere else a stop that nobody wrote down stays without a time.
  if (sh.feed) sh.stages.forEach(s => (s.actual ||= s.planned));
  return value;
}
/**
 * A cost that is added or taken back after the goods are on the shelves. What is left of each batch carries its part, and the part
 * of what has been sold goes to the cost of sales.
 */
export function spreadLate(
  db: DB,
  sh: Shipment,
  cost: Pick<CostLine, 'label' | 'basis'>,
  amount: number,
  date: string,
  user: string,
) {
  const list = db.batches.filter(b => b.shipmentId === sh.id),
    part = shares(
      list.map(b => ({
        value: b.qtyReceived * b.unitCost,
        weight: b.qtyReceived * db.products.find(p => p.id === b.productId)!.cartonKg,
        carton: b.qtyReceived,
      })),
      cost.basis,
    );
  let kept = 0;
  list.forEach((b, i) => {
    const unit = Math.max(0, r2(b.unitCost + (amount * part[i]) / b.qtyReceived));
    kept += b.qty * (unit - b.unitCost);
    b.unitCost = unit;
  });
  kept = r2(kept);
  const rest = r2(amount - kept),
    away = !list.length || list.some(b => b.qty < b.qtyReceived);
  const side = (account: string, v: number) => ({ account, debit: Math.max(v, 0), credit: Math.max(-v, 0) });
  postJE(db, {
    date,
    user,
    memo: `${amount < 0 ? 'استبعاد' : 'توزيع'} ${cost.label} على بضاعة الشحنة ${sh.id} بعد استلامها`,
    source: { kind: 'shipment', ref: sh.id },
    lines: [side(ACC.inventory, kept), side(away ? ACC.cogs : ACC.rounding, rest), side(ACC.transit, -amount)],
  });
}

// ---------- stock that does not come on one of our shipments ----------
export interface StockLine {
  productId: string;
  qty: number;
  unitCost: number;
  expiryDate: string;
  productionDate?: string;
  lot?: string;
}
/** Checks every line before anything is written: a batch never enters the warehouse without a valid expiry date. */
function checkStock(db: DB, lines: StockLine[], date: string) {
  if (!lines.length) throw new PostingError('لا توجد أصناف');
  for (const l of lines) {
    const p = db.products.find(x => x.id === l.productId);
    if (!p) throw new PostingError('الصنف غير موجود');
    if (!(l.qty > 0) || !Number.isInteger(l.qty)) throw new PostingError(`كمية ${p.name} غير صحيحة`);
    if (!(l.unitCost > 0)) throw new PostingError(`تكلفة ${p.name} ناقصة`);
    if (!l.expiryDate) throw new PostingError(`تاريخ صلاحية ${p.name} ناقص`);
    if (l.expiryDate <= date) throw new PostingError(`صلاحية ${p.name} منتهية في ${fmtDate(l.expiryDate)}`);
  }
}
/** The production date that fits the shelf life, for goods that came without one. */
export const producedFrom = (p: Product, expiry: string) => addDays(expiry, -Math.round(p.shelfLifeMonths * 30.4));
function addBatches(db: DB, lines: StockLine[], ref: string, date: string) {
  for (const l of lines) {
    const p = db.products.find(x => x.id === l.productId)!,
      n = (db.seq['BATCH'] = (db.seq['BATCH'] ?? 0) + 1);
    db.batches.push({
      id: `B-IN-${pad(n, 4)}`,
      productId: p.id,
      lot: l.lot || `${ref === OPENING_REF ? 'OP' : 'IN'}${date.slice(2, 4)}${date.slice(5, 7)}-${pad(n, 3)}`,
      shipmentId: ref,
      productionDate: l.productionDate || producedFrom(p, l.expiryDate),
      ...(l.productionDate ? {} : { productionUnknown: true }),
      expiryDate: l.expiryDate,
      receivedDate: date,
      qtyReceived: l.qty,
      qty: l.qty,
      unitCost: r2(l.unitCost),
      warehouseId: db.warehouses[0].id,
      location: nextLocation(db, p.id),
      status: 'available',
    });
  }
}
const stockValue = (lines: StockLine[]) => sumBy(lines, l => l.qty * r2(l.unitCost));
/** Goods already on the shelves when the system starts, against the owners' capital. */
export function openStock(db: DB, lines: StockLine[], date = TODAY, user = db.me.name) {
  checkStock(db, lines, date);
  const value = stockValue(lines);
  postJE(db, {
    date,
    user,
    memo: 'رصيد أول المدة للمخزون',
    source: { kind: 'opening', ref: 'المخزون' },
    lines: [
      { account: ACC.inventory, debit: value, credit: 0 },
      { account: ACC.capital, debit: 0, credit: value },
    ],
  });
  addBatches(db, lines, OPENING_REF, date);
  return value;
}
export interface OpenDue {
  id: string;
  customerId: string;
  date: string;
  dueDate: string;
  amount: number;
  note?: string;
}
/** What customers still owed when the system started: one open item for each old invoice, so receipts and reminders work on it. */
export function openReceivables(db: DB, dues: OpenDue[], date = TODAY, user = db.me.name) {
  const seen = new Set(db.invoices.map(i => i.id));
  for (const d of dues) {
    if (!db.customers.some(c => c.id === d.customerId)) throw new PostingError(`عميل الفاتورة ${d.id} غير موجود`);
    if (!(d.amount > 0)) throw new PostingError(`رصيد الفاتورة ${d.id} غير صحيح`);
    if (seen.has(d.id)) throw new PostingError(`رقم الفاتورة ${d.id} مكرر`);
    seen.add(d.id);
  }
  const value = sumBy(dues, d => r2(d.amount));
  const je = postJE(db, {
    date,
    user,
    memo: 'أرصدة العملاء أول المدة',
    source: { kind: 'opening', ref: 'العملاء' },
    lines: [
      ...dues.map(d => ({ account: ACC.ar, debit: r2(d.amount), credit: 0, party: d.customerId, note: d.id })),
      { account: ACC.capital, debit: 0, credit: value },
    ],
  });
  // Older than anything the system issued, so they go to the front of the list
  db.invoices.unshift(
    ...dues.map((d): Invoice => ({
      id: d.id,
      date: d.date,
      time: '00:00',
      customerId: d.customerId,
      kind: 'standard',
      channel: 'warehouse',
      payment: 'credit',
      lines: [],
      subtotal: 0,
      discount: 0,
      net: 0,
      vat: 0,
      total: r2(d.amount),
      cost: 0,
      dueDate: d.dueDate,
      status: 'posted',
      zatca: { status: 'off', uuid: '', icv: 0, pih: '', hash: '' },
      jeId: je.id,
      note: d.note,
      opening: true,
    })),
  );
  return value;
}
/** Goods bought from a supplier without a shipment file: the bill and the batches in one step. */
export function receiveGoods(
  db: DB,
  inp: { supplierId: string; ref: string; date: string; dueDate: string; vat: number; lines: StockLine[]; user?: string },
) {
  if (!db.suppliers.some(x => x.id === inp.supplierId)) throw new PostingError('المورد غير موجود');
  checkStock(db, inp.lines, inp.date);
  const amount = stockValue(inp.lines);
  const bill = postBill(db, {
    supplierId: inp.supplierId,
    date: inp.date,
    dueDate: inp.dueDate,
    ref: inp.ref,
    desc: 'بضاعة واردة للمستودع',
    amount,
    vat: r2(inp.vat),
    currency: 'SAR',
    amountFx: amount,
    debitAccount: ACC.inventory,
    user: inp.user,
  });
  addBatches(db, inp.lines, bill.id, inp.date);
  // an item that had no factory yet now has one
  for (const l of inp.lines) db.products.find(x => x.id === l.productId)!.supplierId ||= inp.supplierId;
  return bill;
}

// ---------- commissions ----------
/** Books a month of commissions as an expense that is still owed, one credit line per rep. */
export function postCommission(
  db: DB,
  inp: {
    month: string;
    date: string;
    base: CommissionRun['base'];
    lines: { repId: string; amount: number; pct: number }[];
    user?: string;
  },
): CommissionRun {
  if (db.commissions.some(r => r.month === inp.month)) throw new PostingError(`عمولات ${fmtMonth(inp.month)} معتمدة من قبل`);
  const lines = inp.lines.map(l => ({ ...l, commission: r2((l.amount * l.pct) / 100) })).filter(l => l.commission > 0);
  if (!lines.length) throw new PostingError('لا توجد عمولات مستحقة في هذا الشهر');
  const total = sumBy(lines, l => l.commission);
  const je = postJE(db, {
    date: inp.date,
    user: inp.user,
    memo: `عمولات المناديب عن ${fmtMonth(inp.month)}`,
    source: { kind: 'commission', ref: inp.month },
    lines: [
      { account: ACC.commission, debit: total, credit: 0 },
      ...lines.map(l => ({ account: ACC.accrued, debit: 0, credit: l.commission, party: l.repId })),
    ],
  });
  const run: CommissionRun = { month: inp.month, base: inp.base, lines, total, status: 'approved', jeId: je.id };
  db.commissions.push(run);
  return run;
}
export function payCommission(db: DB, month: string, date = TODAY, bank: string = ACC.bankNcb, user = db.me.name) {
  const run = db.commissions.find(r => r.month === month);
  if (!run || run.status !== 'approved') throw new PostingError('لا توجد عمولات معتمدة بانتظار الصرف لهذا الشهر');
  const je = postJE(db, {
    date,
    user,
    memo: `صرف عمولات المناديب عن ${fmtMonth(month)}`,
    source: { kind: 'commission', ref: month },
    lines: [
      ...run.lines.map(l => ({ account: ACC.accrued, debit: l.commission, credit: 0, party: l.repId })),
      { account: bank, debit: 0, credit: run.total },
    ],
  });
  run.status = 'paid';
  return je;
}

// ---------- ledger ----------
export interface Bal {
  debit: number;
  credit: number;
}
export function ledgerTotals(db: DB, opts: { from?: string; to?: string } = {}) {
  const m = new Map<string, Bal>();
  for (const je of db.journal) {
    if (opts.from && je.date < opts.from) continue;
    if (opts.to && je.date > opts.to) continue;
    for (const l of je.lines) {
      let b = m.get(l.account);
      if (!b) m.set(l.account, (b = { debit: 0, credit: 0 }));
      b.debit += l.debit;
      b.credit += l.credit;
    }
  }
  return m;
}
export function partyBalances(db: DB, account: string, to?: string) {
  const m = new Map<string, number>();
  for (const je of db.journal) {
    if (to && je.date > to) continue;
    for (const l of je.lines)
      if (l.account === account && l.party) m.set(l.party, r2((m.get(l.party) ?? 0) + l.debit - l.credit));
  }
  return m;
}
export const isDebitNature = (type: string) => type === 'asset' || type === 'expense';

export function agingBuckets(db: DB, customerId?: string) {
  const out = invoiceOutstanding(db);
  const b = { current: 0, d30: 0, d60: 0, d90: 0, d90p: 0 };
  for (const i of db.invoices) {
    if (customerId && i.customerId !== customerId) continue;
    const o = out.get(i.id) ?? 0;
    if (o <= 0.005) continue;
    const late = diffDays(TODAY, i.dueDate);
    if (late <= 0) b.current += o;
    else if (late <= 30) b.d30 += o;
    else if (late <= 60) b.d60 += o;
    else if (late <= 90) b.d90 += o;
    else b.d90p += o;
  }
  return {
    current: r2(b.current),
    d30: r2(b.d30),
    d60: r2(b.d60),
    d90: r2(b.d90),
    d90p: r2(b.d90p),
    total: r2(b.current + b.d30 + b.d60 + b.d90 + b.d90p),
  };
}
