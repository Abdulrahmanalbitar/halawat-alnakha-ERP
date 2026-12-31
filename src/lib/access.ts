import type { Customer, DB, OrderLine, Quote, Role } from '../data/types';
import { ACC } from '../data/engine';
import { defaultPriceList, priceFor } from './customers';
import { TODAY } from './dates';
import { newsOf } from './news';
import { mostOff } from './offers';
import { ALWAYS, OWN_ONLY, isOwnOp, notMine, othersOf, ownBooks, roadOf, scopeOf, type Scope } from './own';

/**
 * Who may see and do what. The company's server and the screens both use this file: the server cuts out what a person may not see
 * before the books leave it, and refuses what a person may not do; the screens leave out the pages and buttons that would not work.
 */
export type Perm = 'view' | 'create' | 'approve' | 'delete';
/** What this role has in a part of the system. A rep always has the pages that he works with, because they show him only what is his. */
export const isGiven = (role: Role, module: string, perm: Perm) =>
  role.id === 'admin'
    ? module !== 'my'
    : !!role.perms[module]?.includes(perm) || (role.id === OWN_ONLY && !!ALWAYS[module]?.includes(perm));
/** Nobody works on what they cannot see, so every other permission counts only together with the first. */
export const can = (role: Role | undefined, module: string, perm: Perm = 'view') =>
  !!role && isGiven(role, module, 'view') && isGiven(role, module, perm);

/** Permissions in words: `sales.create|pos.create` asks for one of the two, a list of such texts asks for each of them. */
type Need = string;
const has = (role: Role | undefined, need: Need) =>
  need.split('|').some(x => {
    const [module, perm] = x.split('.');
    return x === 'admin' ? role?.id === 'admin' : can(role, module, perm as Perm);
  });

// ---------- what a person may see ----------
/** Which part of the system a page belongs to. */
export function moduleOf(path: string) {
  const [, first, second] = path.split('?')[0].split('/');
  if (first === 'sales' && second === 'pos') return 'pos';
  if (first === 'import') return 'settings';
  return !first || first === 'assistant' ? 'dashboard' : first;
}
/** Pages that ask for more than a look at their part of the system: forms, and pages that say nothing without their figures. */
const PAGES: [page: RegExp, op: string][] = [
  [/^\/distribution(\/plan)?$/, 'money'],
  [/^\/distribution\/app$/, 'distribution.create'],
  [/^\/inventory\/receive$/, 'stockOpening'],
  [/^\/finance\/vouchers\/new$/, 'voucher'],
  [/^\/shipments\/(new|[^/]+\/edit)$/, 'shipmentSave'],
  [/^\/shipments\/[^/]+\/receive$/, 'receiveShipment'],
  [/^\/import$/, 'admin'],
];
/** Everyone has a page for his own password and devices; the others belong to a part of the system. */
export const mayOpen = (role: Role | undefined, path: string) => {
  const page = path.split('?')[0].replace(/\/+$/, '');
  return (
    page.startsWith('/account') || (can(role, moduleOf(page)) && PAGES.every(([p, op]) => !p.test(page) || mayTry(role, op)))
  );
};

/** What goods cost, and so what they earn. */
const COST: Need = 'purchasing.view|finance.view',
  /** What customers pay and owe. */
  MONEY: Need = 'sales.view|pos.view|customers.view|finance.view',
  GOODS: Need = `${MONEY}|distribution.view|inventory.view|purchasing.view|shipments.view`;
/** Lists that only some people get. The others get nothing of them, not even how many there are. */
const LISTS: Partial<Record<keyof DB, Need>> = {
  products: `${GOODS}|compliance.view`,
  batches: GOODS,
  promotions: `${MONEY}|inventory.view`,
  customers: `${MONEY}|distribution.view|inventory.view`,
  reps: `${MONEY}|distribution.view|inventory.view|hr.view`,
  accounts: 'finance.view',
  bills: COST,
  pos: `${COST}|shipments.view|inventory.view`,
  shipments: `${COST}|shipments.view|inventory.view`,
  suppliers: `${COST}|shipments.view|inventory.view|compliance.view`,
  moves: 'inventory.view',
  stocktakes: 'inventory.view',
  pendingStock: 'inventory.view',
  invoices: `${MONEY}|inventory.view`,
  creditNotes: `${MONEY}|inventory.view`,
  quotes: 'sales.view|customers.view',
  orders: 'sales.view|customers.view|inventory.view',
  branches: 'customers.view|distribution.view',
  leads: 'customers.view|distribution.view',
  visits: 'customers.view|distribution.view|sales.view',
  vehicles: 'distribution.view|compliance.view',
  vanStock: 'distribution.view|inventory.view',
  weekNotes: 'distribution.view',
  tasks: 'distribution.view',
  commissions: 'distribution.approve|finance.view|hr.view|my.view',
  employees: 'hr.view|compliance.view',
  payroll: 'hr.view',
  attendance: 'hr.view',
  leaves: 'hr.view',
  compliance: 'compliance.view|hr.view',
  suggestions: 'admin',
  audit: 'settings.view',
  users: 'settings.view',
};
/** Balances of these accounts belong to customers, reps and suppliers, so the people who work with them need the lines. */
const PARTY: [account: string, need: Need][] = [
  [ACC.ar, MONEY],
  [ACC.custAdv, MONEY],
  [ACC.repCash, MONEY],
  [ACC.ap, COST],
  [ACC.advSupplier, COST],
];
const VOUCHERS: Record<string, Need> = { customer: MONEY, rep: MONEY, supplier: COST };

/** A hidden figure becomes NaN: whatever is worked out from it shows as a dash, and never as a zero. */
const hide = <T extends object>(x: T, keys: (keyof T)[]): T => {
  const y = { ...x };
  for (const k of keys) if (y[k] !== undefined) y[k] = NaN as T[keyof T];
  return y;
};

/** What is done with a list, or with another part of the books, before it reaches someone. */
export interface Rule {
  /** The records he gets. */
  keep?: (x: any) => boolean;
  /** What is left of each of them. */
  cut?: (x: any) => unknown;
}
/** He gets nothing of this list. */
export const NONE: Rule = { keep: () => false };
export interface Lens {
  /** Lists and kinds of figures that were taken out. Without it everything is shown as it is. */
  hidden?: string[];
  rules: Map<string, Rule>;
  /** Worked out from all the books for someone who does not get the records themselves. */
  made: Map<string, (db: DB) => unknown>;
}
/** How someone with this role looks at the books. The manager sees them as they are, and a rep sees what is in `own`. */
export function lensOf(role: Role | undefined, own?: { scope: Scope; name: string }): Lens {
  const rules = new Map<string, Rule>(),
    made: Lens['made'] = new Map();
  if (role?.id === 'admin') return { rules, made };
  type Of<K extends keyof DB> = NonNullable<DB[K]> extends (infer R)[] ? R : DB[K];
  const hidden: string[] = [],
    keep = <K extends keyof DB>(k: K, f: (x: Of<K>) => boolean) => {
      if (rules.get(k) !== NONE) rules.set(k, { ...rules.get(k), keep: f });
    },
    cut = <K extends keyof DB>(k: K, f: (x: Of<K>) => unknown) => {
      const r = rules.get(k),
        before = r?.cut;
      if (r !== NONE) rules.set(k, { ...r, cut: before ? x => f(before(x) as Of<K>) : f });
    };

  for (const [k, need] of Object.entries(LISTS) as [keyof DB, Need][])
    if (!has(role, need)) {
      rules.set(k, NONE);
      hidden.push(k);
    }
  cut('seq', () => ({}));
  if (!has(role, 'settings.view')) keep('roles', r => r.id === role?.id);

  if (!has(role, 'finance.view')) {
    hidden.push('journal');
    const open = new Set(PARTY.filter(([, need]) => has(role, need)).map(([a]) => a));
    keep('journal', j => j.lines.some(l => open.has(l.account)));
    cut('journal', j => ({ ...j, memo: '', lines: j.lines.filter(l => open.has(l.account)) }));
    keep('vouchers', x => !!VOUCHERS[x.partyType] && has(role, VOUCHERS[x.partyType]));
  }
  if (!has(role, COST)) {
    hidden.push('cost');
    cut('products', p => hide(p, ['cost', 'costUsd']));
    cut('batches', b => hide(b, ['unitCost']));
    cut('pendingStock', x => hide(x, ['unitCost']));
    cut('pos', o => ({ ...o, lines: o.lines.map(l => hide(l, ['priceUsd'])) }));
    cut('shipments', s => ({
      ...hide(s, ['goodsUsd']),
      pallets: s.pallets.map(p => hide(p, ['priceUsd'])),
      costs: s.costs.map(c => hide(c, ['amount', 'vatRecoverable'])),
      count: s.count && {
        ...hide(s.count, ['loss']),
        claim: undefined,
        lines: s.count.lines.map(l => hide(l, ['unitCost'])),
      },
    }));
    cut('invoices', i => hide(i, ['cost']));
  }
  if (!has(role, MONEY)) {
    hidden.push('money');
    const line = <T extends { price: number }>(l: T) => hide(l, ['price']);
    cut('invoices', i => ({
      ...hide(i, ['subtotal', 'discount', 'net', 'vat', 'total', 'cost']),
      lines: i.lines.map(line),
    }));
    cut('creditNotes', n => ({ ...hide(n, ['net', 'vat', 'total', 'applied']), lines: n.lines.map(line) }));
    cut('orders', o => ({ ...o, lines: o.lines.map(l => hide(l, ['price', 'discPct'])) }));
    cut('visits', x => hide(x, ['amount']));
    cut('customers', c => hide(c, ['creditLimit', 'termsDays']));
    cut('reps', r => hide(r, ['target', 'commissionPct']));
    cut('plan', p => hide(p, ['goal']));
  }
  // A paper that is about to expire names the employee; the rest of the file stays with the people who pay the salaries
  if (!has(role, 'hr.view'))
    cut('employees', e => ({ ...hide(e, ['basic', 'housing', 'transport', 'other']), iban: '', idNo: '', phone: '' }));
  // Last, so that it holds whatever else the role may see
  if (role?.id === OWN_ONLY) {
    const scope = own?.scope ?? scopeOf({ customers: [], leads: [], invoices: [], visits: [], vouchers: [] }),
      books = ownBooks(scope, own?.name ?? '');
    for (const k of books.gone) {
      if (rules.get(k) !== NONE) hidden.push(k);
      rules.set(k, NONE);
    }
    for (const [k, r] of Object.entries(books.rules) as [keyof DB, Rule][]) {
      if (r.keep) keep(k, r.keep);
      if (r.cut) cut(k, r.cut);
    }
    made.set('others', db => othersOf(db, scope));
    made.set('news', db => newsOf(db, scope, own?.name ?? '', q => special(db, q).length > 0));
  }
  // Someone who promises goods has to know what is on its way, also when the shipments are not his work
  if (rules.get('shipments') === NONE && rules.get('orders') !== NONE) made.set('road', roadOf);
  return { hidden, rules, made };
}
/** The same for a person: his role, and which rep he is if he is one. */
export function lensFor(db: DB, role: Role | undefined, rep?: string): Lens {
  if (role?.id !== OWN_ONLY) return lensOf(role);
  return lensOf(role, { scope: scopeOf(db, rep), name: db.reps.find(r => r.id === rep)?.name.trim() ?? '' });
}
/** What someone gets of one part of the books: a list, or anything else. */
export function shown(x: unknown, r: Rule | undefined): unknown {
  if (!r) return x;
  if (r === NONE) return [];
  if (!Array.isArray(x)) return x === undefined || !r.cut ? x : r.cut(x);
  const kept = r.keep ? x.filter(r.keep) : x;
  return r.cut ? kept.map(r.cut) : kept;
}
/** The books as they look through a lens. */
export function through(db: DB, { hidden, rules, made }: Lens): DB {
  if (!hidden) return db;
  const v: Record<string, unknown> = { ...db, hidden };
  for (const [k, r] of rules) v[k] = shown(v[k], r);
  for (const [k, make] of made) v[k] = make(db);
  return v as unknown as DB;
}
/** The books as someone with this role may see them. */
export const viewFor = (db: DB, role: Role | undefined, rep?: string) => through(db, lensFor(db, role, rep));
export const seesCost = (role: Role | undefined) => has(role, COST);
/** Whether a figure (`cost`, `money`) or a list is in the books this person got. */
export const sees = (db: DB, what: 'cost' | 'money' | keyof DB) => !db.hidden?.includes(what);

// ---------- what a person may do ----------
/**
 * What each operation takes. An operation that is not in this list is refused, so a new one has to be added here. With `my.create` a
 * rep can make it for his own customers.
 */
const NEEDS: Record<string, Need | Need[]> = {
  invoice: 'sales.create|pos.create',
  quoteSave: 'sales.create',
  quoteClose: 'sales.create',
  orderSave: 'sales.create',
  orderSplit: 'sales.create',
  orderCancel: 'sales.create',
  orderStart: 'inventory.create',
  orderPick: 'inventory.create',
  orderBack: 'sales.create|inventory.create',
  orderPost: 'sales.create',
  creditNote: 'sales.approve',
  zatcaResubmit: 'sales.create|finance.create',
  zatcaAgain: 'sales.create|finance.create',
  zatcaStart: 'admin',
  zatcaStop: 'admin',
  promoAdd: 'sales.approve',
  promoEnd: 'sales.approve',
  promoReply: 'sales.create|customers.create|my.create',
  priceUpdate: 'sales.approve',

  customerAdd: 'customers.create|my.create',
  customerSave: 'customers.create|customers.approve|my.create',
  customerStatus: 'customers.approve',
  branchSave: 'customers.create|distribution.create|my.create',
  leadSave: 'customers.create|distribution.create|my.create',
  leadLost: 'customers.create|distribution.create|my.create',
  leadConvert: 'customers.create|my.create',

  visitAdd: 'distribution.create|customers.create|my.create',
  visitPlan: 'distribution.create|customers.create|my.create',
  visitArrive: 'my.create',
  visitClose: 'distribution.create|customers.create|my.create',
  visitMove: 'distribution.create|customers.create|my.create',
  optimiseRoute: 'distribution.create|my.create',
  repSave: 'distribution.approve',
  planRules: 'distribution.approve',
  weekNote: 'distribution.create',
  taskSave: 'distribution.create',
  commissionApprove: 'distribution.approve',
  commissionPay: 'finance.approve',
  vehicleSave: 'distribution.create',

  productSave: 'inventory.create|purchasing.create|sales.approve',
  minStock: 'inventory.create|purchasing.create',
  stockIn: ['inventory.create', COST],
  stockOpening: 'inventory.create',
  batchMove: 'inventory.create',
  stockStart: 'inventory.create',
  stockCount: 'inventory.create',
  stockCancel: 'inventory.create',
  stockPost: 'inventory.approve',
  batchDates: 'inventory.approve',
  batchStatus: 'inventory.approve',
  dispose: 'inventory.approve',

  supplierSave: 'purchasing.create',
  poAdd: 'purchasing.create',
  poStatus: 'purchasing.create|purchasing.approve',
  shipmentSave: ['shipments.create', COST],
  shipmentDrop: 'shipments.create',
  shipmentLeave: ['shipments.create', COST],
  shipmentRecall: 'shipments.approve',
  shipmentMove: 'shipments.create',
  shipmentDoc: 'shipments.create|compliance.create',
  shipmentCost: 'purchasing.create|finance.create',
  shipmentCostDrop: 'purchasing.approve|finance.delete',
  receiveShipment: ['inventory.create', 'shipments.view|inventory.view'],

  voucher: 'finance.create',
  cancelVoucher: 'finance.delete',
  clearCheque: 'finance.create',
  repCollect: 'my.create',
  repSettle: 'finance.create',
  billAdd: 'finance.create|purchasing.create',
  billCancel: 'finance.delete',
  advanceApply: 'finance.create',
  journal: 'finance.create',
  reverseJournal: 'finance.approve',
  accountSave: 'finance.approve',
  openBalances: 'finance.approve',

  employeeSave: 'hr.create',
  attendanceSave: 'hr.create',
  leaveAdd: 'hr.create',
  leave: 'hr.approve',
  payrollNew: 'hr.create',
  payrollEdit: 'hr.create',
  payroll: 'hr.approve',
  payrollPay: 'finance.approve',

  docSave: 'compliance.create',
  docRenew: 'compliance.create',

  companySave: 'settings.create',
  companyStart: 'admin',
  companyImport: 'admin',
  suggestion: 'admin',
  userAdd: 'admin',
  userStatus: 'admin',
  rolePerm: 'admin',
};
export const OPS = Object.keys(NEEDS);
/**
 * What a rep's role adds to his own work counts only outside the sales: he can be given the warehouse or the company's papers, but
 * nothing that touches the customers and the money of the others.
 */
const barred = (role: Role | undefined, op: string) =>
  role?.id === OWN_ONLY &&
  !isOwnOp(op) &&
  /(^|\|)(sales|pos|customers|distribution|finance)\./.test([NEEDS[op]].flat().join('|'));

type Terms = Pick<OrderLine, 'productId' | 'qty' | 'price' | 'discPct'>;
/** Below the price list of this customer, or with a discount that no running offer gives. */
const under = (db: DB, c: Pick<Customer, 'priceList'> | undefined, l: Terms) =>
  l.price <
    priceFor(
      db.products.find(x => x.id === l.productId),
      c,
    ) -
      0.005 || (l.discPct ?? 0) > mostOff(db, l.productId, l.qty) + 0.01;
/** Who buys: a customer, or a lead at the prices that his kind of shop would get. */
const listOf = (db: DB, x: { customerId?: string; leadId?: string }): Pick<Customer, 'priceList'> | undefined => {
  const lead = db.leads.find(l => l.id === x.leadId);
  return db.customers.find(c => c.id === x.customerId) ?? (lead && { priceList: defaultPriceList(lead.type) });
};
/** The lines with a price that only someone who approves sales can give. What he gave before stays given. */
export const special = <T extends Terms>(db: DB, x: { customerId?: string; leadId?: string; lines?: T[] }, given: Terms[] = []) =>
  (x.lines ?? []).filter(
    l =>
      under(db, listOf(db, x), l) &&
      !given.some(
        g => g.productId === l.productId && g.qty === l.qty && g.price === l.price && (g.discPct ?? 0) === (l.discPct ?? 0),
      ),
  );
/** What a customer was offered in our name. A draft was not, and an offer counts until its last day. */
export const offered = (q: Quote | undefined) => (q && q.status !== 'draft' && q.validTo >= TODAY ? q.lines : []);

/** What decides how much a customer may owe. */
const RISK = ['creditLimit', 'termsDays', 'status'] as const;
/** Asked for on top, when an entry goes further than the everyday kind. */
const MORE: Record<string, (p: any, db: DB) => (Need | false | undefined)[]> = {
  invoice: (p, db) => [
    p.channel === 'pos' ? 'pos.create' : 'sales.create',
    special(db, { customerId: p.customerId, lines: p.items }).length > 0 && 'sales.approve',
  ],
  // A draft with a special price waits for the one who approves it: only his word sends it
  quoteSave: ({ quote, send }, db) => {
    const was = db.quotes.find(q => q.id === quote?.id);
    return [(send || was?.status === 'sent') && special(db, quote ?? {}, offered(was)).length > 0 && 'sales.approve'];
  },
  orderSave: ({ order }, db) => {
    const was = db.orders.find(o => o.id === order?.id),
      given = was?.lines ?? offered(db.quotes.find(q => q.id === order?.quoteId));
    return [special(db, order ?? {}, given).length > 0 && 'sales.approve'];
  },
  // The goods of the first day are the ones in the owner's list. More than that is for whoever approves stock
  stockOpening: (p, db) => {
    const left = new Map(db.pendingStock?.map(x => [x.productId, x.qty]));
    for (const l of p.lines ?? []) left.set(l.productId, (left.get(l.productId) ?? 0) - l.qty);
    return [[...left.values()].some(n => !(n >= 0)) && 'inventory.approve'];
  },
  poAdd: p => [!['draft', 'pending'].includes(p.status) && 'purchasing.approve'],
  poStatus: p => [p.status === 'approved' && 'purchasing.approve'],
  customerAdd: p => [p.creditLimit > 0 && 'customers.approve'],
  leadConvert: p => [p.customer?.creditLimit > 0 && 'customers.approve'],
  customerSave: (p, db) => {
    const c = db.customers.find(x => x.id === p.id);
    return [!!c && RISK.some(k => k in (p.patch ?? {}) && (p.patch[k] ?? 0) !== (c[k] ?? 0)) && 'customers.approve'];
  },
  productSave: (p, db) => [!db.products.some(x => x.id === p.product?.id) && 'purchasing.create|sales.approve'],
  // Paid on the spot: the money leaves the bank with it
  shipmentCost: p => [p.pay && 'finance.create'],
};

/** The role of the person at this screen. Books on a device of one's own have no doorman, so whoever opens them is the manager. */
export const roleOf = (db: DB) => db.roles.find(r => r.id === (db.me.role ?? 'admin'));
/** Figures that a screen asks for by name. */
const FIGURES: Record<string, Need> = { cost: COST, money: MONEY };
/**
 * For a button or a figure on the screen: whether this person can do such a thing at all, or see it. Takes an operation, a
 * permission such as `sales.create`, or `cost` and `money`; a list asks for each of them.
 */
export const mayTry = (role: Role | undefined, op: string | string[]): boolean =>
  [op]
    .flat()
    .every(x =>
      Object.hasOwn(NEEDS, x)
        ? !barred(role, x) && [NEEDS[x]].flat().every(n => has(role, n))
        : Object.hasOwn(FIGURES, x)
          ? has(role, FIGURES[x])
          : (x === 'admin' || x.includes('.')) && has(role, x),
    );
/** Whether an entry of this kind is one that this person can make at all. */
export const mayAct = (role: Role | undefined, op: string) => Object.hasOwn(NEEDS, op) && mayTry(role, op);
/** The same for one entry with all that it says. */
export const mayDo = (role: Role | undefined, op: string, p: unknown, db: DB) =>
  mayAct(role, op) && (MORE[op]?.(p ?? {}, db) ?? []).every(n => !n || has(role, n));
/** Sale prices are set by the people who run the sales, or by the buyer who enters a new item. */
export const setsPrices = (role: Role | undefined, isNew: boolean) =>
  has(role, isNew ? 'sales.approve|purchasing.create' : 'sales.approve');
/** For a rep: why this entry is not about something of his, or false when it is. */
export const notOwn = (db: DB, role: Role | undefined, rep: string | undefined, op: string, p: unknown) =>
  role?.id === OWN_ONLY && notMine(db, rep, op, p);
export const NOT_ALLOWED = 'ليست لديك صلاحية لهذه العملية';
