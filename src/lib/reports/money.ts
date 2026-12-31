import { agingBuckets, ledgerTotals } from '../../data/engine';
import type { PayMethod } from '../../data/types';
import { realCustomers } from '../customers';
import { TODAY, diffDays, fmtMonth, monthKey } from '../dates';
import { num, pct } from '../format';
import { sumBy } from '../num';
import { PAY_STATE, customerMap, empMap, outstanding, payState, repMap } from '../selectors';
import { col, sar, type Cell, type Report } from './kit';

const METHODS: [PayMethod, string][] = [
  ['cash', 'نقد'],
  ['transfer', 'تحويل'],
  ['cheque', 'شيك'],
  ['mada', 'مدى'],
];
export const MONEY_REPORTS: Report[] = [
  {
    id: 'open',
    op: 'money',
    group: 'المالية',
    title: 'الفواتير غير المسددة',
    sub: 'المدفوع والمتبقي وأيام التأخير لكل فاتورة',
    empty: 'لا توجد فواتير عليها مبالغ متبقية',
    run: db => {
      const out = outstanding(db),
        cm = customerMap(db),
        rm = repMap(db),
        rows = db.invoices
          .filter(i => i.status === 'posted' && (out.get(i.id) ?? 0) > 0.01)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
        late = rows.filter(i => i.dueDate < TODAY),
        left = (l: typeof rows) => sumBy(l, i => out.get(i.id)!);
      return {
        cols: [
          col('الفاتورة'),
          col('العميل'),
          col('المندوب'),
          col('التاريخ', 'date'),
          col('الاستحقاق', 'date'),
          col('القيمة', 'money'),
          col('المدفوع', 'money'),
          col('المتبقي', 'money'),
          col('الحالة'),
          col('التأخير (يوم)', 'num'),
        ],
        rows: rows.map(i => {
          const c = cm.get(i.customerId);
          return [
            i.id,
            c?.name ?? '',
            rm.get(i.repId ?? c?.repId ?? '')?.name ?? '',
            i.date,
            i.dueDate,
            i.total,
            i.total - out.get(i.id)!,
            out.get(i.id)!,
            PAY_STATE[payState(db, i)].label,
            i.dueDate < TODAY ? diffDays(TODAY, i.dueDate) : '',
          ];
        }),
        kpis: [
          sar('المتبقي', left(rows)),
          sar('تجاوز موعده', left(late)),
          { l: 'فواتير مفتوحة', v: num(rows.length) },
          { l: 'منها متأخرة', v: num(late.length) },
        ],
      };
    },
  },
  {
    id: 'aging',
    op: 'money',
    group: 'المالية',
    title: 'أعمار ديون العملاء',
    sub: 'من تأخر وكم',
    empty: 'لا يوجد عملاء عليهم مبالغ',
    run: db => {
      const rows = realCustomers(db)
          .map(c => ({ c, a: agingBuckets(db, c.id) }))
          .filter(r => r.a.total > 0.01)
          .sort((p, q) => q.a.total - p.a.total),
        t = agingBuckets(db);
      return {
        cols: [
          col('العميل'),
          col('المندوب'),
          col('غير مستحق', 'money'),
          col('1 - 30', 'money'),
          col('31 - 60', 'money'),
          col('61 - 90', 'money'),
          col('أكثر من 90', 'money'),
          col('الإجمالي', 'money'),
        ],
        rows: rows.map(({ c, a }) => [
          c.name,
          repMap(db).get(c.repId)?.name ?? '',
          a.current,
          a.d30,
          a.d60,
          a.d90,
          a.d90p,
          a.total,
        ]),
        kpis: [
          sar('إجمالي الذمم', t.total),
          sar('متأخر', t.total - t.current),
          sar('أكثر من 60 يوماً', t.d90 + t.d90p),
          { l: 'نسبة المتأخر', v: pct(t.total ? 1 - t.current / t.total : 0) },
        ],
      };
    },
  },
  {
    id: 'coll',
    op: 'money',
    group: 'المالية',
    title: 'التحصيل حسب المندوب',
    sub: 'سندات القبض من العملاء وطرق الدفع',
    empty: 'تظهر الأرقام بعد ترحيل سندات قبض من العملاء في هذه الفترة',
    period: true,
    run: (db, a, b) => {
      const m = new Map<string, number[]>(),
        cm = customerMap(db),
        rm = repMap(db);
      for (const v of db.vouchers) {
        if (v.kind !== 'receipt' || v.partyType !== 'customer' || v.status !== 'posted' || v.date < a || v.date > b) continue;
        const k = rm.get(cm.get(v.partyId)?.repId ?? '')?.name ?? 'المكتب',
          x = m.get(k) ?? [0, 0, 0, 0, 0];
        x[METHODS.findIndex(([id]) => id === v.method)] += v.amountSar;
        x[4] += v.amountSar;
        m.set(k, x);
      }
      return {
        cols: [col('المندوب'), ...METHODS.map(([, l]) => col(l, 'money')), col('الإجمالي', 'money')],
        rows: [...m].sort((p, q) => q[1][4] - p[1][4]).map(([k, x]) => [k, ...x]),
        chart: { col: 5 },
        kpis: METHODS.map(([, l], i) =>
          sar(
            l,
            sumBy([...m.values()], x => x[i]),
          ),
        ),
        note: 'البيع النقدي عند إصدار الفاتورة لا يدخل هنا، لأنه يُقبض بدون سند.',
      };
    },
  },
  {
    id: 'opex',
    op: 'finance.view',
    group: 'المالية',
    title: 'المصروفات حسب الشهر',
    sub: 'كل بند لآخر 4 أشهر',
    empty: 'تظهر البنود بعد ترحيل سندات صرف أو قيود مصروفات',
    run: db => {
      const months = [...new Set(db.journal.map(j => monthKey(j.date)))].sort().slice(-4),
        totals = months.map(m => ledgerTotals(db, { from: `${m}-01`, to: `${m}-31` }));
      return {
        cols: [col('البند'), ...months.map(m => col(fmtMonth(m), 'money')), col('المجموع', 'money')],
        rows: db.accounts
          .filter(a => a.parent === '52')
          .map(a => {
            const v = totals.map(t => (t.get(a.code)?.debit ?? 0) - (t.get(a.code)?.credit ?? 0));
            return [a.name, ...v, sumBy(v, x => x)] as Cell[];
          })
          .filter(r => Number(r[r.length - 1]) > 0)
          .sort((p, q) => Number(q[q.length - 1]) - Number(p[p.length - 1])),
        chart: { col: months.length + 1 },
        kpis: totals.map((t, i) =>
          sar(
            fmtMonth(months[i]),
            sumBy(
              db.accounts.filter(a => a.parent === '52'),
              a => (t.get(a.code)?.debit ?? 0) - (t.get(a.code)?.credit ?? 0),
            ),
          ),
        ),
      };
    },
  },
  {
    id: 'pay',
    op: 'hr.view',
    group: 'الموارد البشرية',
    title: 'كلفة الرواتب حسب القسم',
    sub: 'الصافي والكلفة الكاملة على الشركة في آخر مسير',
    empty: 'تظهر الأرقام بعد تجهيز أول مسير رواتب',
    run: db => {
      const run = db.payroll.at(-1),
        lines = run?.lines ?? [],
        m = new Map<string, [number, number, number]>();
      for (const l of lines) {
        const k = empMap(db).get(l.employeeId)?.dept ?? 'بدون قسم',
          x = m.get(k) ?? [0, 0, 0];
        m.set(k, [x[0] + 1, x[1] + l.net, x[2] + l.net + l.gosiCo + l.gosiEmp]);
      }
      return {
        cols: [col('القسم'), col('الموظفون', 'num'), col('الصافي', 'money'), col('الكلفة الكاملة', 'money')],
        rows: [...m].sort((a, b) => b[1][2] - a[1][2]).map(([k, x]) => [k, ...x]),
        chart: { col: 3 },
        kpis: [
          sar(
            'صافي الرواتب',
            sumBy(lines, l => l.net),
          ),
          sar(
            'التأمينات',
            sumBy(lines, l => l.gosiCo + l.gosiEmp),
          ),
          { l: 'الموظفون', v: num(lines.length) },
        ],
        note: run ? `مسير ${fmtMonth(run.month)}. الكلفة الكاملة هي الصافي مع التأمينات الاجتماعية.` : undefined,
      };
    },
  },
  {
    id: 'att',
    op: 'hr.view',
    group: 'الموارد البشرية',
    title: 'الحضور حسب الموظف',
    sub: 'أيام الحضور والتأخير والغياب والإجازة',
    empty: 'تظهر الأيام بعد تسجيل الحضور في هذه الفترة',
    period: true,
    run: (db, a, b) => {
      const m = new Map<string, Record<string, number>>();
      for (const x of db.attendance) {
        if (x.date < a || x.date > b || x.status === 'off') continue;
        const r = m.get(x.employeeId) ?? { present: 0, late: 0, absent: 0, leave: 0 };
        r[x.status]++;
        m.set(x.employeeId, r);
      }
      const rows = [...m]
          .map(([id, r]) => ({ e: empMap(db).get(id), r, due: r.present + r.late + r.absent }))
          .sort((x, y) => y.r.absent - x.r.absent || y.r.late - x.r.late),
        due = sumBy(rows, x => x.due),
        absent = sumBy(rows, x => x.r.absent);
      return {
        cols: [
          col('الموظف'),
          col('القسم'),
          col('حاضر', 'num'),
          col('متأخر', 'num'),
          col('غائب', 'num'),
          col('إجازة', 'num'),
          col('نسبة الحضور', 'pct'),
        ],
        rows: rows.map(({ e, r, due: d }) => [
          e?.name ?? '',
          e?.dept ?? '',
          r.present,
          r.late,
          r.absent,
          r.leave,
          d ? 1 - r.absent / d : '',
        ]),
        kpis: [
          { l: 'نسبة الحضور', v: due ? pct(1 - absent / due) : '—' },
          { l: 'أيام التأخير', v: num(sumBy(rows, x => x.r.late)) },
          { l: 'أيام الغياب', v: num(absent) },
          { l: 'أيام الإجازة', v: num(sumBy(rows, x => x.r.leave)) },
        ],
      };
    },
  },
];
