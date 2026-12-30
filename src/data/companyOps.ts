import type {
  Account,
  Branch,
  Company,
  Customer,
  DB,
  Lead,
  PlanTask,
  Product,
  Promotion,
  Rep,
  SalesPlan,
  Supplier,
  Visit,
} from './types';
import type { Run } from './opsKit';
import { ACC, nextSeq, openReceivables, openStock, postJE, type OpenDue, type StockLine } from './engine';
import { OPENING_CASH, openingCash } from '../lib/accounts';
import { arCount, arCustomers, arInvoices, arItems, arReps, arVisits } from '../lib/ar';
import { monogram } from '../lib/reps';
import { r2, sumBy } from '../lib/num';

/** What an import brings in. It is already in the shape of the system: the log keeps this, not the rows of the Excel file. */
export interface CompanyData {
  company?: Partial<Company>;
  plan?: Partial<SalesPlan>;
  products?: Product[];
  /** Stock that is on the shelves now, with its expiry dates; what has no date yet waits in `pending`. */
  opening?: StockLine[];
  pending?: NonNullable<DB['pendingStock']>;
  reps?: Rep[];
  suppliers?: Supplier[];
  customers?: Customer[];
  branches?: Branch[];
  leads?: Lead[];
  visits?: Omit<Visit, 'id'>[];
  tasks?: PlanTask[];
  promotions?: Promotion[];
  dues?: OpenDue[];
}

/** Decisions people take inside the system. A second import of the same record leaves them as they are. */
const KEEP: Record<string, readonly string[]> = {
  customers: ['status', 'papers', 'lat', 'lon', 'visitDays', 'minShelfPct', 'since'],
  products: ['minStock', 'icon', 'color', 'color2', 'shelfLifeMonths', 'active'],
  reps: ['color', 'avatar', 'lat', 'lon', 'online'],
  leads: ['stage', 'closedAt', 'customerId'],
  tasks: ['status', 'from', 'to'],
};
const isEmpty = (v: unknown) => v === undefined || v === '' || v === 0 || (Array.isArray(v) && !v.length);
/** Adds new records and completes the ones that are there. An empty cell never wipes what someone typed in the system. */
function merge<T extends { id: string }>(list: T[], items: T[] = [], keep: readonly string[] = []) {
  const at = new Map(list.map(x => [x.id, x]));
  for (const x of items) {
    const old = at.get(x.id);
    if (!old) {
      list.push(x);
      at.set(x.id, x);
    } else Object.assign(old, Object.fromEntries(Object.entries(x).filter(([k, v]) => !isEmpty(v) && !keep.includes(k))));
  }
}
const sameVisit = (a: Omit<Visit, 'id'>, b: Omit<Visit, 'id'>) =>
  a.date === b.date && a.repId === b.repId && a.customerId === b.customerId && a.leadId === b.leadId && a.goal === b.goal;

function addCompanyData(db: DB, p: CompanyData, today: string) {
  Object.assign(db.company, p.company);
  Object.assign(db.plan, p.plan);
  merge(db.reps, p.reps, KEEP.reps);
  merge(db.suppliers, p.suppliers);
  merge(db.products, p.products, KEEP.products);
  merge(db.customers, p.customers, KEEP.customers);
  merge(db.branches, p.branches);
  merge(db.leads, p.leads, KEEP.leads);
  merge(db.tasks, p.tasks, KEEP.tasks);
  merge(db.promotions, p.promotions);
  const visits = (p.visits ?? []).filter(v => !db.visits.some(o => sameVisit(o, v)));
  for (const v of visits) db.visits.push({ ...v, id: nextSeq(db, 'VS', today, 'VS', 5) });
  if (p.dues?.length) openReceivables(db, p.dues, today);
  if (p.opening?.length) openStock(db, p.opening, today);
  if (p.pending?.length) db.pendingStock = [...(db.pendingStock ?? []), ...p.pending];
  const parts: [number | undefined, (n: number) => string][] = [
    [p.products?.length, arItems],
    [p.customers?.length, arCustomers],
    [p.reps?.length, arReps],
    [p.branches?.length, n => arCount(n, ['معرض', 'معرضان', 'معارض', 'معرضاً'])],
    [p.leads?.length, n => arCount(n, ['عميل محتمل', 'عميلان محتملان', 'عملاء محتملين', 'عميلاً محتملاً'])],
    [visits.length, arVisits],
    [p.dues?.length, arInvoices],
    [p.tasks?.length, n => arCount(n, ['مهمة', 'مهمتان', 'مهام', 'مهمة'])],
  ];
  return (
    parts
      .filter(([n]) => n)
      .map(([n, say]) => say(n!))
      .join('، ') || 'بدون بيانات'
  );
}

/** Adds an account, or changes the name of one. The code never changes, because the entries are kept under it. */
function saveAccount(db: DB, x: { code: string; name: string; parent?: string }) {
  const name = x.name.trim(),
    old = db.accounts.find(a => a.code === x.code);
  if (!name) throw new Error('اكتب اسم الحساب');
  if (/^[\d\s.,٠-٩]+$/.test(name)) throw new Error(`${name} رقم، اكتب اسماً للحساب`);
  if (db.accounts.some(a => a.name === name && a.code !== x.code)) throw new Error(`يوجد حساب باسم ${name}`);
  if (old) {
    old.name = name;
    return;
  }
  const group = db.accounts.find(a => a.code === x.parent && a.isGroup);
  if (!group) throw new Error('اختر المجموعة التي يتبع لها الحساب');
  if (!/^\d{4,6}$/.test(x.code)) throw new Error('رمز الحساب من 4 إلى 6 أرقام');
  const a: Account = { code: x.code, name, type: group.type, parent: group.code };
  db.accounts.push(a);
  db.accountIndex?.add(a.code);
}

export const COMPANY_OPS: Record<string, Run> = {
  companyStart(db, p: CompanyData, { today }) {
    if (db.mode !== 'company') throw new Error('هذه العملية لبيانات الشركة فقط');
    db.started = today;
    const what = addCompanyData(db, p, today);
    return { message: 'تم فتح النظام ببيانات الشركة', log: ['بدء العمل على النظام', 'شركة', 'START', what] };
  },
  companyImport(db, p: CompanyData, { today }) {
    if (db.mode !== 'company') throw new Error('افتح بيانات الشركة أولاً');
    const what = addCompanyData(db, p, today);
    return { message: `تم إدخال ${what}`, log: ['استيراد من إكسل', 'شركة', 'IMPORT', what] };
  },
  companySave(db, p: { company: Partial<Company>; me?: { name: string; title: string } }) {
    Object.assign(db.company, p.company);
    if (p.me) {
      db.me = { ...p.me, avatar: monogram(p.me.name) };
      const u = db.users.find(x => x.id === 'U-01');
      if (u) Object.assign(u, { name: p.me.name, email: p.company.email ?? u.email });
    }
    return { message: 'تم حفظ بيانات الشركة', log: ['تعديل بيانات الشركة', 'شركة', 'COMPANY', db.company.name] };
  },
  accountSave(db, p: { account: { code: string; name: string; parent?: string } }) {
    const isNew = !db.accounts.some(a => a.code === p.account.code);
    saveAccount(db, p.account);
    return {
      ref: p.account.code,
      message: isNew ? `تمت إضافة الحساب ${p.account.code}` : 'تم حفظ اسم الحساب',
      log: [isNew ? 'إضافة حساب' : 'تعديل اسم حساب', 'دليل الحسابات', p.account.code, p.account.name],
    };
  },
  /** What was in the cash box and the banks on the first day. Entering it again posts only the difference. */
  openBalances(
    db,
    p: { accounts: { code: string; name: string; parent?: string }[]; lines: { account: string; amount: number }[] },
    { today },
  ) {
    for (const a of p.accounts) saveAccount(db, a);
    const before = openingCash(db),
      lines = p.lines
        .map(l => ({ account: l.account, v: r2(l.amount - (before.get(l.account) ?? 0)) }))
        .filter(l => l.v)
        .map(l => ({ account: l.account, debit: Math.max(0, l.v), credit: Math.max(0, -l.v) })),
      net = r2(sumBy(lines, l => l.debit - l.credit));
    if (lines.length)
      postJE(db, {
        date: today,
        user: db.me.name,
        memo: before.size ? 'تعديل أرصدة الصندوق والبنوك أول المدة' : 'أرصدة الصندوق والبنوك أول المدة',
        source: { kind: 'opening', ref: OPENING_CASH },
        lines: [...lines, { account: ACC.capital, debit: Math.max(0, -net), credit: Math.max(0, net) }],
      });
    const total = r2(sumBy(p.lines, l => l.amount));
    return {
      message: 'تم حفظ أرصدة البداية',
      log: ['أرصدة أول المدة', 'قيد', OPENING_CASH, `${total.toLocaleString('en-US')} ر.س`],
    };
  },
};
