import { CITIES } from '../../data/geo/cities';
import type { DB, Visit } from '../../data/types';
import { arCount, arCustomers, arReps, arVisits } from '../ar';
import { realCustomers } from '../customers';
import { sees } from '../access';
import { addMonths, TODAY, addDays, diffDays, fmtDate, fmtMonth, monthKey } from '../dates';
import { money, money0, num, pct } from '../format';
import { sumBy } from '../num';
import {
  HEAT,
  OPEN_STAGES,
  RATING,
  SHELF,
  STAGE,
  TASK_STATE,
  VISIT_GOAL,
  VISIT_KIND,
  branchVisits,
  classOf,
  commissionBase,
  followUps,
  isOpenLead,
  lastContacts,
  lastPurchase,
  leadStats,
  monthPlan,
  partyOf,
  perf,
  taskState,
} from '../plan';
import { customerMap, firstDay, repCash, repMap } from '../selectors';
import { norm, stem, wordsOf, type Answer, type Rule } from './kit';

const NOW = monthKey(TODAY);
const PLAN = { label: 'خطة المبيعات والأهداف', to: '/distribution/plan' };
const noReps = (): Answer => ({
  text: 'لم تُضف المناديب بعد. أضف كل مندوب مع قطاعه وهدفه الشهري وعمولته.',
  links: [{ label: 'إضافة المناديب', to: '/distribution/plan?tab=targets', primary: true, op: 'repSave' }],
});
const party = (db: DB, v: Visit) =>
  (v.leadId ? db.leads.find(l => l.id === v.leadId)?.name : customerMap(db).get(v.customerId)?.name) ?? '';

const plan: Rule = ({ db, has, rep }) => {
  if (rep || !has('هدف', 'اهداف', 'خطه', 'انجاز', 'مستهدف', 'توقع', 'نهايه الشهر', 'اخر الشهر')) return;
  if (!db.reps.length) return noReps();
  const m = monthPlan(db, NOW);
  if (!m.target) return { text: `باع المناديب ${money0(m.sales)} ر.س هذا الشهر، ولم تُحدد أهدافهم بعد.`, links: [PLAN] };
  const left = m.left
    ? `باقي ${arCount(m.left, ['يوم عمل واحد', 'يوما عمل', 'أيام عمل', 'يوم عمل'])}`
    : 'اليوم آخر أيام العمل في الشهر';
  return {
    text:
      m.sales > 0
        ? `وصلنا ${money0(m.sales)} ر.س من هدف الشهر ${money0(m.target)}، أي ${pct(m.pct, 0)}، و${left}. بهذا المعدل نختم الشهر عند ${money0(m.forecast)} ر.س تقريباً.`
        : `هدف الشهر ${money0(m.target)} ر.س، ولا توجد مبيعات باسم المناديب بعد، و${left}.`,
    kpis: [
      { l: 'التحصيل', v: money0(m.collected) },
      ...(sees(db, 'visits') ? [{ l: 'الزيارات', v: `${num(m.contacts)} من ${num(m.visitTarget)}` }] : []),
      { l: 'حسابات جديدة', v: `${num(m.newCustomers)} من ${num(m.newTarget)}` },
    ],
    table: {
      head: ['المندوب', 'المبيعات', 'الهدف', 'الإنجاز', 'التقييم'],
      rows: [...m.rows]
        .sort((a, b) => b.pct - a.pct)
        .map(x => [x.r.name, money0(x.sales), money0(x.target), pct(x.pct, 0), RATING[x.rating].label]),
    },
    links: [PLAN],
  };
};
const RUN = { approved: 'معتمدة وتنتظر الصرف', paid: 'مصروفة' };
const commissions: Rule = ({ db, has, rep }) => {
  if (!has('عموله', 'عمولات')) return;
  if (!db.reps.length) return noReps();
  const rows = monthPlan(db, NOW).rows.filter(x => !rep || x.r.id === rep.id),
    last = addMonths(NOW, -1),
    run = db.commissions.find(c => c.month === last),
    before = last >= monthKey(db.started ?? firstDay(db));
  return {
    text:
      `عمولة ${rep ? rep.name : 'المناديب'} هذا الشهر حتى اليوم ${money(sumBy(rows, x => x.commission))} ر.س، محسوبة على ${db.plan.commissionBase === 'sales' ? 'صافي المبيعات' : 'المبلغ المحصّل'} قبل الضريبة.` +
      (before ? ` عمولات ${fmtMonth(last)} ${run ? RUN[run.status] : 'تنتظر الاعتماد'}.` : ''),
    table: {
      head: ['المندوب', 'المبلغ المحتسب', 'النسبة', 'العمولة'],
      rows: rows.map(x => [x.r.name, money0(commissionBase(db, x)), `${x.r.commissionPct}%`, money(x.commission)]),
    },
    links: [{ label: 'العمولات', to: '/distribution/plan?tab=commission' }],
  };
};
const reps: Rule = ({ db, has, rep }) => {
  if (!rep && !has('مندوب', 'مناديب')) return;
  if (!db.reps.length) return noReps();
  const day = perf(db, TODAY, TODAY),
    rows = monthPlan(db, NOW)
      .rows.filter(x => !rep || x.r.id === rep.id)
      .sort((a, b) => b.sales - a.sales),
    x = rows[0],
    did = [
      sees(db, 'visits') && `سجّل ${x.contacts ? `${arVisits(x.contacts)} واتصالاً` : 'صفر زيارات'}`,
      x.newCustomers && `فتح ${arCount(x.newCustomers, ['حساباً جديداً', 'حسابين جديدين', 'حسابات جديدة', 'حساباً جديداً'])}`,
      sees(db, 'commissions') && `عمولته حتى اليوم ${money(x.commission)} ر.س`,
    ].filter(Boolean);
  return {
    text: rep
      ? `${rep.name} باع ${money0(x.sales)} ر.س هذا الشهر${x.target ? `، وهو ${pct(x.pct, 0)} من هدفه` : ''}.${did.length ? ` ${did.join('، و')}.` : ''}`
      : x.sales > 0
        ? `الأول هذا الشهر ${x.r.name} بمبيعات ${money0(x.sales)} ر.س.`
        : `${arReps(db.reps.length)}، ولا توجد مبيعات باسمهم هذا الشهر بعد.`,
    table: {
      head: ['المندوب', 'اليوم', 'الشهر', 'من الهدف', 'نقد معه'],
      rows: rows.map(r => [
        r.r.name,
        money0(day.get(r.r.id)!.sales),
        money0(r.sales),
        r.target ? pct(r.pct, 0) : '—',
        money0(repCash(db).get(r.r.id) ?? 0),
      ]),
    },
    links: [
      { label: 'المناديب', to: '/distribution' },
      { label: 'المتابعة الأسبوعية', to: '/distribution/plan?tab=week' },
    ],
  };
};
const visits: Rule = ({ db, has, rep, cust, lead }) => {
  if (!has('زيار', 'متابع', 'نتابع', 'نزور', 'يزور', 'نتصل', 'اتصل', 'اتصال', 'موعد', 'مواعيد', 'تواصل')) return;
  const one = lead ?? cust;
  if (one) {
    const last = lastContacts(db).get(one.id),
      next = db.visits
        .filter(v => partyOf(v) === one.id && v.status !== 'done' && v.status !== 'skipped' && v.date >= TODAY)
        .sort((a, b) => a.date.localeCompare(b.date))[0];
    return {
      text:
        (last
          ? `آخر تواصل مع ${one.name} كان ${VISIT_KIND[last.kind]} في ${fmtDate(last.date)}${last.result ? `: ${last.result}` : ''}.`
          : `لا يوجد تواصل مسجل مع ${one.name}.`) +
        (next
          ? ` الموعد القادم ${fmtDate(next.date)}.`
          : last?.nextDate
            ? ` المطلوب بعدها: ${last.action ?? 'متابعة'}، ${fmtDate(last.nextDate)}.`
            : ' ولا يوجد موعد قادم.'),
      links: [
        lead ? { label: 'العملاء المحتملون', to: '/customers/leads' } : { label: 'ملف العميل', to: `/customers/${one.id}` },
        { label: 'جدولة موعد', to: '/distribution/visits', primary: true, op: 'visitAdd' },
      ],
    };
  }
  const mine = (v: Visit) => !rep || v.repId === rep.id,
    today = db.visits
      .filter(v => v.date === TODAY && v.status !== 'skipped' && mine(v))
      .sort((a, b) => a.plannedTime.localeCompare(b.plannedTime)),
    done = today.filter(v => v.status === 'done').length,
    due = followUps(db).filter(v => v.nextDate! <= TODAY && mine(v)),
    who = rep ? ` لـ ${rep.name}` : '',
    rm = repMap(db);
  return {
    text: `${today.length ? `اليوم${who} ${arVisits(today.length)}، تم منها ${num(done)}` : `لا توجد زيارات مجدولة اليوم${who}`}. ${due.length ? `و${arCount(due.length, ['متابعة واحدة حلّ موعدها', 'متابعتان حلّ موعدهما', 'متابعات حلّ موعدها', 'متابعة حلّ موعدها'])}:` : 'ولا توجد متابعات متأخرة.'}`,
    table: due.length
      ? {
          head: ['العميل', 'المندوب', 'المطلوب', 'الموعد'],
          rows: due.slice(0, 8).map(v => [party(db, v), rm.get(v.repId)?.name ?? '', v.action ?? '', fmtDate(v.nextDate)]),
        }
      : today.length
        ? {
            head: ['الوقت', 'العميل', 'المندوب', 'الهدف'],
            rows: today.slice(0, 8).map(v => [v.plannedTime, party(db, v), rm.get(v.repId)?.name ?? '', VISIT_GOAL[v.goal]]),
          }
        : undefined,
    links: [{ label: 'الزيارات والمتابعة', to: `/distribution/visits${due.length ? '?tab=follow' : ''}` }],
  };
};
const leads: Rule = ({ db, has }) => {
  if (!has('محتمل', 'فرص', 'ساخن')) return;
  const s = leadStats(db),
    links = [{ label: 'العملاء المحتملون', to: '/customers/leads' }];
  if (!s.open) return { text: 'لا توجد فرص مفتوحة الآن.', links };
  const heat = ['hot', 'warm', 'cold'];
  return {
    text: `عندنا ${arCount(s.open, ['فرصة مفتوحة واحدة', 'فرصتان مفتوحتان', 'فرص مفتوحة', 'فرصة مفتوحة'])}، منها ${num(s.hot)} ساخنة. نتوقع منها ${money0(s.monthly)} ر.س شهرياً إذا صارت كلها عملاء.`,
    kpis: OPEN_STAGES.map(k => ({ l: STAGE[k], v: num(db.leads.filter(l => l.stage === k).length) })),
    table: {
      head: ['العميل', 'الحرارة', 'المرحلة', 'الخطوة القادمة', 'الموعد'],
      rows: db.leads
        .filter(isOpenLead)
        .sort((a, b) => heat.indexOf(a.heat) - heat.indexOf(b.heat) || (a.nextDate ?? '9').localeCompare(b.nextDate ?? '9'))
        .slice(0, 8)
        .map(l => [l.name, HEAT[l.heat].label, STAGE[l.stage], l.action, fmtDate(l.nextDate)]),
    },
    links,
  };
};
const branches: Rule = ({ db, has }) => {
  if (!has('فرع', 'فروع', 'معارض العملاء', 'الرف', 'رفوف', 'حاله العرض')) return;
  const links = [{ label: 'فروع العملاء', to: '/customers/branches' }],
    need = db.branches.filter(b => b.shelf === 'missing' || b.shelf === 'refill').sort((a, b) => a.shelf.localeCompare(b.shelf)),
    seen = branchVisits(db);
  if (!db.branches.length) return { text: 'لم تُضف فروع العملاء ومعارضهم بعد.', links };
  return {
    text: `عند عملائنا ${arCount(db.branches.length, ['فرع واحد', 'فرعان', 'فروع', 'فرعاً'])}${need.length ? `، منها ${num(need.length)} تحتاج تعبئة أو فيها أصناف نافدة:` : '، والعرض فيها جيد.'}`,
    table: need.length
      ? {
          head: ['الفرع', 'العميل', 'المدينة', 'حالة العرض', 'آخر زيارة'],
          rows: need
            .slice(0, 8)
            .map(b => [
              b.name,
              customerMap(db).get(b.customerId)?.name ?? '',
              b.city,
              SHELF[b.shelf].label,
              fmtDate(seen.get(b.id)?.date),
            ]),
        }
      : undefined,
    links,
  };
};
const base: Rule = ({ db, has }) => {
  if (!has('خامل', 'ما اشتري', 'ما طلب', 'توقف', 'وقف عن', 'كم عميل', 'كم زبون', 'عدد العملاء', 'عملاء جدد', 'العملاء الجدد'))
    return;
  const l = realCustomers(db).map(c => ({ c, k: classOf(db, c), last: lastPurchase(db).get(c.id) })),
    of = (k: string) => l.filter(x => x.k === k),
    fresh = has('جدد'),
    show = (fresh ? of('fresh') : of('idle')).sort((a, b) => (a.last ?? '').localeCompare(b.last ?? '')),
    links = [{ label: 'العملاء حسب آخر شراء', to: '/reports?r=idle' }];
  if (!l.length)
    return {
      text: 'لم تُضف العملاء بعد.',
      links: [{ label: 'إضافة عميل', to: '/customers?new=1', primary: true, op: 'customerAdd' }],
    };
  return {
    text: `عندنا ${arCustomers(l.length)}: ${num(of('current').length)} يشترون، ${num(of('fresh').length)} جدد خلال 30 يوماً، و${num(of('idle').length)} بدون شراء منذ أكثر من 30 يوماً.`,
    table: show.length
      ? {
          head: ['العميل', 'المندوب', fresh ? 'منذ' : 'آخر شراء', 'الأيام'],
          rows: show.slice(0, 8).map(({ c, last }) => {
            const d = fresh ? c.since : last;
            return [c.name, repMap(db).get(c.repId)?.name ?? '', fmtDate(d), d ? num(diffDays(TODAY, d)) : '—'];
          }),
        }
      : undefined,
    links,
  };
};
/** «كم بعنا في جدة؟» */
const city: Rule = ({ db, q, has }) => {
  if (!has('مبيع', 'بعنا', 'بيع', 'عملاء', 'عميل', 'زبائن')) return;
  const words = wordsOf(q).map(stem),
    l = realCustomers(db),
    // the first word of a longer name can mean something else: «الخميس» is a day, «حسب المدينة» is every city
    short = (c: string) =>
      c === 'مكة المكرمة' ? 'مكه' : c === 'المدينة المنورة' && !has('حسب', 'كل ') ? 'مدينه' : stem(norm(c)),
    name = [...new Set([...l.map(c => c.city), ...Object.keys(CITIES)])]
      .filter(Boolean)
      .find(c => q.includes(norm(c)) || words.includes(short(c)));
  if (!name) return;
  const mine = new Set(l.filter(c => c.city === name).map(c => c.id)),
    from = addDays(TODAY, -30),
    net = new Map<string, number>();
  if (!mine.size)
    return { text: `لا يوجد عملاء في ${name} بعد.`, links: [{ label: 'إضافة عميل', to: '/customers?new=1', op: 'customerAdd' }] };
  for (const i of db.invoices)
    if (i.status === 'posted' && i.date > from && mine.has(i.customerId))
      net.set(i.customerId, (net.get(i.customerId) ?? 0) + i.net);
  for (const c of db.creditNotes) {
    const id = c.date > from ? db.invoices.find(i => i.id === c.invoiceId)?.customerId : undefined;
    if (id && mine.has(id)) net.set(id, (net.get(id) ?? 0) - c.net);
  }
  const rows = [...net].sort((a, b) => b[1] - a[1]);
  return {
    text: `${name}: ${arCustomers(mine.size)}، وصافي مبيعاتها آخر 30 يوماً ${money0(sumBy(rows, r => r[1]))} ر.س.`,
    table: rows.length
      ? { head: ['العميل', 'المبيعات'], rows: rows.slice(0, 8).map(([k, v]) => [customerMap(db).get(k)!.name, money0(v)]) }
      : undefined,
    links: [{ label: 'المبيعات حسب المدينة', to: '/reports?r=city' }],
  };
};
const tasks: Rule = ({ db, has }) => {
  if (!has('مهام', 'مهمه', '90 يوم')) return;
  const links = [{ label: 'خطة 90 يوماً', to: '/distribution/plan?tab=tasks' }],
    open = db.tasks.filter(t => t.status !== 'done').sort((a, b) => a.to.localeCompare(b.to)),
    late = open.filter(t => taskState(t) === 'late').length;
  if (!db.tasks.length) return { text: 'لا توجد مهام في خطة المبيعات بعد.', links };
  return {
    text: `أنجزنا ${num(db.tasks.length - open.length)} من ${num(db.tasks.length)} في خطة 90 يوماً${late ? `، وتأخر منها ${num(late)}` : ''}.`,
    table: open.length
      ? {
          head: ['المهمة', 'المسؤول', 'حتى', 'الحالة'],
          rows: open.slice(0, 8).map(t => [t.title, t.owner, fmtDate(t.to), TASK_STATE[taskState(t)].label]),
        }
      : undefined,
    links,
  };
};
export const FIELD_RULES = { plan, commissions, reps, visits, leads, branches, base, city, tasks };
