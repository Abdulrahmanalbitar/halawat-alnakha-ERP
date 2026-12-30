import type { DB, SalesPlan } from '../types';
import { D } from '../../lib/dates';
import { CHART } from './coa';
import { COMPANY, ROLES, WAREHOUSES } from './master';

export const PLAN_RULES: SalesPlan = {
  goal: 0,
  workDays: 24,
  reviewDay: 4,
  commissionBase: 'sales',
  remindDays: 5,
  fast: 0.5,
  medium: 0.2,
};

/** A company with its chart of accounts, warehouse, roles and rules, and no movement yet. */
export function emptyDB(): DB {
  const accounts = CHART.map(a => ({ ...a }));
  return {
    mode: 'demo',
    me: { name: 'سامر الحلبي', title: 'المدير العام', avatar: 'سح' },
    company: { ...COMPANY },
    accounts,
    accountIndex: new Set(accounts.filter(a => !a.isGroup).map(a => a.code)),
    journal: [],
    products: [],
    batches: [],
    warehouses: WAREHOUSES.map(w => ({ ...w })),
    moves: [],
    stocktakes: [],
    suppliers: [],
    pos: [],
    shipments: [],
    // Walk-in sales need a customer record from the first day
    customers: [
      {
        id: 'C-0001',
        name: 'عميل نقدي (معرض المستودع)',
        type: 'بقالة',
        city: 'الرياض',
        district: 'المنطقة الصناعية',
        lat: 24.6,
        lon: 46.79,
        repId: '',
        creditLimit: 0,
        termsDays: 0,
        phone: '—',
        contact: '—',
        priceList: 'retail',
        minShelfPct: 0,
        status: 'active',
        since: D(-900),
        visitDays: [],
      },
    ],
    invoices: [],
    creditNotes: [],
    quotes: [],
    orders: [],
    promotions: [],
    vouchers: [],
    bills: [],
    reps: [],
    vehicles: [],
    vanStock: [],
    visits: [],
    branches: [],
    leads: [],
    plan: { ...PLAN_RULES },
    weekNotes: [],
    tasks: [],
    commissions: [],
    employees: [],
    payroll: [],
    attendance: [],
    leaves: [],
    compliance: [],
    suggestions: [],
    audit: [],
    users: [],
    roles: ROLES.map(r => ({ ...r, perms: { ...r.perms } })),
    seq: {},
  };
}

/** What the demo's chart, shelves and bank accounts are called before the company gives them its own names. */
const PLAIN: Record<string, string> = { '1111': 'البنك - الحساب الجاري', '1301': 'مخزون البضاعة', '1310': 'بضاعة في الطريق' };
/** The starting point of a real company: everything above, with its own details still to be filled in. */
export function companyDB(): DB {
  const db = emptyDB(),
    accounts = db.accounts.filter(a => a.code !== '1112').map(a => ({ ...a, name: PLAIN[a.code] ?? a.name })),
    main = db.warehouses[0];
  return {
    ...db,
    mode: 'company',
    accounts,
    accountIndex: new Set(accounts.filter(a => !a.isGroup).map(a => a.code)),
    me: { name: 'مدير النظام', title: 'صلاحيات كاملة', avatar: 'م' },
    // Not counted from today: the books have to read the same on every later day
    customers: db.customers.map(c => ({ ...c, since: '2024-01-01' })),
    company: { ...db.company, vatNo: '', crNo: '', address: '', phone: '', email: '', invoiceNote: '' },
    warehouses: [
      {
        ...main,
        name: 'المستودع الرئيسي',
        type: '',
        areaM2: 0,
        tempRange: '',
        zones: main.zones.map(z => ({ ...z, name: `المنطقة ${z.id}`, temp: '' })),
      },
    ],
    users: [
      {
        id: 'U-01',
        name: 'مدير النظام',
        email: '',
        role: 'admin',
        status: 'active',
        lastLogin: 'الآن',
        mfa: false,
        avatar: 'م',
      },
    ],
  };
}
