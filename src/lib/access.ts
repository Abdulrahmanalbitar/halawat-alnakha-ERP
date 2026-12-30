import type { DB, Role } from '../data/types';
import { ACC } from '../data/engine';
import { priceFor } from './customers';
import { mostOff } from './offers';

/**
 * Who may see and do what. The company's server and the screens both use this file: the server cuts out what a person may not see
 * before the books leave it, and refuses what a person may not do; the screens leave out the pages and buttons that would not work.
 */
export type Perm = 'view' | 'create' | 'approve' | 'delete';
/** Nobody works on what they cannot see, so every other permission counts only together with the first. */
export const can = (role: Role | undefined, module: string, perm: Perm = 'view') =>
  !!role && (role.id === 'admin' || ['view', perm].every(x => role.perms[module]?.includes(x as Perm)));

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
  commissions: 'distribution.approve|finance.view|hr.view',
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

/** The books as this person may see them. The manager sees them as they are. */
export function viewFor(db: DB, role: Role | undefined): DB {
  if (role?.id === 'admin') return db;
  const v = { ...db, seq: {} } as DB,
    hidden: string[] = [];
  for (const [k, need] of Object.entries(LISTS) as [keyof DB, Need][])
    if (!has(role, need)) {
      (v as unknown as Record<string, unknown>)[k] = [];
      hidden.push(k);
    }
  if (!has(role, 'settings.view')) v.roles = role ? [role] : [];

  if (!has(role, 'finance.view')) {
    hidden.push('journal');
    const open = new Set(PARTY.filter(([, need]) => has(role, need)).map(([a]) => a));
    v.journal = db.journal.flatMap(j => {
      const lines = j.lines.filter(l => open.has(l.account));
      return lines.length ? [{ ...j, memo: '', lines }] : [];
    });
    v.vouchers = db.vouchers.filter(x => VOUCHERS[x.partyType] && has(role, VOUCHERS[x.partyType]));
  }
  if (!has(role, COST)) {
    hidden.push('cost');
    v.products = v.products.map(p => hide(p, ['cost', 'costUsd']));
    v.batches = v.batches.map(b => hide(b, ['unitCost']));
    v.pendingStock = v.pendingStock?.map(x => hide(x, ['unitCost']));
    v.pos = v.pos.map(o => ({ ...o, lines: o.lines.map(l => hide(l, ['priceUsd'])) }));
    v.shipments = v.shipments.map(s => ({
      ...hide(s, ['goodsUsd']),
      pallets: s.pallets.map(p => hide(p, ['priceUsd'])),
      costs: s.costs.map(c => hide(c, ['amount', 'vatRecoverable'])),
      count: s.count && {
        ...hide(s.count, ['loss']),
        claim: undefined,
        lines: s.count.lines.map(l => hide(l, ['unitCost'])),
      },
    }));
    v.invoices = v.invoices.map(i => hide(i, ['cost']));
  }
  if (!has(role, MONEY)) {
    hidden.push('money');
    const line = <T extends { price: number }>(l: T) => hide(l, ['price']);
    v.invoices = v.invoices.map(i => ({
      ...hide(i, ['subtotal', 'discount', 'net', 'vat', 'total', 'cost']),
      lines: i.lines.map(line),
    }));
    v.creditNotes = v.creditNotes.map(n => ({ ...hide(n, ['net', 'vat', 'total', 'applied']), lines: n.lines.map(line) }));
    v.orders = v.orders.map(o => ({ ...o, lines: o.lines.map(line) }));
    v.visits = v.visits.map(x => hide(x, ['amount']));
    v.customers = v.customers.map(c => hide(c, ['creditLimit', 'termsDays']));
    v.reps = v.reps.map(r => hide(r, ['target', 'commissionPct']));
    v.plan = hide(db.plan, ['goal']);
  }
  // A paper that is about to expire names the employee; the rest of the file stays with the people who pay the salaries
  if (!has(role, 'hr.view'))
    v.employees = v.employees.map(e => ({
      ...hide(e, ['basic', 'housing', 'transport', 'other']),
      iban: '',
      idNo: '',
      phone: '',
    }));
  v.hidden = hidden;
  return v;
}
export const seesCost = (role: Role | undefined) => has(role, COST);
/** Whether a figure (`cost`, `money`) or a list is in the books this person got. */
export const sees = (db: DB, what: 'cost' | 'money' | keyof DB) => !db.hidden?.includes(what);

// ---------- what a person may do ----------
/** What each operation takes. An operation that is not in this list is refused, so a new one has to be added here. */
const NEEDS: Record<string, Need | Need[]> = {
  invoice: 'sales.create|pos.create',
  orderInvoice: 'sales.create',
  orderStatus: 'sales.create|inventory.create',
  quoteToOrder: 'sales.create',
  creditNote: 'sales.approve',
  zatcaResubmit: 'sales.create|finance.create',
  promoAdd: 'sales.approve',
  promoEnd: 'sales.approve',
  promoReply: 'sales.create|customers.create',
  priceUpdate: 'sales.approve',

  customerAdd: 'customers.create',
  customerSave: 'customers.create|customers.approve',
  customerStatus: 'customers.approve',
  branchSave: 'customers.create|distribution.create',
  leadSave: 'customers.create|distribution.create',
  leadLost: 'customers.create|distribution.create',
  leadConvert: 'customers.create',

  visitAdd: 'distribution.create|customers.create',
  visitClose: 'distribution.create|customers.create',
  visitMove: 'distribution.create|customers.create',
  optimiseRoute: 'distribution.create',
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

/** What decides how much a customer may owe. */
const RISK = ['creditLimit', 'termsDays', 'status'] as const;
/** Asked for on top, when an entry goes further than the everyday kind. */
const MORE: Record<string, (p: any, db: DB) => (Need | false | undefined)[]> = {
  invoice: (p, db) => {
    const c = db.customers.find(x => x.id === p.customerId),
      under = (l: { productId: string; qty: number; price: number; discPct?: number }) =>
        l.price <
          priceFor(
            db.products.find(x => x.id === l.productId),
            c,
          ) -
            0.005 || (l.discPct ?? 0) > mostOff(db, l.productId, l.qty) + 0.01;
    return [p.channel === 'pos' ? 'pos.create' : 'sales.create', p.items?.some(under) && 'sales.approve'];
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
        ? [NEEDS[x]].flat().every(n => has(role, n))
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
export const NOT_ALLOWED = 'ليست لديك صلاحية لهذه العملية';
