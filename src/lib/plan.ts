import type {
  CommissionRun,
  Customer,
  DB,
  Invoice,
  Lead,
  LeadHeat,
  LeadStage,
  PlanTask,
  Rep,
  ShelfState,
  Visit,
  VisitGoal,
  VisitKind,
} from '../data/types';
import { VAT } from '../data/engine';
import { TODAY, addDays, addMonths, diffDays, monthEnd, monthKey, monthStart, weekday } from './dates';
import { r2 } from './num';
import { customerMap, firstDay, memo, outstanding } from './selectors';

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'plum' | 'gold';

// ---------- calendar ----------
/** The working week runs from Saturday to Thursday. */
export const weekStart = (d: string) => addDays(d, -((weekday(d) + 1) % 7));
export const isWorkday = (d: string) => weekday(d) !== 5;
export function workdays(from: string, to: string) {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWorkday(d)) n++;
  return n;
}
/** The first day that counts in a period: nothing is expected from before the company began to work on the system. */
const counted = (db: DB, from: string) => (db.started && db.started > from ? db.started : from);
export interface PlanWeek {
  /** Saturday of the week. */
  key: string;
  n: number;
  from: string;
  to: string;
  days: number;
}
/** The working weeks of a month, cut at its first and last day. */
export function weeksOf(month: string): PlanWeek[] {
  const first = monthStart(month),
    last = monthEnd(month),
    out: PlanWeek[] = [];
  for (let s = weekStart(first); s <= last; s = addDays(s, 7)) {
    const from = s < first ? first : s,
      to = addDays(s, 5) > last ? last : addDays(s, 5),
      days = from > to ? 0 : workdays(from, to);
    if (days) out.push({ key: s, n: out.length + 1, from, to, days });
  }
  return out;
}

// ---------- performance ----------
export interface Perf {
  /** Net of VAT, discounts and returns. */
  sales: number;
  /** Money received, VAT included: cash and card sales, and receipts from the rep's customers. */
  collected: number;
  invoices: number;
  contacts: number;
  orders: number;
  samples: number;
  newCustomers: number;
}
/** Whether a visit or a call ended with a sale: goods on the spot, or an order that is delivered later. */
export const tookOrder = (v: Pick<Visit, 'invoiceId' | 'orderId'>) => !!(v.invoiceId || v.orderId);
const noPerf = (): Perf => ({ sales: 0, collected: 0, invoices: 0, contacts: 0, orders: 0, samples: 0, newCustomers: 0 });
/** Everything a rep did between two dates, read from the invoices, receipts, visits and customer files. */
export function computePerf(db: DB, from: string, to: string) {
  const m = new Map<string, Perf>(db.reps.map(r => [r.id, noPerf()])),
    within = (d: string) => d >= from && d <= to,
    repOf = new Map(db.customers.map(c => [c.id, c.repId])),
    inv = new Map(db.invoices.map(i => [i.id, i]));
  for (const i of db.invoices) {
    const x = i.repId ? m.get(i.repId) : undefined;
    if (!x || i.status !== 'posted' || !within(i.date)) continue;
    x.sales += i.net;
    x.invoices++;
    if (i.payment !== 'credit') x.collected += i.total;
  }
  for (const c of db.creditNotes) {
    const i = inv.get(c.invoiceId),
      x = m.get(i?.repId ?? '');
    if (!x || !within(c.date)) continue;
    x.sales -= c.net;
    if (i!.payment !== 'credit') x.collected -= c.total;
  }
  for (const v of db.vouchers) {
    if (v.kind !== 'receipt' || v.status !== 'posted' || v.partyType !== 'customer' || !within(v.date)) continue;
    const x = m.get(repOf.get(v.partyId) ?? '');
    if (x) x.collected += v.amountSar;
  }
  for (const v of db.visits) {
    const x = m.get(v.repId);
    if (!x || v.status !== 'done' || !within(v.date)) continue;
    x.contacts++;
    if (tookOrder(v)) x.orders++;
    if (v.samples) x.samples++;
  }
  for (const c of db.customers) {
    const x = m.get(c.repId);
    if (x && within(c.since)) x.newCustomers++;
  }
  for (const x of m.values()) {
    x.sales = r2(x.sales);
    x.collected = r2(x.collected);
  }
  return m;
}
export const perf = (db: DB, from: string, to: string) => memo(db, `perf-${from}-${to}`, () => computePerf(db, from, to));

export type Rating = 'none' | 'great' | 'good' | 'weak';
export const RATING: Record<Rating, { label: string; tone: Tone }> = {
  none: { label: 'لم يبدأ', tone: 'neutral' },
  great: { label: 'ممتاز', tone: 'ok' },
  good: { label: 'جيد', tone: 'gold' },
  weak: { label: 'يحتاج متابعة', tone: 'bad' },
};
export const rate = (achieved: number, target: number): Rating =>
  !target || !achieved ? 'none' : achieved >= target ? 'great' : achieved >= target * 0.75 ? 'good' : 'weak';

export const dayTarget = (db: DB, r: Rep) => r.target / db.plan.workDays;
/** Money the commission is paid on: sales net of VAT, or what was really collected without its VAT. */
export const commissionBase = (db: DB, p: Perf, base = db.plan.commissionBase) =>
  r2(Math.max(0, base === 'sales' ? p.sales : p.collected / (1 + VAT)));

export type CommissionLine = Pick<CommissionRun['lines'][number], 'repId' | 'amount' | 'pct'>;
/** What each rep has earned a commission on in a month, for approval. */
export const commissionLines = (db: DB, month: string, base = db.plan.commissionBase): CommissionLine[] =>
  monthPlan(db, month)
    .rows.map(x => ({ repId: x.r.id, amount: commissionBase(db, x, base), pct: x.r.commissionPct }))
    .filter(x => x.amount > 0);

/** How many months of target fall between two dates, counted in working days. Nothing is expected before the first day on the system. */
export function targetMonths(db: DB, from: string, to: string) {
  const first = db.started ?? firstDay(db),
    a = from > first ? from : first,
    b = to < monthEnd(monthKey(TODAY)) ? to : monthEnd(monthKey(TODAY));
  let n = 0;
  for (let m = monthKey(a); m <= monthKey(b); m = addMonths(m, 1)) {
    const s = monthStart(m),
      e = monthEnd(m);
    n += workdays(a > s ? a : s, b < e ? b : e) / workdays(s, e);
  }
  return n;
}

export interface RepMonth extends Perf {
  r: Rep;
  target: number;
  pct: number;
  left: number;
  visitTarget: number;
  commission: number;
  rating: Rating;
}
export interface MonthPlan {
  month: string;
  from: string;
  to: string;
  rows: RepMonth[];
  target: number;
  sales: number;
  collected: number;
  contacts: number;
  visitTarget: number;
  newCustomers: number;
  newTarget: number;
  commission: number;
  pct: number;
  /** The first day that counts: the start of the month, or the day the system came into use. */
  begin: string;
  /** Working days gone since then, still to come, and in the whole month. */
  gone: number;
  left: number;
  days: number;
  forecast: number;
  /** Share of the target that should be reached by today. */
  pace: number;
}
export const monthPlan = (db: DB, month: string): MonthPlan =>
  memo(db, `plan-${month}`, () => {
    const from = monthStart(month),
      to = monthEnd(month),
      p = perf(db, from, to),
      days = workdays(from, to),
      begin = counted(db, from),
      gone = from > TODAY ? 0 : workdays(begin, to < TODAY ? to : TODAY),
      left = to > TODAY ? workdays(addDays(from > TODAY ? from : TODAY, from > TODAY ? 0 : 1), to) : 0,
      pace = days ? gone / days : 0;
    const rows = db.reps.map((r): RepMonth => {
      const x = p.get(r.id)!;
      return {
        ...x,
        r,
        target: r.target,
        pct: r.target ? x.sales / r.target : 0,
        left: Math.max(0, r2(r.target - x.sales)),
        visitTarget: r.weeklyVisits * 4,
        commission: r2((commissionBase(db, x) * r.commissionPct) / 100),
        rating: rate(x.sales, r.target * pace),
      };
    });
    const sum = (f: (x: RepMonth) => number) => r2(rows.reduce((s, x) => s + f(x), 0)),
      target = sum(x => x.target),
      sales = sum(x => x.sales);
    return {
      month,
      from,
      to,
      rows,
      target,
      sales,
      collected: sum(x => x.collected),
      contacts: sum(x => x.contacts),
      visitTarget: sum(x => x.visitTarget),
      newCustomers: sum(x => x.newCustomers),
      newTarget: sum(x => x.r.newAccounts),
      commission: sum(x => x.commission),
      pct: target ? sales / target : 0,
      begin,
      gone,
      left,
      days,
      forecast: gone ? r2((sales / gone) * (gone + left)) : 0,
      pace,
    };
  });
/** Running total of sales against an even pace, day by day. */
export const monthCurve = (db: DB, month: string, repId?: string) =>
  memo(db, `curve-${month}-${repId ?? ''}`, () => {
    const from = monthStart(month),
      to = monthEnd(month),
      target = db.reps.filter(r => !repId || r.id === repId).reduce((s, r) => s + r.target, 0),
      total = workdays(from, to),
      begin = counted(db, from),
      day = new Map<string, number>(),
      add = (inv: Invoice | undefined, d: string, v: number) =>
        inv?.repId && inv.status === 'posted' && (!repId || inv.repId === repId) && day.set(d, (day.get(d) ?? 0) + v),
      inv = new Map(db.invoices.map(i => [i.id, i]));
    for (const i of db.invoices) if (i.date >= from && i.date <= to) add(i, i.date, i.net);
    for (const c of db.creditNotes) if (c.date >= from && c.date <= to) add(inv.get(c.invoiceId), c.date, -c.net);
    const out: { date: string; actual: number; pace: number }[] = [];
    let actual = 0,
      n = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      actual += day.get(d) ?? 0;
      if (isWorkday(d) && d >= begin) n++;
      out.push({ date: d, actual: r2(actual), pace: r2((target * n) / total) });
    }
    return out;
  });

export interface WeekRow extends Perf {
  r: Rep;
  target: number;
  /** Fewer in a week that the month cuts short. */
  visitTarget: number;
  pct: number;
  diff: number;
  rating: Rating;
  running: boolean;
  note?: string;
}
/** The weekly review: each rep against the share of his target that falls in the week. */
export const weekRows = (db: DB, w: PlanWeek): WeekRow[] =>
  memo(db, `week-${w.from}-${w.to}`, () => {
    const p = perf(db, w.from, w.to),
      running = w.from <= TODAY && w.to >= TODAY,
      gone = w.from > TODAY ? 0 : workdays(counted(db, w.from), running ? TODAY : w.to);
    return db.reps.map(r => {
      const x = p.get(r.id)!,
        target = r2(dayTarget(db, r) * w.days);
      return {
        ...x,
        r,
        target,
        visitTarget: Math.round((r.weeklyVisits * w.days) / 6),
        pct: target ? x.sales / target : 0,
        diff: r2(x.sales - target),
        rating: rate(x.sales, dayTarget(db, r) * gone),
        running,
        note: db.weekNotes.find(n => n.repId === r.id && n.week === w.key)?.note,
      };
    });
  });

// ---------- 90-day plan ----------
export type TaskState = PlanTask['status'] | 'late';
export const TASK_STATE: Record<TaskState, { label: string; tone: Tone }> = {
  todo: { label: 'لم يبدأ', tone: 'neutral' },
  doing: { label: 'قيد التنفيذ', tone: 'info' },
  done: { label: 'مكتمل', tone: 'ok' },
  late: { label: 'متأخر', tone: 'bad' },
};
export const taskState = (t: PlanTask): TaskState => (t.status !== 'done' && t.to < TODAY ? 'late' : t.status);

// ---------- visits ----------
export const VISIT_KIND: Record<VisitKind, string> = {
  visit: 'زيارة ميدانية',
  call: 'اتصال هاتفي',
  whatsapp: 'واتساب',
  meeting: 'اجتماع',
};
export const VISIT_GOAL: Record<VisitGoal, string> = {
  order: 'طلبية جديدة',
  collect: 'تحصيل',
  display: 'متابعة عرض',
  newItems: 'عرض أصناف جديدة',
  activate: 'تنشيط مبيعات',
  open: 'فتح حساب',
  issue: 'حل مشكلة',
};
export const partyOf = (v: Visit) => v.leadId ?? v.customerId;
/** Last finished contact with every customer and lead. */
export const lastContacts = (db: DB) =>
  memo(db, 'lastcontact', () => {
    const m = new Map<string, Visit>();
    for (const v of db.visits) {
      if (v.status !== 'done') continue;
      const o = m.get(partyOf(v));
      if (!o || v.date > o.date || (v.date === o.date && (v.checkIn ?? v.plannedTime) >= (o.checkIn ?? o.plannedTime)))
        m.set(partyOf(v), v);
    }
    return m;
  });
export type VisitState = 'done' | 'follow' | 'followLate' | 'here' | 'planned' | 'late' | 'off';
export const VISIT_STATE: Record<VisitState, { label: string; tone: Tone }> = {
  done: { label: 'مكتملة', tone: 'ok' },
  follow: { label: 'قيد المتابعة', tone: 'info' },
  followLate: { label: 'متابعة متأخرة', tone: 'bad' },
  here: { label: 'عند العميل الآن', tone: 'info' },
  planned: { label: 'مجدولة', tone: 'neutral' },
  late: { label: 'متأخرة', tone: 'bad' },
  off: { label: 'لم تتم', tone: 'neutral' },
};
/** A follow-up stays open until the same customer or lead is contacted again. */
export function visitState(db: DB, v: Visit): VisitState {
  if (v.status === 'skipped') return 'off';
  if (v.status !== 'done') return v.date < TODAY ? 'late' : v.arrived ? 'here' : 'planned';
  if (!v.nextDate || lastContacts(db).get(partyOf(v)) !== v) return 'done';
  return v.nextDate < TODAY ? 'followLate' : 'follow';
}
/** Open follow-ups, the oldest promise first. */
export const followUps = (db: DB) =>
  memo(db, 'followups', () =>
    [...lastContacts(db).values()]
      .filter(
        v =>
          v.nextDate &&
          !db.visits.some(x => x.status !== 'done' && x.status !== 'skipped' && x.date >= TODAY && partyOf(x) === partyOf(v)),
      )
      .sort((a, b) => a.nextDate!.localeCompare(b.nextDate!)),
  );
export type PartyClass = 'lead' | 'fresh' | 'idle' | 'current';
export const PARTY_CLASS: Record<PartyClass, { label: string; tone: Tone }> = {
  lead: { label: 'عميل محتمل', tone: 'gold' },
  fresh: { label: 'عميل جديد', tone: 'info' },
  idle: { label: 'عميل خامل', tone: 'warn' },
  current: { label: 'عميل حالي', tone: 'neutral' },
};
export const lastPurchase = (db: DB) =>
  memo(db, 'lastbuy', () => {
    const m = new Map<string, string>();
    for (const i of db.invoices) if (i.status === 'posted' && i.date > (m.get(i.customerId) ?? '')) m.set(i.customerId, i.date);
    return m;
  });
export function classOf(db: DB, c: Customer | undefined): PartyClass {
  if (!c) return 'lead';
  const last = lastPurchase(db).get(c.id);
  if (diffDays(TODAY, c.since) <= 30) return 'fresh';
  return !last || diffDays(TODAY, last) > 30 ? 'idle' : 'current';
}

// ---------- branches ----------
export const SHELF: Record<ShelfState, { label: string; tone: Tone }> = {
  good: { label: 'العرض ممتاز', tone: 'ok' },
  refill: { label: 'يحتاج إعادة تعبئة', tone: 'warn' },
  missing: { label: 'أصناف نافدة', tone: 'bad' },
  setup: { label: 'تحت التجهيز', tone: 'info' },
};
export const GRADE = { A: 'رئيسي', B: 'متوسط', C: 'صغير' } as const;
export const branchVisits = (db: DB) =>
  memo(db, 'branchvisits', () => {
    const m = new Map<string, Visit>();
    for (const v of db.visits)
      if (v.branchId && v.status === 'done' && v.date > (m.get(v.branchId)?.date ?? '')) m.set(v.branchId, v);
    return m;
  });

/** The next planned visit to every branch. */
export const branchPlans = (db: DB) =>
  memo(db, 'branchplans', () => {
    const m = new Map<string, Visit>();
    for (const v of db.visits)
      if (
        v.branchId &&
        (v.status === 'planned' || v.status === 'next') &&
        v.date >= TODAY &&
        v.date < (m.get(v.branchId)?.date ?? '9')
      )
        m.set(v.branchId, v);
    return m;
  });

// ---------- leads ----------
export const HEAT: Record<LeadHeat, { label: string; tone: Tone; color: string }> = {
  hot: { label: 'ساخن', tone: 'bad', color: '#C2352B' },
  warm: { label: 'دافئ', tone: 'gold', color: '#E0A645' },
  cold: { label: 'بارد', tone: 'info', color: '#3A78D6' },
};
export const STAGE: Record<LeadStage, string> = {
  contact: 'تواصل أولي',
  samples: 'إرسال عينات',
  quote: 'عرض سعر',
  account: 'فتح حساب',
  won: 'صار عميلاً',
  lost: 'لم يكتمل',
};
export const OPEN_STAGES: LeadStage[] = ['contact', 'samples', 'quote', 'account'];
export const isOpenLead = (l: Lead) => l.stage !== 'won' && l.stage !== 'lost' && !l.guest;
export const leadStats = (db: DB) =>
  memo(db, 'leadstats', () => {
    const open = db.leads.filter(isOpenLead),
      won = db.leads.filter(l => l.stage === 'won').length,
      closed = won + db.leads.filter(l => l.stage === 'lost').length;
    return {
      open: open.length,
      hot: open.filter(l => l.heat === 'hot').length,
      monthly: open.reduce((s, l) => s + l.monthly, 0),
      won,
      rate: closed ? won / closed : 0,
      due: open.filter(l => l.nextDate && l.nextDate <= TODAY).length,
    };
  });

// ---------- collection ----------
export const CREDIT_PAPERS = {
  cr: 'السجل التجاري',
  vat: 'شهادة ضريبة القيمة المضافة',
  attest: 'تصديق الغرفة التجارية',
  promissory: 'سند لأمر',
} as const;
export interface DueRow {
  c: Customer;
  invoices: { id: string; date: string; dueDate: string; left: number }[];
  total: number;
  /** Days until the nearest due date; negative when it has passed. */
  days: number;
  last?: Visit;
}
/** Customers with money due: `soon` within the reminder window, `late` after the due date. */
export const dueRows = (db: DB) =>
  memo(db, 'duerows', () => {
    const out = outstanding(db),
      cm = customerMap(db),
      soon = new Map<string, DueRow>(),
      late = new Map<string, DueRow>(),
      money = new Map<string, Visit>();
    for (const v of db.visits)
      if (v.goal === 'collect' && v.status === 'done' && v.date >= (money.get(v.customerId)?.date ?? ''))
        money.set(v.customerId, v);
    for (const i of db.invoices) {
      const left = out.get(i.id) ?? 0;
      if (left <= 0.01) continue;
      const days = diffDays(i.dueDate, TODAY);
      if (days > db.plan.remindDays) continue;
      const m = days < 0 ? late : soon,
        x = m.get(i.customerId) ?? { c: cm.get(i.customerId)!, invoices: [], total: 0, days, last: money.get(i.customerId) };
      x.invoices.push({ id: i.id, date: i.date, dueDate: i.dueDate, left });
      x.total = r2(x.total + left);
      x.days = Math.min(x.days, days);
      m.set(i.customerId, x);
    }
    const sort = (m: Map<string, DueRow>) => [...m.values()].sort((a, b) => a.days - b.days || b.total - a.total);
    return { soon: sort(soon), late: sort(late) };
  });
