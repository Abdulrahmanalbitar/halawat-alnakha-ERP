import type { Customer, DB, JLine, Lead, Voucher } from '../data/types';
import { ACC } from '../data/engine';
import { defaultPriceList } from './customers';
import { normalizeDigits, sumBy } from './num';
import { lotsOf } from './shipments';

/**
 * A rep works on his own customers. What belongs to the others is not on his screen, and on the company's server it does not even
 * leave for his phone. This file says what is his, what he gets of it, and what he may enter; access.ts asks it for this one role.
 */
export const OWN_ONLY = 'rep';
/** A part of the system that is his alone, and the pages of others that he always has. The manager can give him more than this. */
export const ALWAYS: Record<string, string[]> = {
  my: ['view', 'create'],
  sales: ['view'],
  customers: ['view'],
  distribution: ['view'],
};

// ---------- what is his ----------
export interface Scope {
  rep: string;
  customers: Set<string>;
  leads: Set<string>;
  /** Customers and leads that somebody else has by now, but whose name stands on a visit, a receipt or an invoice of his. */
  guests: Set<string>;
  /** His invoices to them. */
  papers: Set<string>;
}
/** Everything that belongs to one rep. An account that is not tied to a rep yet has nothing. */
export function scopeOf(db: Pick<DB, 'customers' | 'leads' | 'invoices' | 'visits' | 'vouchers'>, rep = ''): Scope {
  const s: Scope = { rep, customers: new Set(), leads: new Set(), guests: new Set(), papers: new Set() };
  if (!rep) return s;
  for (const c of db.customers) if (c.repId === rep) s.customers.add(c.id);
  for (const l of db.leads) if (l.repId === rep) s.leads.add(l.id);
  for (const i of db.invoices)
    if (i.repId === rep && !s.customers.has(i.customerId)) {
      s.papers.add(i.id);
      s.guests.add(i.customerId);
    }
  for (const v of db.visits)
    if (v.repId === rep) {
      if (v.leadId ? !s.leads.has(v.leadId) : !s.customers.has(v.customerId)) s.guests.add(v.leadId || v.customerId);
    }
  for (const v of db.vouchers)
    if (v.repId === rep && v.partyType === 'customer' && !s.customers.has(v.partyId)) s.guests.add(v.partyId);
  return s;
}
/** As text, to see whether it is still the same after an entry. */
export const scopeText = (s: Scope) => JSON.stringify([s.rep, ...[s.customers, s.leads, s.guests, s.papers].map(x => [...x])]);

// ---------- what he gets of it ----------
type One<K extends keyof DB> = NonNullable<DB[K]> extends (infer R)[] ? R : DB[K];
type Rules = { [K in keyof DB]?: { keep?: (x: One<K>) => boolean; cut?: (x: One<K>) => unknown } };

/** Of somebody else's customer: who he is and where. */
const guestCustomer = ({ id, name, type, city, district, lat, lon, status }: Customer): Customer => ({
  ...{ id, name, type, city, district, lat, lon, status },
  repId: '',
  creditLimit: 0,
  termsDays: 0,
  phone: '',
  contact: '',
  priceList: 'wholesale',
  minShelfPct: 0,
  since: '',
  visitDays: [],
  guest: true,
});
const guestLead = ({ id, name, type, city, district, stage }: Lead): Lead => ({
  ...{ id, name, type, city, district, stage },
  date: '',
  repId: '',
  contact: '',
  phone: '',
  heat: 'cold',
  monthly: 0,
  action: '',
  guest: true,
});
/** Of a payment by somebody else's customer: what it paid of invoices that are his. */
function share(v: Voucher, papers: Set<string>): Voucher {
  const allocations = v.allocations.filter(a => papers.has(a.docId)),
    amount = sumBy(allocations, a => a.amount);
  return {
    ...{ id: v.id, kind: v.kind, date: v.date, partyType: v.partyType, partyId: v.partyId, partyName: v.partyName },
    ...{ method: v.method, cashAccount: v.cashAccount, currency: 'SAR', rate: 1, status: v.status },
    ...{ amount, amountSar: amount, allocations, unallocated: 0, memo: '', createdBy: '', createdAt: v.createdAt },
  };
}

/** How the books are cut down to one rep. `gone` are lists of which he gets nothing, whatever else his role may see. */
export function ownBooks(s: Scope, name: string): { rules: Rules; gone: (keyof DB)[] } {
  const { rep, customers, leads, guests, papers } = s,
    mine = (x: { repId?: string }) => !!rep && x.repId === rep,
    /** Who else sold to a customer of his, or visited him, is not his business. */
    nameless = <T extends { repId?: string }>(x: T): T => (x.repId && x.repId !== rep ? { ...x, repId: '' } : x),
    /** What his customers owe and have paid ahead, and the cash that he holds. */
    line = (l: JLine) =>
      l.account === ACC.repCash
        ? !!rep && l.party === rep
        : (l.account === ACC.ar || l.account === ACC.custAdv) && customers.has(l.party ?? '');
  const own = (v: Voucher) => (v.partyType === 'rep' ? !!rep && v.partyId === rep : customers.has(v.partyId) || mine(v));
  return {
    gone: ['weekNotes', 'audit', 'suggestions'],
    rules: {
      customers: {
        keep: c => customers.has(c.id) || guests.has(c.id),
        cut: c => (customers.has(c.id) ? c : guestCustomer(c)),
      },
      leads: { keep: l => leads.has(l.id) || guests.has(l.id), cut: l => (leads.has(l.id) ? l : guestLead(l)) },
      branches: { keep: b => customers.has(b.customerId) },
      invoices: { keep: i => customers.has(i.customerId) || mine(i), cut: nameless },
      creditNotes: { keep: n => customers.has(n.customerId) || papers.has(n.invoiceId) },
      quotes: { keep: q => (q.customerId ? customers.has(q.customerId) : leads.has(q.leadId ?? '')), cut: nameless },
      orders: { keep: o => customers.has(o.customerId), cut: nameless },
      promotions: { cut: p => ({ ...p, replies: p.replies.filter(r => customers.has(r.customerId)) }) },
      visits: { keep: v => mine(v) || (v.leadId ? leads.has(v.leadId) : customers.has(v.customerId)), cut: nameless },
      vouchers: {
        keep: v => own(v) || (v.partyType === 'customer' && v.allocations.some(a => papers.has(a.docId))),
        cut: v => (own(v) ? nameless(v) : share(v, papers)),
      },
      journal: { keep: j => j.lines.some(line), cut: j => ({ ...j, memo: '', lines: j.lines.filter(line) }) },
      reps: { keep: r => !!rep && r.id === rep },
      vehicles: { keep: v => !!rep && v.assignedTo === rep },
      vanStock: { keep: mine },
      commissions: {
        keep: x => x.lines.some(mine),
        cut: x => {
          const lines = x.lines.filter(mine);
          return { ...x, lines, total: sumBy(lines, l => l.commission) };
        },
      },
      tasks: { keep: t => (!!name && t.owner.trim() === name) || /مناديب|مندوب[يو]ن/.test(t.owner) },
      plan: { cut: p => ({ ...p, goal: NaN }) },
    },
  };
}
/** Orders of the other customers that wait for goods, without a name or a price. */
export const othersOf = (db: DB, s: Scope): NonNullable<DB['others']> => {
  const list = db.orders.filter(o => (o.status === 'new' || o.status === 'picking') && !s.customers.has(o.customerId));
  if (!list.length) return [];
  const life = new Map(db.customers.map(c => [c.id, c.minShelfPct]));
  return list.map(({ id, deliveryDate, customerId, lines }) => ({
    id,
    deliveryDate,
    minShelfPct: life.get(customerId) ?? 0,
    lines: lines.map(({ productId, qty }) => ({ productId, qty })),
  }));
};
/** What is on its way to the warehouse, for people who do not get the shipments themselves. */
export const roadOf = (db: Pick<DB, 'shipments'>): NonNullable<DB['road']> =>
  db.shipments
    .filter(s => s.status !== 'delivered')
    .map(s => ({
      id: s.id,
      eta: s.eta,
      lots: lotsOf(s).map(({ productId, expiryDate, cartons }) => ({ productId, expiryDate, cartons })),
    }));

// ---------- what he may enter ----------
/** What a rep can see for himself at the shop. Prices, credit and whose customer he is are settled in the office. */
const SEEN: (keyof Customer)[] = [
  'city',
  'district',
  'lat',
  'lon',
  'pinned',
  'phone',
  'contact',
  'owner',
  'accountant',
  'accountantPhone',
  'visitDays',
  'vatNo',
  'crNo',
  'note',
];
export const STRANGER = 'هذا العميل ليس من عملائك';

/** The last nine digits of a phone are the same however it was written: with a zero in front, with 966, or with neither. */
const digits = (phone?: string) => {
  const d = normalizeDigits(phone ?? '').replace(/\D/g, '');
  return d.length < 9 ? '' : d.slice(-9);
};
type Known = Partial<Pick<Customer, 'phone' | 'vatNo' | 'crNo'>>;
/** Two reps with one customer is what a company argues about, so his number tells it, but not whose customer he is. */
function taken(s: Scope, db: DB, x: Known) {
  const phone = digits(x.phone),
    same = (y: Known) =>
      (phone && digits(y.phone) === phone) || (x.vatNo && y.vatNo === x.vatNo) || (x.crNo && y.crNo === x.crNo);
  return (
    (db.customers.some(c => !s.customers.has(c.id) && same(c)) ||
      db.leads.some(l => l.stage !== 'lost' && !s.leads.has(l.id) && same(l))) &&
    'هذا العميل مسجل في النظام عند غيرك. راجع الإدارة'
  );
}

type Reason = string | false;
type Check = (p: any, my: { db: DB; scope: Scope; customer: (id: unknown) => Reason; lead: (id: unknown) => Reason }) => Reason;
const order: Check = (p, { db, customer }) => customer(db.orders.find(o => o.id === p.id)?.customerId),
  quote: Check = (p, { db, customer, lead }) => {
    const q = db.quotes.find(x => x.id === p.id);
    return q?.leadId && !q.customerId ? lead(q.leadId) : customer(q?.customerId);
  },
  visit: Check = (p, { db, scope, customer, lead }) => {
    const v = db.visits.find(x => x.id === p.id);
    return v?.repId === scope.rep ? false : v?.leadId ? lead(v.leadId) : customer(v?.customerId);
  },
  /** With whom a contact is. */
  party: Check = (v, { customer, lead }) => (v.leadId ? lead(v.leadId) : customer(v.customerId));

/**
 * The entries of a rep, each with the question whether it is about something of his. One that is not here he cannot make as soon as
 * it has to do with sales, customers or money, whatever his role was given.
 */
const OWN: Record<string, Check> = {
  invoice: (p, my) => my.customer(p.customerId),
  creditNote: (p, my) => my.customer(my.db.invoices.find(i => i.id === p.invoiceId)?.customerId),
  quoteSave: (p, my) => (p.quote.leadId && !p.quote.customerId ? my.lead(p.quote.leadId) : my.customer(p.quote.customerId)),
  quoteClose: quote,
  orderSave: (p, my) => my.customer(p.order.customerId),
  orderSplit: order,
  orderCancel: order,
  orderBack: order,
  // The cash goes into the hands of the rep whose order it is
  orderPost: (p, my) =>
    order(p, my) ||
    (p.channel === 'van' &&
      my.db.orders.find(o => o.id === p.id)?.repId !== my.scope.rep &&
      'الطلب مسجل باسم مندوب آخر. تصدر فاتورته من المكتب'),
  promoReply: (p, my) => my.customer(p.customerId),
  repCollect: (p, my) => my.customer(p.customerId),

  customerAdd: (p, my) => taken(my.scope, my.db, p),
  customerSave: (p, my) => {
    const c = my.db.customers.find(x => x.id === p.id) as Record<string, unknown> | undefined,
      // A name can be put right until the office has looked at the new account
      may = (k: string) =>
        SEEN.includes(k as keyof Customer) ||
        (k === 'name' && c?.status === 'new') ||
        JSON.stringify(p.patch[k]) === JSON.stringify(c?.[k]);
    return my.customer(p.id) || (!Object.keys(p.patch).every(may) && 'هذه البيانات تُعدّل من المكتب');
  },
  customerStatus: (p, my) => my.customer(p.id),
  branchSave: (p, my) => my.customer(p.branch.customerId),
  leadSave: (p, my) => (p.lead.id ? my.lead(p.lead.id) : taken(my.scope, my.db, p.lead)),
  leadLost: (p, my) => my.lead(p.id),
  leadConvert: (p, my) => my.lead(p.id) || taken(my.scope, my.db, p.customer),

  visitAdd: (p, my) => party(p.visit, my),
  visitPlan: (p, my) => p.visits.map((v: unknown) => party(v, my)).find(Boolean) ?? false,
  visitArrive: visit,
  visitClose: visit,
  visitMove: visit,
  optimiseRoute: () => false,
};
/** Whether a rep can make an entry of this kind at all, as far as it is not about the warehouse, the papers or the like. */
export const isOwnOp = (op: string) => Object.hasOwn(OWN, op);
/** Why this entry is not one for this rep, or false when it is. */
export function notMine(db: DB, rep: string | undefined, op: string, p: unknown): Reason {
  if (!isOwnOp(op)) return false;
  if (!rep) return 'حسابك غير مربوط ببطاقة مندوب. يربطه المدير من صفحة المستخدمين';
  const scope = scopeOf(db, rep);
  return OWN[op](p, {
    db,
    scope,
    customer: id => !scope.customers.has(id as string) && STRANGER,
    lead: id => !scope.leads.has(id as string) && STRANGER,
  });
}

/** An account that a rep opens starts without credit and with the usual prices. The office looks at it and gives it more. */
const fresh = (c: Customer, repId: string): Customer => ({
  ...c,
  repId,
  creditLimit: 0,
  termsDays: 0,
  priceList: defaultPriceList(c.type),
  minShelfPct: c.type === 'هايبر ماركت' ? 66 : 0,
  status: 'new',
});
/** What a rep enters is in his name, whatever came with it, and the cash of a sale stays with him until he hands it over. */
export function inMyName(repId: string, op: string, p: any): any {
  switch (op) {
    case 'invoice':
      return { ...p, repId, channel: 'van' };
    case 'quoteSave':
      return { ...p, quote: { ...p.quote, repId } };
    case 'orderSave':
      return { ...p, order: { ...p.order, repId } };
    case 'visitAdd':
      return { ...p, visit: { ...p.visit, repId } };
    case 'visitPlan':
    case 'optimiseRoute':
    case 'repCollect':
      return { ...p, repId };
    case 'leadSave':
      return { ...p, lead: { ...p.lead, repId } };
    case 'customerAdd':
      return fresh(p, repId);
    case 'leadConvert':
      return { ...p, customer: fresh(p.customer, repId) };
  }
  return p;
}
