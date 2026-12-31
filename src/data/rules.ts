import type {
  Allocation,
  BatchStatus,
  Branch,
  Company,
  ComplianceDoc,
  Customer,
  DB,
  Employee,
  Invoice,
  Lead,
  LeaveRequest,
  OrderLine,
  Picked,
  PlanTask,
  POStatus,
  Promotion,
  PurchaseOrder,
  Rep,
  SalesPlan,
  Vehicle,
  Visit,
} from './types';
import type { Collected, Stop } from './fieldOps';
import type { CostEntry, Departure, Move, ShipDraft } from './shipOps';
import { ACC, VAT, freeOf, invoiceTotals, isTaxPaper, minExpiry, type StockLine, type VoucherInput } from './engine';
import { STOP_KEYS } from './geo/places';
import { itemsOf, type OrderDraft, type QuoteDraft } from './orderOps';
import type { Now } from './opsKit';
import { bankAccounts, isBank, isOtherIncome, moneyAccounts } from '../lib/accounts';
import { WALK_IN } from '../lib/customers';
import { diffDays, fmtDate, fmtMonth, monthKey } from '../lib/dates';
import { PLACE, buyerGaps, companyGaps, isNote, oddPiece, oddPrice, saleOf, taxDoc } from '../lib/einvoice/paper';
import { money } from '../lib/format';
import { r2, sumBy } from '../lib/num';
import { orderReady } from '../lib/orders';
import { payLine } from '../lib/payroll';
import { commissionLines, isOpenLead, tookOrder } from '../lib/plan';
import { accountMap, balances, billsOut, custBalances, outstanding, repCash, returnable } from '../lib/selectors';
import { PAPERS, hoursBetween } from '../lib/shipments';
import { billForms, claimBills, freeOrders, toDeparture } from '../lib/shipForm';
import { isValidVatNo } from '../lib/zatca';

/**
 * Whether an entry fits the books: the return of goods that were sold, a payment out of an account that holds the money. The forms
 * ask the same before their button works. This is for the entry itself, because someone else may have changed the books in the
 * meantime, or written the entry by hand. The rules stand in front of the operations and never in them: an entry that is in a log
 * was right on its day, and it has to give the same result in every later version.
 */
type Rule = (db: DB, p: any, now: Now) => void;

/** Refuses the entry, with the reason in the words of the person who sent it. */
function must(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why);
}
/** What this person saw is not what is in the books now. */
const STALE = 'تغيّرت البيانات قبل الحفظ. راجعها وحاول مرة أخرى';
function known<T extends { id: string }>(list: T[], id: string | undefined, what: string): T {
  const x = list.find(y => y.id === id);
  must(x, what);
  return x;
}
/** Empty, or one of the list. */
const maybe = (list: { id: string }[], id: string | undefined, what: string) => id && known(list, id, what);
/** Saving a record: a new one has no number yet, and the number of an old one is in the list. */
const old = <T extends { id: string }>(list: T[], x: { id: string }, what: string) =>
  x.id ? known(list, x.id, what) : undefined;
const once = (ids: string[]) => new Set(ids).size === ids.length;
/** The same content. A field without a value counts as one that is not there. */
export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a, b] as Record<string, unknown>[];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => same(x[k], y[k]));
};
const near = (a: number, b: number, by = 0.05) => Math.abs(a - b) <= by;

const CUSTOMER = 'العميل غير موجود',
  LEAD = 'العميل المحتمل غير موجود',
  PRODUCT = 'الصنف غير موجود',
  SUPPLIER = 'المورد غير موجود',
  REP = 'المندوب غير موجود',
  BATCH = 'الدفعة غير موجودة',
  ORDER = 'أمر الشراء غير موجود',
  SALE = 'الطلب غير موجود',
  QUOTE = 'عرض السعر غير موجود',
  SHIPMENT = 'الشحنة غير موجودة',
  EMPLOYEE = 'الموظف غير موجود',
  COUNT = 'الجرد غير موجود',
  DOC = 'الوثيقة غير موجودة',
  TAKEN = 'الرقم مستخدم لسجل آخر. حدّث الصفحة وحاول مرة أخرى';

// ---------- dates ----------
const notLater = (date: string, { today }: Now) => must(date <= today, 'التاريخ لم يأت بعد');
/** The clocks of two devices never agree to the minute. */
const notYet = (at: string, { today, time }: Now) => hoursBetween(`${today}T${time}`, at) > 0.25;
const paper = (date: string, due: string, now: Now) => {
  notLater(date, now);
  must(due >= date, 'تاريخ الاستحقاق قبل تاريخ الفاتورة');
};
/** Known items, made by the day they are here. */
const goods = (db: DB, lines: Pick<StockLine, 'productId' | 'expiryDate' | 'productionDate'>[], day: string) => {
  for (const l of lines) {
    const { name } = known(db.products, l.productId, PRODUCT);
    if (!l.productionDate) continue;
    must(l.productionDate <= day, `تاريخ إنتاج ${name} لم يأت بعد`);
    must(!l.expiryDate || l.productionDate < l.expiryDate, `تاريخ إنتاج ${name} بعد تاريخ انتهائه`);
  }
};

// ---------- money ----------
const accountOf = (db: DB, code = '') => accountMap(db).get(code);
/** Money leaves the cash box or a bank, and only what is in it. */
function pays(db: DB, account: string, amount: number) {
  const a = moneyAccounts(db).find(x => x.code === account);
  must(a && (account === ACC.cash || bankAccounts(db).includes(a)), 'اختر الصندوق أو حساباً بنكياً');
  must((balances(db).get(account) ?? 0) + 0.005 >= amount, `رصيد ${a.name} لا يكفي`);
}
/** Tax on a local invoice is 15% of it, or nothing. */
const localVat = (amount: number, vat: number) => must(!vat || near(vat, r2(amount * VAT)), 'الضريبة لا تساوي 15% من المبلغ');
const expense = (db: DB, code: string | undefined) => must(accountOf(db, code)?.parent === '52', 'اختر حساب المصروف');
/** Every document once, belonging to this party, and never more than what is still open on it. */
function settles(list: Allocation[], open: Map<string, number>, mine: (id: string) => boolean) {
  must(once(list.map(a => a.docId)), 'المستند مكرر في التوزيع');
  for (const a of list) {
    must(mine(a.docId), `المستند ${a.docId} لا يخص هذه الجهة`);
    must(a.amount <= (open.get(a.docId) ?? 0) + 0.005, `المبلغ أكبر من المتبقي على ${a.docId}`);
  }
}
/** What a customer may still take on credit. */
function onCredit(db: DB, c: Customer, total: number) {
  must(c.creditLimit > 0 && c.status === 'active', `${c.name} لا يشتري بالآجل`);
  const left = r2(c.creditLimit - (custBalances(db).get(c.id) ?? 0));
  must(total <= left + 0.5, `الفاتورة تتجاوز حد الائتمان. المتبقي منه ${money(Math.max(0, left))} ر.س`);
}

/** What is sold on an invoice, an order or a quote: each item once, at a price, and with an offer that covers it. */
function sold(db: DB, items: OrderLine[], paper: string) {
  must(once(items.map(i => i.productId)), `الصنف مكرر في ${paper}`);
  for (const i of items) {
    const { name } = known(db.products, i.productId, PRODUCT);
    must(i.price > 0, `اكتب سعر بيع ${name}`);
    if (i.promoId)
      must(known(db.promotions, i.promoId, 'العرض غير موجود').productIds.includes(i.productId), `العرض لا يشمل ${name}`);
  }
}
/** Someone whose name stands on the paper. A walk-in customer takes his goods with him. */
const buyer = (db: DB, id: string) => {
  must(id !== WALK_IN, 'اختر عميلاً مسجلاً');
  return known(db.customers, id, CUSTOMER);
};
/** Batches that can go to this customer on a day: open for sale, and with as much life left as he asks for. */
function fits(db: DB, picks: Picked[], c: Customer, day: string) {
  for (const x of picks) {
    const b = known(db.batches, x.batchId, BATCH),
      p = known(db.products, x.productId, PRODUCT);
    must(b.productId === p.id, STALE);
    must(b.status === 'available', `الدفعة ${b.lot} من ${p.name} موقوفة عن البيع`);
    must(b.expiryDate > day, `الدفعة ${b.lot} من ${p.name} تنتهي في ${fmtDate(b.expiryDate)}`);
    must(b.expiryDate >= minExpiry(p, c, day), `المتبقي من عمر الدفعة ${b.lot} من ${p.name} أقل مما يقبله ${c.name}`);
  }
}
const later = (a: string, b: string) => (a > b ? a : b);
/** What the tax authority would refuse is refused here, before the goods leave: afterwards the invoice cannot be changed. */
function taxed(db: DB, c: Customer, items: Pick<OrderLine, 'productId' | 'price'>[], kind?: Invoice['kind']) {
  if (!db.zatca) return;
  const odd = items.find(i => oddPrice(i.price)),
    gaps = buyerGaps(c, kind);
  must(
    !odd,
    `سعر ${db.products.find(p => p.id === odd?.productId)?.name} فيه أكثر من خانتين بعد الفاصلة، والفاتورة الضريبية لا تقبله`,
  );
  must(!gaps.length, `${c.name} يحتاج فاتورة ضريبية كاملة. أكمل في بطاقته: ${gaps.join('، ')}`);
}

// ---------- customers ----------
function customer(db: DB, c: Partial<Customer>) {
  must(!c.vatNo || isValidVatNo(c.vatNo), 'الرقم الضريبي 15 رقماً، يبدأ بـ 3 وينتهي بـ 3');
  placed(c);
  maybe(db.reps, c.repId, REP);
}
/** The numbers of a national address have a fixed length. */
function placed(x: Partial<Pick<Customer, 'building' | 'plot' | 'postal'>>) {
  for (const k of ['building', 'plot', 'postal'] as const) must(!oddPiece(k, x[k]), `${PLACE[k]} ${oddPiece(k, x[k])}`);
}
function newCustomer(db: DB, c: Customer) {
  must(!db.customers.some(x => x.id === c.id), TAKEN);
  customer(db, c);
}
/** How far a lead has come. Only opening an account wins it, and only its own button loses it. */
const stage = (l: Pick<Lead, 'stage'>) => must(isOpenLead(l as Lead), 'مرحلة العميل المحتمل غير صحيحة');
function contact(db: DB, v: Pick<Visit, 'leadId' | 'branchId'>, p: { shelf?: string; lead?: Partial<Lead> }) {
  must(!p.shelf || db.branches.some(b => b.id === v.branchId), 'حالة العرض تُسجل لفرع');
  if (!p.lead) return;
  const l = known(db.leads, v.leadId, LEAD);
  if (!p.lead.stage || p.lead.stage === l.stage) return;
  must(isOpenLead(l), STALE);
  stage(p.lead as Lead);
}
/** With whom a visit or a call is. */
function met(db: DB, v: Pick<Visit, 'customerId' | 'leadId' | 'branchId'>) {
  must(v.customerId || v.leadId, 'اختر العميل أولاً');
  maybe(db.customers, v.customerId, CUSTOMER);
  maybe(db.leads, v.leadId, LEAD);
  if (v.branchId) must(known(db.branches, v.branchId, 'الفرع غير موجود').customerId === v.customerId, 'الفرع لعميل آخر');
}
const waiting = (db: DB, id: string) => {
  const v = known(db.visits, id, 'سجل الزيارة غير موجود');
  must(v.status === 'planned' || v.status === 'next', 'هذه الزيارة مسجلة من قبل');
};

// ---------- stock ----------
const BATCH_FROM: Partial<Record<BatchStatus, BatchStatus[]>> = {
  available: ['hold', 'quarantine'],
  hold: ['available'],
  recalled: ['available', 'hold', 'quarantine', 'expired', 'disposed'],
};
const openCount = (db: DB, id: string) => {
  const st = known(db.stocktakes, id, COUNT);
  must(st.status !== 'posted', `الجرد ${st.id} مرحّل من قبل`);
  return st;
};
const ORDER_FROM: Partial<Record<POStatus, (o: PurchaseOrder) => boolean>> = {
  pending: o => o.status === 'draft',
  approved: o => o.status === 'pending',
  draft: o => o.status === 'pending' || o.status === 'closed',
  closed: orderReady,
};
const priced = (o: Pick<PurchaseOrder, 'lines'>) =>
  must(
    o.lines.every(l => l.priceUsd > 0),
    'اكتب سعر كل صنف في أمر الشراء',
  );

export const RULES: Record<string, Rule> = {
  // ---------- sales ----------
  invoice(
    db,
    p: {
      customerId: string;
      repId?: string;
      channel: string;
      payment: string;
      items: OrderLine[];
    },
  ) {
    const c = known(db.customers, p.customerId, CUSTOMER);
    maybe(db.reps, p.repId, REP);
    sold(db, p.items, 'الفاتورة');
    taxed(db, c, p.items);
    if (p.payment !== 'credit') return;
    must(p.channel !== 'pos', 'البيع الآجل بفاتورة وليس من نقطة البيع');
    onCredit(db, c, invoiceTotals(p.items.map(i => ({ ...i, batchId: '', discPct: i.discPct ?? 0 }))).total);
  },
  creditNote(db, p: { invoiceId: string; lines: { batchId: string; qty: number }[]; of?: string }) {
    const inv = known(db.invoices, p.invoiceId, 'الفاتورة غير موجودة'),
      left = returnable(db, inv);
    must(inv.status === 'posted' && !inv.opening, 'لا يُسجل مرتجع على هذه الفاتورة');
    must(once(p.lines.map(l => l.batchId)), 'الدفعة مكررة في المرتجع');
    for (const l of p.lines) must(l.qty <= (left.get(l.batchId) ?? 0), 'الكمية المرتجعة أكبر من المتبقي على الفاتورة');
    if (!db.zatca) return must(!p.of, STALE);
    const { status } = inv.zatca;
    must(status !== 'pending' || inv.kind === 'simplified', 'الفاتورة بانتظار اعتماد زاتكا. سجّل المرتجع بعد اعتمادها');
    if (status === 'rejected') {
      const back = new Map(p.lines.map(l => [l.batchId, l.qty]));
      must(
        [...left].every(([id, qty]) => (back.get(id) ?? 0) === qty),
        'رفضت زاتكا هذه الفاتورة. صحّحها وأعد إرسالها، أو أرجع كل كراتينها لإلغائها',
      );
    }
    // Issued with the program that the company had before: the note has to name it as the customer knows it
    const here = isTaxPaper(inv.zatca);
    must(!p.of || !(here || status === 'rejected'), STALE);
    must(here || p.of || status === 'rejected', 'اكتب رقم الفاتورة الرسمية التي عند العميل');
    if (here || p.of) taxed(db, known(db.customers, inv.customerId, CUSTOMER), [], inv.kind);
  },
  zatcaResubmit() {
    must(false, 'لم يبدأ الربط مع زاتكا بعد');
  },
  zatcaAgain(db, p: { id: string }) {
    const d = taxDoc(db, p.id);
    must(d, 'المستند غير موجود');
    must(d.zatca.status === 'rejected', STALE);
    must(!companyGaps(db.company).length, `أكمل بيانات الشركة: ${companyGaps(db.company).join('، ')}`);
    taxed(db, known(db.customers, d.customerId, CUSTOMER), isNote(d) ? [] : d.lines, saleOf(db, d).kind);
  },
  zatcaStart(db) {
    const gaps = companyGaps(db.company);
    must(!db.zatca, 'فواتير هذا النظام ضريبية من قبل');
    must(!gaps.length, `أكمل بيانات الشركة أولاً: ${gaps.join('، ')}`);
  },
  zatcaStop(db) {
    must(db.zatca, STALE);
    must(db.zatca.stage === 'phase1', 'الربط مع زاتكا لا يُوقف: كل فاتورة بعده يجب أن تصل إليها');
  },
  promoAdd(db, p: Promotion) {
    must(!db.promotions.some(x => x.id === p.id), TAKEN);
    for (const id of p.productIds) known(db.products, id, PRODUCT);
    must(p.bonus ? !p.discPct : p.discPct > 0 && p.discPct < 100, 'اكتب نسبة الخصم بين 0 و100');
    must(p.from <= p.to, 'نهاية العرض قبل بدايته');
  },
  promoEnd(db, p: { id: string }) {
    must(known(db.promotions, p.id, 'العرض غير موجود').status !== 'ended', 'العرض منتهٍ من قبل');
  },
  promoReply(db, p: { id: string; customerId: string }) {
    known(db.promotions, p.id, 'العرض غير موجود');
    known(db.customers, p.customerId, CUSTOMER);
  },
  priceUpdate(db, p: { id: string }) {
    known(db.products, p.id, PRODUCT);
  },

  // ---------- quotes and orders ----------
  quoteSave(db, { quote: q }: { quote: QuoteDraft }, { today }) {
    const was = old(db.quotes, q, QUOTE);
    must(!was || was.status === 'draft' || was.status === 'sent', STALE);
    must(!q.customerId !== !q.leadId, 'اختر العميل أولاً');
    must(!was || (was.customerId === q.customerId && (was.leadId || '') === (q.leadId || '')), 'عرض السعر لعميل آخر');
    if (q.customerId) buyer(db, q.customerId);
    else must(isOpenLead(known(db.leads, q.leadId, LEAD)), STALE);
    maybe(db.reps, q.repId, REP);
    sold(db, q.lines, 'عرض السعر');
    must(q.validTo >= today, 'تاريخ صلاحية العرض مضى');
  },
  quoteClose(db, p: { id: string }) {
    const { status } = known(db.quotes, p.id, QUOTE);
    must(status === 'draft' || status === 'sent', STALE);
  },
  orderSave(db, { order: o }: { order: OrderDraft }, { today }) {
    const was = old(db.orders, o, SALE);
    must(!was || was.status === 'new', 'بدأ المستودع بتجهيز هذا الطلب. يُعدّل بعد أن يرجعه');
    buyer(db, o.customerId);
    must(!was || was.customerId === o.customerId, 'الطلب لعميل آخر');
    maybe(db.reps, o.repId, REP);
    sold(db, o.lines, 'الطلب');
    must(o.deliveryDate >= today || o.deliveryDate === was?.deliveryDate, 'تاريخ التسليم مضى');
    if (was) must((was.quoteId || '') === (o.quoteId || ''), STALE);
    else if (o.quoteId) {
      const q = known(db.quotes, o.quoteId, QUOTE);
      must(q.status === 'draft' || q.status === 'sent', STALE);
      must((q.customerId || db.leads.find(l => l.id === q.leadId)?.customerId) === o.customerId, 'عرض السعر لعميل آخر');
    }
  },
  orderSplit(db, p: { id: string; rest: { productId: string; qty: number }[]; deliveryDate: string }, { today }) {
    const o = known(db.orders, p.id, SALE),
      rest = new Map(p.rest.map(x => [x.productId, x.qty]));
    must(o.status === 'new', STALE);
    must(once(p.rest.map(x => x.productId)), 'الصنف مكرر في الباقي');
    for (const [id, qty] of rest) must(qty <= (o.lines.find(l => l.productId === id)?.qty ?? 0), STALE);
    must(
      o.lines.some(l => l.qty > (rest.get(l.productId) ?? 0)),
      'اترك في الطلب صنفاً واحداً على الأقل',
    );
    must(p.deliveryDate >= today, 'تاريخ التسليم مضى');
  },
  orderCancel(db, p: { id: string }) {
    const { status } = known(db.orders, p.id, SALE);
    must(status !== 'delivered' && status !== 'cancelled', STALE);
  },
  orderStart(db, p: { id: string }) {
    must(known(db.orders, p.id, SALE).status === 'new', STALE);
  },
  orderPick(db, p: { id: string; picks: Picked[] }, { today }) {
    const o = known(db.orders, p.id, SALE);
    must(o.status === 'new' || o.status === 'picking', STALE);
    must(once(p.picks.map(x => x.batchId)), 'الدفعة مكررة في التجهيز');
    fits(db, p.picks, known(db.customers, o.customerId, CUSTOMER), later(today, o.deliveryDate));
    for (const x of p.picks) {
      const b = db.batches.find(y => y.id === x.batchId)!;
      must(x.qty <= freeOf(b), `المتاح من الدفعة ${b.lot} أقل من ${x.qty}`);
    }
    must(
      p.picks.every(x => o.lines.some(l => l.productId === x.productId)),
      'في التجهيز صنف ليس في الطلب',
    );
    for (const l of o.lines)
      must(
        sumBy(
          p.picks.filter(x => x.productId === l.productId),
          x => x.qty,
        ) === l.qty,
        `كمية ${db.products.find(x => x.id === l.productId)?.name} لا تساوي المطلوب`,
      );
  },
  orderBack(db, p: { id: string }) {
    const { status } = known(db.orders, p.id, SALE);
    must(status === 'picking' || status === 'ready', STALE);
  },
  orderPost(db, p: { id: string; payment: string; channel: string }, { today }) {
    const o = known(db.orders, p.id, SALE),
      c = known(db.customers, o.customerId, CUSTOMER);
    must(o.status === 'ready' && o.picks?.length, STALE);
    fits(db, o.picks, c, today);
    if (p.channel === 'van') must(o.repId && p.payment === 'cash', 'النقد مع المندوب يحتاج مندوباً على الطلب');
    taxed(db, c, o.lines);
    if (p.payment === 'credit') onCredit(db, c, invoiceTotals(itemsOf(o)).total);
  },

  // ---------- customers ----------
  customerAdd: newCustomer,
  customerSave(db, p: { id: string; patch: Partial<Customer> }) {
    known(db.customers, p.id, CUSTOMER);
    must(p.patch.id === undefined || p.patch.id === p.id, TAKEN);
    customer(db, p.patch);
  },
  customerStatus(db, p: { id: string }) {
    known(db.customers, p.id, CUSTOMER);
  },
  branchSave(db, p: { branch: Branch }) {
    const was = old(db.branches, p.branch, 'الفرع غير موجود');
    known(db.customers, p.branch.customerId, CUSTOMER);
    must(!was || was.customerId === p.branch.customerId, 'الفرع لعميل آخر');
  },
  leadSave(db, p: { lead: Lead }) {
    const was = old(db.leads, p.lead, LEAD);
    maybe(db.reps, p.lead.repId, REP);
    must(p.lead.customerId === was?.customerId, STALE);
    if (p.lead.stage === was?.stage) return;
    // A lead that became a customer stays one; a lost one can be opened again
    must(was?.stage !== 'won', STALE);
    stage(p.lead);
  },
  leadLost(db, p: { id: string }) {
    must(isOpenLead(known(db.leads, p.id, LEAD)), STALE);
  },
  leadConvert(db, p: { id: string; customer: Customer }) {
    must(isOpenLead(known(db.leads, p.id, LEAD)), 'تم فتح حساب لهذا العميل من قبل');
    newCustomer(db, p.customer);
  },

  // ---------- visits and the sales plan ----------
  visitAdd(db, p: { visit: Omit<Visit, 'id'>; shelf?: string; lead?: Partial<Lead> }) {
    met(db, p.visit);
    maybe(db.reps, p.visit.repId, REP);
    contact(db, p.visit, p);
  },
  visitClose(db, p: { id: string; patch: Partial<Visit>; shelf?: string; lead?: Partial<Lead> }, { today }) {
    const v = db.visits.find(x => x.id === p.id);
    // An order that was written down there has closed the visit, but it does not say how the visit went
    if (v && v.status === 'done' && tookOrder(v) && !v.result && v.date === today)
      must(p.patch.status === 'done', 'هذه الزيارة مسجلة من قبل');
    else waiting(db, p.id);
    must(p.patch.status === 'done' || p.patch.status === 'skipped', 'اختر نتيجة الزيارة');
    contact(db, v!, p);
  },
  visitMove(db, p: { id: string }) {
    waiting(db, p.id);
  },
  visitPlan(db, p: { repId: string; date: string; visits: Stop[] }, { today }) {
    known(db.reps, p.repId, REP);
    must(p.date >= today, 'هذا اليوم مضى');
    must(once(p.visits.map(v => `${v.leadId || v.customerId} ${v.branchId || ''}`)), 'العميل مكرر في اليوم نفسه');
    for (const v of p.visits) met(db, v);
  },
  visitArrive(db, p: { id: string }, { today }) {
    waiting(db, p.id);
    const v = db.visits.find(x => x.id === p.id)!;
    must(v.date <= today, 'موعد هذه الزيارة لم يأت بعد. انقلها إلى اليوم أولاً');
    must(!v.arrived || v.date < today, 'سُجّل وصولك من قبل');
  },
  optimiseRoute(db, p: { repId: string }) {
    known(db.reps, p.repId, REP);
  },
  repSave(db, p: { rep: Rep }) {
    old(db.reps, p.rep, REP);
    maybe(db.vehicles, p.rep.vehicleId, 'المركبة غير موجودة');
    maybe(db.employees, p.rep.employeeId, EMPLOYEE);
  },
  planRules(db, p: { patch: Partial<SalesPlan> }) {
    const x = { ...db.plan, ...p.patch };
    must(x.medium < x.fast, 'نسبة الصنف المتوسط أقل من نسبة السريع');
  },
  weekNote(db, p: { repId: string }) {
    known(db.reps, p.repId, REP);
  },
  taskSave(db, p: { task: PlanTask }) {
    old(db.tasks, p.task, 'المهمة غير موجودة');
    must(p.task.from <= p.task.to, 'نهاية المهمة قبل بدايتها');
  },
  commissionApprove(db, p: { month: string; base: SalesPlan['commissionBase']; lines: unknown }) {
    must(p.base === db.plan.commissionBase && same(p.lines, commissionLines(db, p.month, p.base)), STALE);
  },
  commissionPay(db, p: { month: string; bank: string }) {
    const run = db.commissions.find(r => r.month === p.month);
    must(run?.status === 'approved', STALE);
    pays(db, p.bank, run.total);
  },
  vehicleSave(db, p: { vehicle: Vehicle }) {
    old(db.vehicles, p.vehicle, 'المركبة غير موجودة');
    maybe(db.reps, p.vehicle.assignedTo, REP);
  },

  // ---------- items and the warehouse ----------
  productSave(db, p: { product: { id: string; supplierId: string }; isNew?: boolean }) {
    const there = db.products.some(x => x.id === p.product.id);
    must(!p.isNew || !there, `الكود ${p.product.id} مستخدم لصنف آخر`);
    must(p.isNew !== false || there, PRODUCT);
    maybe(db.suppliers, p.product.supplierId, SUPPLIER);
  },
  minStock(db, p: { items: { id: string }[] }) {
    for (const x of p.items) known(db.products, x.id, PRODUCT);
  },
  stockIn(db, p: { supplierId: string; date: string; dueDate: string; vat: number; poId?: string; lines: StockLine[] }, now) {
    known(db.suppliers, p.supplierId, SUPPLIER);
    paper(p.date, p.dueDate, now);
    goods(db, p.lines, p.date);
    localVat(
      sumBy(p.lines, l => l.qty * r2(l.unitCost)),
      p.vat,
    );
    if (!p.poId) return;
    const o = known(db.pos, p.poId, ORDER);
    must(o.supplierId === p.supplierId, 'أمر الشراء لمورد آخر');
    must(orderReady(o), `أمر الشراء ${o.id} ليس بانتظار الاستلام`);
  },
  stockOpening(db, p: { lines: StockLine[] }, { today }) {
    goods(db, p.lines, today);
  },
  batchMove(db, p: { id: string; location: string }) {
    const b = known(db.batches, p.id, BATCH);
    must(b.qty > 0, 'لا توجد كمية في هذه الدفعة');
    must(b.location !== p.location, 'الدفعة في هذا المكان');
  },
  stockCount(db, p: { id: string; batchId: string }) {
    must(
      openCount(db, p.id).lines.some(l => l.batchId === p.batchId),
      'الدفعة ليست في هذا الجرد',
    );
  },
  stockPost(db, p: { id: string }) {
    const { lines } = openCount(db, p.id);
    must(
      lines.every(l => l.counted !== undefined),
      'عُدّ كل الدفعات أولاً',
    );
    // Cartons that stand aside for an order cannot be the missing ones, or that order would leave without them
    for (const l of lines) {
      const b = known(db.batches, l.batchId, BATCH),
        less = l.system - l.counted!;
      must(less <= 0 || less <= freeOf(b), `نقص الدفعة ${b.lot} يمس كراتين محجوزة لطلب جاهز. أرجع الطلب للتعديل أولاً`);
    }
  },
  batchDates(db, p: { id: string; expiryDate: string; productionDate?: string }, { today }) {
    goods(db, [{ ...p, productId: known(db.batches, p.id, BATCH).productId }], today);
  },
  batchStatus(db, p: { id: string; status: BatchStatus }) {
    must(BATCH_FROM[p.status]?.includes(known(db.batches, p.id, BATCH).status), STALE);
  },
  dispose(db, p: { batchId: string; qty: number }) {
    const b = known(db.batches, p.batchId, BATCH);
    must(p.qty <= b.qty, 'الكمية أكبر من الموجود في الدفعة');
    must(p.qty <= freeOf(b), 'الباقي من الدفعة محجوز لطلب جاهز. أرجع الطلب للتعديل أولاً');
  },

  // ---------- purchasing ----------
  supplierSave(db, p: { supplier: { id: string } }) {
    old(db.suppliers, p.supplier, SUPPLIER);
  },
  poAdd(db, p: PurchaseOrder) {
    must(!db.pos.some(x => x.id === p.id), TAKEN);
    known(db.suppliers, p.supplierId, SUPPLIER);
    for (const l of p.lines) known(db.products, l.productId, PRODUCT);
    must(!p.shipmentId && !p.restOf && !p.approvedBy, 'أمر الشراء الجديد لا يكون على شحنة');
    must(p.status === 'draft' || p.status === 'pending', 'يُعتمد أمر الشراء بعد إنشائه');
    must(p.expectedDate >= p.date, 'تاريخ التسليم قبل تاريخ الأمر');
    if (p.status !== 'draft') priced(p);
  },
  poStatus(db, p: { id: string; status: POStatus }) {
    const o = known(db.pos, p.id, ORDER);
    must(ORDER_FROM[p.status]?.(o), STALE);
    if (p.status === 'pending' || p.status === 'approved') priced(o);
  },

  // ---------- shipments ----------
  shipmentSave(db, { shipment: s }: { shipment: ShipDraft }) {
    if (s.id) known(db.shipments, s.id, SHIPMENT);
    known(db.suppliers, s.supplierId, SUPPLIER);
    for (const t of [s.truckSa, s.truckSy]) maybe(db.suppliers, t?.carrierId, 'الناقل غير موجود');
    must(once(s.poIds), 'أمر الشراء مكرر');
    const free = new Set(freeOrders(db, s.id).map(o => o.id));
    for (const id of s.poIds) must(free.has(id), `أمر الشراء ${id} ليس بانتظار الشحن`);
    goods(db, s.pallets, s.eta);
    for (const x of s.pallets) must(!x.poId || s.poIds.includes(x.poId), 'بضاعة على أمر شراء ليس على هذه الشحنة');
    const keys = s.stages.map(x => x.key);
    must(
      same(
        keys,
        STOP_KEYS.filter(k => k !== 'transship' || keys.includes(k)),
      ),
      'محطات الرحلة غير صحيحة',
    );
    must(
      s.stages.every((x, i) => !i || x.planned >= s.stages[i - 1].planned) && s.eta >= s.departDate,
      'موعد الوصول قبل موعد الانطلاق',
    );
  },
  shipmentLeave(db, p: Departure, now) {
    const s = known(db.shipments, p.id, SHIPMENT),
      date = p.at.slice(0, 10),
      due = billForms(db, s, date);
    must(!notYet(p.at, now), 'وقت الانطلاق لم يأت بعد');
    must(
      s.pallets.every(x => x.priceUsd !== undefined),
      'أكمل أسعار الأصناف في الحمولة أولاً',
    );
    const said = (b: { supplierId: string; usd: number; sar: number }) => ({ supplierId: b.supplierId, usd: b.usd, sar: b.sar });
    must(same(p.bills.map(said), due.map(said)), STALE);
    p.bills.forEach((b, i) => {
      must(b.dueDate >= date, 'تاريخ الاستحقاق قبل تاريخ الفاتورة');
      must(b.advance <= due[i].paidBefore + 0.005, 'الدفعات المقدمة لهذا المورد أقل من المبلغ');
    });
    if (p.rest?.length)
      must(same(p.rest, toDeparture(db, s, { date, time: '', seal: '', bills: [], keepRest: true }).rest), STALE);
  },
  shipmentMove(db, p: Move, now) {
    known(db.shipments, p.id, SHIPMENT);
    must(!notYet(p.event.time, now) && !(p.stop && notYet(p.stop.at, now)), 'الوقت لم يأت بعد');
    for (const t of [p.truckSa, p.truckSy]) maybe(db.suppliers, t?.carrierId, 'الناقل غير موجود');
  },
  shipmentDoc(db, p: { id: string; doc: { key: string } }) {
    const { docs } = known(db.shipments, p.id, SHIPMENT),
      { key } = p.doc;
    must(key.startsWith('x-') || PAPERS.some(x => x.key === key) || docs.some(d => d.key === key), 'المستند غير معروف');
  },
  shipmentCost(db, p: CostEntry, now) {
    known(db.shipments, p.id, SHIPMENT);
    known(db.suppliers, p.partyId, SUPPLIER);
    paper(p.date, p.dueDate, now);
    for (const l of p.lines) {
      must(l.currency === 'USD' || near(l.amount, l.amountFx, 0.005), 'مبلغ المصروف غير صحيح');
      // VAT at the border is counted on the goods as well, so it can be more than 15% of the duty it came with
      must(l.importVat || l.vat <= l.amount * VAT + 1, `ضريبة ${l.label} أكبر من 15% من مبلغه`);
    }
    if (!p.pay) return;
    must((p.pay.account === ACC.cash) === (p.pay.method === 'cash'), 'طريقة الدفع لا تناسب الحساب');
    pays(
      db,
      p.pay.account,
      sumBy(p.lines, l => l.amount + l.vat),
    );
  },
  receiveShipment(
    db,
    p: { id: string; date: string; time: string; count: { lines: StockLine[]; claim?: { billId: string } } },
    now,
  ) {
    const s = known(db.shipments, p.id, SHIPMENT),
      { claim, lines } = p.count;
    must(!notYet(`${p.date}T${p.time}`, now), 'وقت الاستلام لم يأت بعد');
    must(p.date >= s.departDate, 'تاريخ الاستلام قبل انطلاق الشاحنة');
    goods(db, lines, p.date);
    must(!claim || claimBills(db, s).some(b => b.bill.id === claim.billId), 'لا يُخصم النقص من هذه الفاتورة');
  },

  // ---------- money ----------
  voucher(db, p: VoucherInput) {
    const sar = r2(p.amount * (p.currency === 'USD' ? (p.rate ?? 0) : 1)),
      parts = p.allocations ?? [],
      receipt = p.kind === 'receipt',
      type = p.partyType;
    must(
      (receipt ? ['customer', 'rep', 'other'] : ['supplier', 'expense', 'employee']).includes(type),
      'الجهة لا تناسب هذا السند',
    );
    must(p.currency !== 'USD' || type === 'supplier', 'الدولار لدفعات الموردين فقط');
    must(sar > 0, 'اكتب المبلغ');
    // Where the money goes in or out
    if (p.method === 'cheque') must(p.chequeNo?.trim(), 'اكتب رقم الشيك');
    if (receipt) {
      // A cheque that comes in waits in an account of its own, whichever bank it is meant for
      if (p.method === 'transfer') must(isBank(db, p.cashAccount), 'اختر الحساب البنكي');
      else if (p.method !== 'cheque')
        must(p.cashAccount === (p.method === 'cash' ? ACC.cash : ACC.mada), 'طريقة الدفع لا تناسب الحساب');
    } else {
      must((p.method === 'cash') === (p.cashAccount === ACC.cash) && p.method !== 'mada', 'طريقة الدفع لا تناسب الحساب');
      pays(db, p.cashAccount, sar);
    }
    // Who pays or gets it, and for what
    must(parts.length === 0 || type === 'customer' || type === 'supplier', 'التوزيع على الفواتير للعملاء والموردين فقط');
    must(sumBy(parts, a => a.amount) <= sar + 0.005, 'مجموع التوزيع أكبر من مبلغ السند');
    must(!p.expenseAccount || p.expenseAccount === p.partyId, 'الحساب غير صحيح');
    must(!p.vatAmount || (type === 'expense' && near(p.vatAmount, r2((sar * 15) / 115))), 'ضريبة السند غير صحيحة');
    if (type === 'customer') {
      known(db.customers, p.partyId, CUSTOMER);
      settles(parts, outstanding(db), id => db.invoices.some(i => i.id === id && i.customerId === p.partyId));
    } else if (type === 'supplier') {
      known(db.suppliers, p.partyId, SUPPLIER);
      settles(parts, billsOut(db), id => db.bills.some(b => b.id === id && b.supplierId === p.partyId));
    } else if (type === 'rep') {
      const { name } = known(db.reps, p.partyId, REP);
      must(sar <= (repCash(db).get(p.partyId) ?? 0) + 0.005, `المبلغ أكبر من العهدة النقدية على ${name}`);
    } else if (type === 'employee') known(db.employees, p.partyId, EMPLOYEE);
    else {
      must(p.partyName.trim(), 'اكتب اسم الجهة');
      if (type === 'expense') expense(db, p.expenseAccount);
      else must(isOtherIncome(accountOf(db, p.expenseAccount)), 'اختر حساب الإيراد');
    }
  },
  repCollect(db, p: Collected) {
    const parts = p.allocations ?? [];
    known(db.reps, p.repId, REP);
    buyer(db, p.customerId);
    if (p.method === 'cheque') must(p.chequeNo?.trim(), 'اكتب رقم الشيك');
    must(sumBy(parts, a => a.amount) <= p.amount + 0.005, 'مجموع التوزيع أكبر من المبلغ');
    settles(parts, outstanding(db), id => db.invoices.some(i => i.id === id && i.customerId === p.customerId));
  },
  cancelVoucher(db, p: { id: string; bounced?: boolean }) {
    const v = known(db.vouchers, p.id, 'السند غير موجود');
    // Cash that a rep took and has handed over since is in the cash box, on a receipt of its own
    if (v.repId && v.method === 'cash')
      must((repCash(db).get(v.repId) ?? 0) + 0.005 >= v.amountSar, 'سلّم المندوب هذا النقد للصندوق. ألغِ سند التسليم أولاً');
    must(
      !p.bounced || (v.kind === 'receipt' && (v.chequeStatus === 'collecting' || v.chequeStatus === 'cleared')),
      'هذا السند ليس بشيك تحت التحصيل',
    );
  },
  clearCheque(db, p: { bank: string }) {
    must(isBank(db, p.bank), 'اختر الحساب البنكي');
  },
  repSettle(db, p: { repId: string }) {
    known(db.reps, p.repId, REP);
  },
  billAdd(
    db,
    p: { supplierId: string; date: string; dueDate: string; amount: number; vat: number; amountFx: number; debitAccount: string },
    now,
  ) {
    const s = known(db.suppliers, p.supplierId, SUPPLIER);
    must(s.kind !== 'goods' && s.kind !== 'customs', 'فواتير البضاعة والجمارك تُسجل من ملف الشحنة أو عند الاستلام');
    expense(db, p.debitAccount);
    paper(p.date, p.dueDate, now);
    must(near(p.amount, p.amountFx, 0.005), 'مبلغ الفاتورة غير صحيح');
    localVat(p.amount, p.vat);
  },
  journal(db, p: { date: string; lines: { account: string; debit: number; credit: number }[] }, now) {
    notLater(p.date, now);
    for (const l of p.lines) {
      const a = accountOf(db, l.account);
      must(a && !a.isGroup, 'اختر الحساب من دليل الحسابات');
      // Their balances belong to customers, suppliers and batches, and only a document says whose
      must(!a.party && a.code !== ACC.inventory && a.code !== ACC.transit, `${a.name} يُرحّل من مستنداته وليس بقيد يدوي`);
      must(l.debit > 0 !== l.credit > 0, 'كل سطر مدين أو دائن');
    }
  },
  reverseJournal(db, p: { id: string }) {
    known(db.journal, p.id, 'القيد غير موجود');
  },
  accountSave(db, p: { account: { code: string }; isNew?: boolean }) {
    must(!p.isNew || !accountOf(db, p.account.code), `رمز الحساب ${p.account.code} مستخدم`);
  },
  openBalances(db, p: { accounts: { code: string; parent?: string; isNew?: boolean }[]; lines: { account: string }[] }) {
    const own = new Set([ACC.cash as string, ...bankAccounts(db).map(a => a.code), ...p.accounts.map(a => a.code)]);
    for (const a of p.accounts) {
      const there = accountOf(db, a.code);
      must(!a.isNew || !there, `رمز الحساب ${a.code} مستخدم`);
      must(
        there ? there.code === ACC.cash || bankAccounts(db).includes(there) : a.parent === '110',
        'أرصدة البداية للصندوق والبنوك',
      );
    }
    must(once(p.lines.map(l => l.account)) && p.lines.every(l => own.has(l.account)), 'أرصدة البداية للصندوق والبنوك');
  },

  // ---------- people ----------
  employeeSave(db, { employee: e }: { employee: Employee }) {
    old(db.employees, e, EMPLOYEE);
    must(!db.employees.some(x => x.id !== e.id && x.name.trim() === e.name.trim()), 'يوجد موظف بهذا الاسم');
    must(e.status !== 'terminated' || (e.endDate && e.endDate >= e.hireDate), 'اكتب آخر يوم عمل، بعد تاريخ المباشرة');
  },
  attendanceSave(db, p: { date: string; rows: { employeeId: string }[] }, now) {
    notLater(p.date, now);
    must(once(p.rows.map(r => r.employeeId)), 'الموظف مكرر في الحضور');
    for (const r of p.rows) known(db.employees, r.employeeId, EMPLOYEE);
  },
  leaveAdd(db, p: LeaveRequest) {
    must(!db.leaves.some(x => x.id === p.id), TAKEN);
    known(db.employees, p.employeeId, EMPLOYEE);
    must(p.from <= p.to, 'نهاية الإجازة قبل بدايتها');
    must(p.days === diffDays(p.to, p.from) + 1, 'عدد أيام الإجازة غير صحيح');
  },
  leave(db, p: { id: string }) {
    must(known(db.leaves, p.id, 'طلب الإجازة غير موجود').status === 'pending', STALE);
  },
  payrollNew(_, p: { month: string }, { today }) {
    must(p.month <= monthKey(today), `لم يبدأ ${fmtMonth(p.month)} بعد`);
  },
  payrollEdit(db, p: { month: string; employeeId: string; overtime: number; deductions: number }) {
    const e = known(db.employees, p.employeeId, EMPLOYEE),
      { net } = payLine(e, p.month, p.overtime, p.deductions);
    must(net >= 0, `الخصم أكبر من راتب ${e.name}`);
  },
  payroll(db, p: { month: string; lines: unknown }) {
    const run = db.payroll.find(r => r.month === p.month);
    must(run?.status === 'draft', 'لا توجد مسودة مسير لهذا الشهر');
    must(same(p.lines, run.lines), STALE);
  },
  payrollPay(db, p: { month: string; bank: string }) {
    const run = db.payroll.find(r => r.month === p.month);
    must(run?.status === 'approved', 'المسير غير معتمد');
    pays(
      db,
      p.bank,
      sumBy(run.lines, l => l.net),
    );
  },

  // ---------- papers and settings ----------
  docSave(db, p: { doc: ComplianceDoc }) {
    old(db.compliance, p.doc, DOC);
    must(p.doc.issueDate < p.doc.expiryDate, 'تاريخ الانتهاء قبل تاريخ الإصدار');
  },
  docRenew(db, p: { id: string; expiryDate: string }, { today }) {
    known(db.compliance, p.id, DOC);
    must(p.expiryDate > today, 'تاريخ الانتهاء الجديد يجب أن يكون بعد اليوم');
  },
  companySave(db, p: { company: Partial<Company> }) {
    const { name, vatNo } = p.company;
    must(name === undefined || name.trim(), 'اكتب اسم الشركة');
    must(!vatNo || isValidVatNo(vatNo), 'الرقم الضريبي 15 رقماً، يبدأ بـ 3 وينتهي بـ 3');
    placed(p.company);
    if (!db.zatca) return;
    const gaps = companyGaps({ ...db.company, ...p.company });
    must(!gaps.length, `الفواتير الضريبية تحتاج: ${gaps.join('، ')}`);
    // The certificate of the authority is made out to this number
    must(
      db.zatca.stage === 'phase1' || (vatNo ?? db.company.vatNo) === db.company.vatNo,
      'النظام مربوط مع زاتكا بهذا الرقم الضريبي، فلا يتغير',
    );
  },
  suggestion(db, p: { id: string }) {
    must(known(db.suggestions, p.id, 'الاقتراح غير موجود').status === 'pending', STALE);
  },
  userAdd(db, p: { id: string; role: string }) {
    must(!db.users.some(u => u.id === p.id), TAKEN);
    known(db.roles, p.role, 'الدور غير موجود');
  },
  userStatus(db, p: { id: string }) {
    known(db.users, p.id, 'المستخدم غير موجود');
  },
  rolePerm(db, p: { role: string }) {
    must(known(db.roles, p.role, 'الدور غير موجود').id !== 'admin', 'صلاحيات المدير كاملة دائماً');
  },
};
