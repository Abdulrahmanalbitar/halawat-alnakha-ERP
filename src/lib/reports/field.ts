import type { LeadHeat, LeadStage, VisitGoal } from '../../data/types';
import { realCustomers } from '../customers';
import { addMonths, TODAY, addDays, diffDays, fmtMonth, monthKey } from '../dates';
import { num, pct } from '../format';
import { sumBy } from '../num';
import {
  GRADE,
  HEAT,
  PARTY_CLASS,
  SHELF,
  STAGE,
  VISIT_GOAL,
  branchPlans,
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
  targetMonths,
  tookOrder,
} from '../plan';
import { totalsOf } from '../salesOrders';
import { customerMap, firstDay, repMap } from '../selectors';
import { col, sar, type Cell, type Report } from './kit';

const RUN = { approved: 'معتمدة', paid: 'مصروفة' } as const;
export const FIELD_REPORTS: Report[] = [
  {
    id: 'perf',
    op: 'distribution.view',
    group: 'المناديب',
    title: 'أداء المناديب مقابل الهدف',
    sub: 'المبيعات والتحصيل والزيارات والعملاء الجدد',
    empty: 'أضف المناديب وأهدافهم من شاشة خطة المبيعات',
    period: true,
    run: (db, a, b) => {
      const p = perf(db, a, b),
        months = targetMonths(db, a, b),
        rows = db.reps.map(r => ({ r, x: p.get(r.id)!, target: r.target * months })).sort((m, n) => n.x.sales - m.x.sales),
        sales = sumBy(rows, r => r.x.sales),
        target = sumBy(rows, r => r.target),
        contacts = sumBy(rows, r => r.x.contacts);
      return {
        cols: [
          col('المندوب'),
          col('القطاع'),
          col('المبيعات', 'money'),
          col('الهدف', 'money'),
          col('الإنجاز', 'pct'),
          col('التحصيل', 'money'),
          col('الزيارات', 'num'),
          col('خرجت بطلبية', 'num'),
          col('نسبة النجاح', 'pct'),
          col('عملاء جدد', 'num'),
        ],
        rows: rows.map(({ r, x, target: t }) => [
          r.name,
          r.sector,
          x.sales,
          t,
          t ? x.sales / t : '',
          x.collected,
          x.contacts,
          x.orders,
          x.contacts ? x.orders / x.contacts : '',
          x.newCustomers,
        ]),
        chart: { col: 2 },
        kpis: [
          sar('مبيعات المناديب', sales),
          sar('هدف الفترة', target),
          { l: 'الإنجاز', v: target ? pct(sales / target) : '—' },
          { l: 'الزيارات', v: num(contacts) },
        ],
        note: 'هدف الفترة هو حصتها من الهدف الشهري حسب أيام العمل. المبيعات صافية قبل الضريبة وبعد المرتجعات.',
      };
    },
  },
  {
    id: 'comm',
    op: 'distribution.approve|finance.view',
    group: 'المناديب',
    title: 'عمولات المناديب حسب الشهر',
    sub: 'المعتمد والمصروف والمتوقع لآخر 6 أشهر',
    empty: 'تظهر العمولات بعد تسجيل فواتير أو سندات قبض للمناديب',
    run: db => {
      const rows: Cell[][] = [],
        first = monthKey(db.started ?? firstDay(db)),
        rm = repMap(db),
        now = monthKey(TODAY);
      for (let m = now, n = 0; m >= first && n < 6; m = addMonths(m, -1), n++) {
        const run = db.commissions.find(c => c.month === m);
        // an approved month shows what was approved, even if an invoice of that month changes later
        const lines = run
          ? run.lines
          : monthPlan(db, m).rows.map(x => ({
              repId: x.r.id,
              amount: commissionBase(db, x),
              pct: x.r.commissionPct,
              commission: x.commission,
            }));
        for (const l of lines)
          if (l.amount > 0)
            rows.push([
              fmtMonth(m),
              rm.get(l.repId)?.name ?? l.repId,
              l.amount,
              l.pct / 100,
              l.commission,
              run ? RUN[run.status] : m === now ? 'الشهر جارٍ' : 'بانتظار الاعتماد',
            ]);
      }
      const total = (state: string) =>
        sumBy(
          rows.filter(r => r[5] === state),
          r => Number(r[4]),
        );
      return {
        cols: [
          col('الشهر'),
          col('المندوب'),
          col('المبلغ المحتسب', 'money'),
          col('النسبة', 'pct'),
          col('العمولة', 'money'),
          col('الحالة'),
        ],
        rows,
        kpis: [
          sar('الشهر الجاري حتى اليوم', total('الشهر جارٍ')),
          sar('بانتظار الاعتماد', total('بانتظار الاعتماد')),
          sar('معتمدة ولم تُصرف', total(RUN.approved)),
          sar('مصروفة', total(RUN.paid)),
        ],
        note:
          db.plan.commissionBase === 'sales'
            ? 'العمولة على صافي المبيعات قبل الضريبة وبعد المرتجعات.'
            : 'العمولة على المبلغ المحصّل بعد طرح الضريبة منه.',
      };
    },
  },
  {
    id: 'visit',
    op: 'customers.view|distribution.view|sales.view',
    group: 'المناديب',
    title: 'نتائج الزيارات والاتصالات',
    sub: 'كم تواصل تم، وكم منها خرج بطلبية',
    empty: 'تظهر النتائج بعد تسجيل زيارات أو اتصالات في هذه الفترة',
    period: true,
    run: (db, a, b) => {
      const list = db.visits.filter(v => v.date >= a && v.date <= b),
        net = new Map(db.invoices.map(i => [i.id, i.net])),
        orderNet = new Map(db.orders.map(o => [o.id, totalsOf(o.lines).net])),
        open = new Set(followUps(db).map(partyOf)),
        rows = (Object.keys(VISIT_GOAL) as VisitGoal[])
          .map(g => {
            const l = list.filter(v => v.goal === g),
              done = l.filter(v => v.status === 'done'),
              orders = done.filter(tookOrder);
            return {
              g,
              all: l.length,
              done: done.length,
              missed: l.filter(v => v.status === 'skipped' || (v.status !== 'done' && v.date < TODAY)).length,
              orders: orders.length,
              value: sumBy(orders, v => net.get(v.invoiceId ?? '') ?? orderNet.get(v.orderId ?? '') ?? 0),
              samples: done.filter(v => v.samples).length,
              follow: new Set(done.map(partyOf).filter(k => open.has(k))).size,
            };
          })
          .filter(x => x.all)
          .sort((x, y) => y.done - x.done),
        done = sumBy(rows, x => x.done),
        orders = sumBy(rows, x => x.orders);
      return {
        cols: [
          col('الهدف من التواصل'),
          col('تم', 'num'),
          col('لم يتم', 'num'),
          col('خرج بطلبية', 'num'),
          col('نسبة النجاح', 'pct'),
          col('قيمة الطلبيات', 'money'),
          col('أُعطيت عينات', 'num'),
          col('بانتظار متابعة', 'num'),
        ],
        rows: rows.map(x => [
          VISIT_GOAL[x.g],
          x.done,
          x.missed,
          x.orders,
          x.done ? x.orders / x.done : '',
          x.value,
          x.samples,
          x.follow,
        ]),
        chart: { col: 1 },
        kpis: [
          { l: 'زيارات واتصالات', v: num(done) },
          { l: 'خرجت بطلبية', v: num(orders) },
          { l: 'نسبة النجاح', v: done ? pct(orders / done) : '—' },
          sar(
            'قيمة الطلبيات',
            sumBy(rows, x => x.value),
          ),
        ],
      };
    },
  },
  {
    id: 'lead',
    op: 'customers.view|distribution.view',
    group: 'العملاء',
    title: 'العملاء المحتملون حسب المرحلة',
    sub: 'كم فرصة في كل مرحلة وكم نتوقع منها شهرياً',
    empty: 'تظهر المراحل بعد إضافة أول عميل محتمل',
    run: db => {
      const s = leadStats(db),
        by = (l: typeof db.leads, h: LeadHeat) => l.filter(x => x.heat === h).length;
      return {
        cols: [
          col('المرحلة'),
          col('العدد', 'num'),
          col(HEAT.hot.label, 'num'),
          col(HEAT.warm.label, 'num'),
          col(HEAT.cold.label, 'num'),
          col('المتوقع شهرياً', 'money'),
          col('متابعة حلّ موعدها', 'num'),
        ],
        rows: (Object.keys(STAGE) as LeadStage[])
          .map(k => ({ k, l: db.leads.filter(x => x.stage === k) }))
          .filter(x => x.l.length)
          .map(({ k, l }) => [
            STAGE[k],
            l.length,
            by(l, 'hot'),
            by(l, 'warm'),
            by(l, 'cold'),
            sumBy(l, x => x.monthly),
            l.filter(x => isOpenLead(x) && x.nextDate && x.nextDate <= TODAY).length,
          ]),
        chart: { col: 1 },
        kpis: [
          { l: 'فرص مفتوحة', v: num(s.open) },
          { l: 'منها ساخنة', v: num(s.hot) },
          sar('متوقع شهرياً من المفتوحة', s.monthly),
          { l: 'نسبة التحول إلى عملاء', v: pct(s.rate, 0) },
        ],
      };
    },
  },
  {
    id: 'idle',
    op: 'money',
    group: 'العملاء',
    title: 'العملاء حسب آخر شراء',
    sub: 'من توقف عن الشراء ويحتاج زيارة',
    empty: 'أضف العملاء أولاً من شاشة العملاء أو من ملف إكسل',
    run: db => {
      const last = lastPurchase(db),
        talk = lastContacts(db),
        rm = repMap(db),
        from = addDays(TODAY, -90),
        net = new Map<string, number>();
      for (const i of db.invoices)
        if (i.status === 'posted' && !i.opening && i.date > from) net.set(i.customerId, (net.get(i.customerId) ?? 0) + i.net);
      const rows = realCustomers(db)
        .map(c => ({ c, k: classOf(db, c), buy: last.get(c.id) ?? '' }))
        .sort((a, b) => a.buy.localeCompare(b.buy));
      const count = (k: string) => num(rows.filter(r => r.k === k).length);
      return {
        cols: [
          col('العميل'),
          col('المندوب'),
          col('المدينة'),
          col('التصنيف'),
          col('آخر شراء', 'date'),
          col('منذ (يوم)', 'num'),
          col('مشتريات 90 يوماً', 'money'),
          col('آخر تواصل', 'date'),
        ],
        rows: rows.map(({ c, k, buy }) => [
          c.name,
          rm.get(c.repId)?.name ?? '',
          c.city,
          PARTY_CLASS[k].label,
          buy,
          buy ? diffDays(TODAY, buy) : '',
          net.get(c.id) ?? 0,
          talk.get(c.id)?.date ?? '',
        ]),
        kpis: [
          { l: 'عملاء حاليون', v: count('current') },
          { l: 'عملاء جدد', v: count('fresh') },
          { l: 'عملاء خاملون', v: count('idle') },
        ],
        note: 'العميل الخامل لم يشترِ منذ أكثر من 30 يوماً، والجديد فُتح حسابه خلال آخر 30 يوماً.',
      };
    },
  },
  {
    id: 'branch',
    op: 'customers.view|distribution.view',
    group: 'العملاء',
    title: 'فروع العملاء وحالة العرض',
    sub: 'حالة الرف في كل فرع وآخر زيارة له',
    empty: 'تظهر الفروع بعد إضافتها من شاشة فروع العملاء',
    run: db => {
      const cm = customerMap(db),
        seen = branchVisits(db),
        next = branchPlans(db),
        order = ['missing', 'refill', 'setup', 'good'];
      return {
        cols: [
          col('الفرع'),
          col('العميل'),
          col('المدينة'),
          col('الفئة'),
          col('حالة العرض'),
          col('آخر زيارة', 'date'),
          col('منذ (يوم)', 'num'),
          col('الزيارة القادمة', 'date'),
        ],
        rows: [...db.branches]
          .sort((a, b) => order.indexOf(a.shelf) - order.indexOf(b.shelf) || a.grade.localeCompare(b.grade))
          .map(x => {
            const v = seen.get(x.id)?.date ?? '';
            return [
              x.name,
              cm.get(x.customerId)?.name ?? '',
              x.city,
              `${x.grade} - ${GRADE[x.grade]}`,
              SHELF[x.shelf].label,
              v,
              v ? diffDays(TODAY, v) : '',
              next.get(x.id)?.date ?? '',
            ];
          }),
        kpis: order.map(k => ({
          l: SHELF[k as keyof typeof SHELF].label,
          v: num(db.branches.filter(x => x.shelf === k).length),
        })),
      };
    },
  },
];
