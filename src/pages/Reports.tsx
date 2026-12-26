import { useMemo, useState } from 'react';
import { BarChart3, Boxes, Landmark, Receipt, Search, ShoppingCart, Users, type LucideIcon } from 'lucide-react';
import type { DB } from '../data/types';
import { useDB } from '../data/store';
import { agingBuckets, landedCost, ledgerTotals } from '../data/engine';
import { Card, CardHeader, cn, DataTable, Field, Input, PageHeader, Segmented, Stat, type Column } from '../components/ui';
import { BarChart, HBars } from '../components/charts';
import { CsvButton, PrintButton } from '../components/common';
import { Logo } from '../components/brand';
import {
  customerMap,
  empMap,
  expiryRows,
  BUCKET_LABEL,
  productMap,
  repMap,
  stockByProduct,
  supplierMap,
  velocity,
} from '../lib/selectors';
import { TODAY, addDays, fmtDate, fmtMonth, monthKey } from '../lib/dates';
import { compact, money0, num, pct } from '../lib/format';

type Cell = string | number;
type Kind = 'text' | 'money' | 'num' | 'pct' | 'date';
interface Out {
  cols: { h: string; k: Kind }[];
  rows: Cell[][];
  chart?: { col: number; label?: number; kind?: 'bar' | 'hbar' };
  kpis?: { l: string; v: string; u?: string }[];
  note?: string;
}
interface Rep {
  id: string;
  g: string;
  t: string;
  d: string;
  period?: boolean;
  run: (db: DB, from: string, to: string) => Out;
}
const T = (h: string, k: Kind = 'text') => ({ h, k });
/** Groups posted sales lines by any key; credit notes are deducted from the same key. */
function group(
  db: DB,
  from: string,
  to: string,
  key: (l: { productId: string }, i: { customerId: string; repId?: string; date: string; channel: string }) => string,
) {
  const m = new Map<string, { qty: number; net: number; cost: number; inv: Set<string> }>(),
    bc = new Map(db.batches.map(b => [b.id, b.unitCost])),
    im = new Map(db.invoices.map(i => [i.id, i]));
  const add = (k: string, q: number, n: number, c: number, id: string) => {
    const x = m.get(k) ?? { qty: 0, net: 0, cost: 0, inv: new Set() };
    x.qty += q;
    x.net += n;
    x.cost += c;
    x.inv.add(id);
    m.set(k, x);
  };
  for (const i of db.invoices)
    if (i.status === 'posted' && i.date >= from && i.date <= to)
      for (const l of i.lines)
        add(key(l, i), l.qty, l.qty * l.price * (1 - l.discPct / 100), l.qty * (bc.get(l.batchId) ?? 0), i.id);
  for (const c of db.creditNotes)
    if (c.date >= from && c.date <= to)
      for (const l of c.lines)
        add(
          key(l, im.get(c.invoiceId)!),
          -l.qty,
          -l.qty * l.price * (1 - l.discPct / 100),
          c.restock ? -l.qty * (bc.get(l.batchId) ?? 0) : 0,
          c.id,
        );
  return [...m].sort((a, b) => b[1].net - a[1].net);
}
const sales = (g: ReturnType<typeof group>, name: (k: string) => string, head: string, extra?: string): Out => {
  const t = g.reduce((s, [, x]) => ({ n: s.n + x.net, c: s.c + x.cost, q: s.q + x.qty }), { n: 0, c: 0, q: 0 });
  return {
    cols: [
      T(head),
      T('كراتين', 'num'),
      T(extra ?? 'فواتير', 'num'),
      T('صافي المبيعات', 'money'),
      T('التكلفة', 'money'),
      T('مجمل الربح', 'money'),
      T('الهامش', 'pct'),
      T('الحصة', 'pct'),
    ],
    rows: g.map(([k, x]) => [
      name(k),
      x.qty,
      x.inv.size,
      x.net,
      x.cost,
      x.net - x.cost,
      x.net ? 1 - x.cost / x.net : 0,
      t.n ? x.net / t.n : 0,
    ]),
    chart: { col: 3 },
    kpis: [
      { l: 'صافي المبيعات', v: compact(t.n), u: 'ر.س' },
      { l: 'مجمل الربح', v: compact(t.n - t.c), u: 'ر.س' },
      { l: 'الهامش', v: pct(t.n ? 1 - t.c / t.n : 0) },
      { l: 'الكراتين', v: num(t.q) },
    ],
  };
};
const REPORTS: Rep[] = [
  {
    id: 'prod',
    g: 'المبيعات',
    t: 'المبيعات والربحية حسب الصنف',
    d: 'أي صنف يربح وأيها يبيع فقط',
    period: true,
    run: (db, a, b) =>
      sales(
        group(db, a, b, l => l.productId),
        k => productMap(db).get(k)!.name,
        'الصنف',
      ),
  },
  {
    id: 'cat',
    g: 'المبيعات',
    t: 'المبيعات حسب الفئة',
    d: 'مصاصات، جيلي، شوكولا...',
    period: true,
    run: (db, a, b) =>
      sales(
        group(db, a, b, l => productMap(db).get(l.productId)!.category),
        k => k,
        'الفئة',
      ),
  },
  {
    id: 'cust',
    g: 'المبيعات',
    t: 'المبيعات والربحية حسب العميل',
    d: 'ترتيب العملاء بالربح الفعلي',
    period: true,
    run: (db, a, b) =>
      sales(
        group(db, a, b, (_, i) => i.customerId),
        k => customerMap(db).get(k)!.name,
        'العميل',
      ),
  },
  {
    id: 'rep',
    g: 'المبيعات',
    t: 'أداء المناديب',
    d: 'المبيعات مقابل الهدف',
    period: true,
    run: (db, a, b) => {
      const g = group(db, a, b, (_, i) => i.repId ?? 'المعرض'),
        rm = repMap(db),
        out = sales(g, k => rm.get(k)?.name ?? 'المعرض', 'المندوب');
      return {
        ...out,
        cols: [...out.cols, T('الهدف الشهري', 'money')],
        rows: g.map(([k], i) => [...out.rows[i], rm.get(k)?.target ?? 0]),
      };
    },
  },
  {
    id: 'dist',
    g: 'المبيعات',
    t: 'المبيعات حسب الحي والمدينة',
    d: 'أين تتركز المبيعات',
    period: true,
    run: (db, a, b) =>
      sales(
        group(db, a, b, (_, i) => {
          const c = customerMap(db).get(i.customerId)!;
          return c.city === 'الرياض' ? c.district : c.city;
        }),
        k => k,
        'المنطقة',
      ),
  },
  {
    id: 'type',
    g: 'المبيعات',
    t: 'المبيعات حسب نوع العميل',
    d: 'بقالات، سوبرماركت، جملة',
    period: true,
    run: (db, a, b) =>
      sales(
        group(db, a, b, (_, i) => customerMap(db).get(i.customerId)!.type),
        k => k,
        'النوع',
      ),
  },
  {
    id: 'month',
    g: 'المبيعات',
    t: 'المبيعات الشهرية',
    d: 'اتجاه البيع والهامش',
    run: db => {
      const g = group(db, '0', '9', (_, i) => monthKey(i.date)).sort((a, b) => a[0].localeCompare(b[0]));
      const o = sales(g, fmtMonth, 'الشهر');
      return { ...o, chart: { col: 3, kind: 'bar' } };
    },
  },
  {
    id: 'val',
    g: 'المخزون',
    t: 'تقييم المخزون',
    d: 'الكمية والقيمة بالتكلفة الواصلة',
    run: db => {
      const s = stockByProduct(db);
      const rows = db.products
        .map(p => {
          const x = s.get(p.id)!;
          return [p.name, p.category, x.qty, x.qty ? x.value / x.qty : 0, x.value, x.qty * p.priceWholesale];
        })
        .sort((a, b) => Number(b[4]) - Number(a[4]));
      const v = rows.reduce((q, r) => q + Number(r[4]), 0);
      return {
        cols: [
          T('الصنف'),
          T('الفئة'),
          T('الكمية', 'num'),
          T('متوسط التكلفة', 'money'),
          T('القيمة بالتكلفة', 'money'),
          T('القيمة بسعر الجملة', 'money'),
        ],
        rows,
        chart: { col: 4 },
        kpis: [
          { l: 'قيمة المخزون', v: compact(v), u: 'ر.س' },
          { l: 'بسعر البيع', v: compact(rows.reduce((q, r) => q + Number(r[5]), 0)), u: 'ر.س' },
        ],
      };
    },
  },
  {
    id: 'exp',
    g: 'المخزون',
    t: 'تواريخ صلاحية كل الدفعات',
    d: 'من الأقرب انتهاءً مع القيمة المعرّضة',
    run: db => {
      const e = expiryRows(db);
      return {
        cols: [
          T('الصنف'),
          T('الدفعة'),
          T('الإنتاج', 'date'),
          T('الانتهاء', 'date'),
          T('باقي (يوم)', 'num'),
          T('الشريحة'),
          T('الكمية', 'num'),
          T('القيمة', 'money'),
        ],
        rows: e.map(x => [
          x.p.name,
          x.b.lot,
          x.b.productionDate,
          x.b.expiryDate,
          x.days,
          BUCKET_LABEL[x.bucket],
          x.b.qty,
          x.b.qty * x.b.unitCost,
        ]),
        kpis: (['expired', 'd30', 'd60', 'd90'] as const).map(k => ({
          l: BUCKET_LABEL[k],
          v: compact(e.filter(x => x.bucket === k).reduce((s, x) => s + x.b.qty * x.b.unitCost, 0)),
          u: 'ر.س',
        })),
      };
    },
  },
  {
    id: 'slow',
    g: 'المخزون',
    t: 'سرعة الدوران والأصناف الراكدة',
    d: 'كم يوماً يكفي كل صنف',
    run: db => {
      const s = stockByProduct(db),
        v = velocity(db);
      return {
        cols: [T('الصنف'), T('الرصيد', 'num'), T('بيع يومي', 'num'), T('يكفي (يوم)', 'num'), T('القيمة', 'money'), T('التصنيف')],
        rows: db.products
          .map(p => {
            const q = s.get(p.id)!,
              d = v.get(p.id) ?? 0,
              c = d ? Math.round(q.qty / d) : 999;
            return [
              p.name,
              q.qty,
              Math.round(d * 10) / 10,
              c,
              q.value,
              c > 120 ? 'راكد' : c > 60 ? 'بطيء' : c > 10 ? 'طبيعي' : 'يحتاج طلب',
            ] as Cell[];
          })
          .sort((a, b) => Number(b[3]) - Number(a[3])),
        chart: { col: 3 },
      };
    },
  },
  {
    id: 'loss',
    g: 'المخزون',
    t: 'الهالك والمرتجعات',
    d: 'ما خسرناه ولماذا',
    period: true,
    run: (db, a, b) => {
      const pm = productMap(db),
        rows: Cell[][] = [
          ...db.creditNotes
            .filter(c => c.date >= a && c.date <= b)
            .flatMap(c =>
              c.lines.map(l => [
                c.date,
                pm.get(l.productId)!.name,
                c.restock ? 'مرتجع سليم' : 'مرتجع تالف',
                c.reason,
                l.qty,
                l.qty * l.price,
              ]),
            ),
          ...db.moves
            .filter(m => m.kind === 'dispose' && m.date >= a && m.date <= b)
            .map(m => [
              m.date,
              pm.get(m.productId)!.name,
              'إتلاف',
              m.ref,
              Math.abs(m.qty),
              Math.abs(m.qty) * (db.batches.find(x => x.id === m.batchId)?.unitCost ?? 0),
            ]),
        ];
      return {
        cols: [T('التاريخ', 'date'), T('الصنف'), T('النوع'), T('السبب'), T('الكمية', 'num'), T('القيمة', 'money')],
        rows: rows.sort((x, y) => String(y[0]).localeCompare(String(x[0]))),
      };
    },
  },
  {
    id: 'ship',
    g: 'المشتريات',
    t: 'التكلفة الواصلة لكل شحنة',
    d: 'بضاعة ونقل وجمارك للكرتونة',
    run: db => ({
      cols: [
        T('الشحنة'),
        T('المورد'),
        T('الكراتين', 'num'),
        T('قيمة البضاعة', 'money'),
        T('التكاليف المضافة', 'money'),
        T('نسبة الإضافة', 'pct'),
        T('الكرتونة الواصلة', 'money'),
      ],
      rows: db.shipments
        .filter(s => s.pallets.length)
        .map(s => {
          const r = landedCost(db, s),
            g = r.rows.reduce((q, x) => q + x.valueSar, 0),
            add = r.rows.reduce((q, x) => q + x.unitCost * x.cartons, 0) - g,
            n = r.rows.reduce((q, x) => q + x.cartons, 0);
          return [s.id, supplierMap(db).get(s.supplierId)?.name ?? '', n, g, add, g ? add / g : 0, n ? (g + add) / n : 0];
        }),
      chart: { col: 6 },
    }),
  },
  {
    id: 'supp',
    g: 'المشتريات',
    t: 'تقييم الموردين',
    d: 'الالتزام والجودة وحجم التعامل',
    run: db => ({
      cols: [
        T('المورد'),
        T('المدينة'),
        T('الأوامر', 'num'),
        T('قيمة الأوامر ($)', 'num'),
        T('الالتزام بالموعد', 'pct'),
        T('الجودة', 'pct'),
        T('التوريد (يوم)', 'num'),
      ],
      rows: db.suppliers
        .filter(s => s.kind === 'goods')
        .map(s => {
          const p = db.pos.filter(x => x.supplierId === s.id);
          return [
            s.name,
            s.city,
            p.length,
            Math.round(p.reduce((q, x) => q + x.lines.reduce((w, l) => w + l.qty * l.priceUsd, 0), 0)),
            s.onTimePct,
            s.qualityPct,
            s.leadDays,
          ];
        }),
      chart: { col: 3 },
    }),
  },
  {
    id: 'aging',
    g: 'المالية',
    t: 'أعمار ديون العملاء',
    d: 'من تأخر وكم',
    run: db => {
      const c = db.customers
          .map(x => ({ x, a: agingBuckets(db, x.id) }))
          .filter(r => r.a.total > 0.01)
          .sort((p, q) => q.a.total - p.a.total),
        t = agingBuckets(db);
      return {
        cols: [
          T('العميل'),
          T('المندوب'),
          T('غير مستحق', 'money'),
          T('1 - 30', 'money'),
          T('31 - 60', 'money'),
          T('61 - 90', 'money'),
          T('+90', 'money'),
          T('الإجمالي', 'money'),
        ],
        rows: c.map(({ x, a }) => [x.name, repMap(db).get(x.repId)?.name ?? '', a.current, a.d30, a.d60, a.d90, a.d90p, a.total]),
        kpis: [
          { l: 'إجمالي الذمم', v: compact(t.total), u: 'ر.س' },
          { l: 'متأخر', v: compact(t.total - t.current), u: 'ر.س' },
          { l: 'أكثر من 60 يوماً', v: compact(t.d90 + t.d90p), u: 'ر.س' },
        ],
      };
    },
  },
  {
    id: 'coll',
    g: 'المالية',
    t: 'التحصيل حسب المندوب',
    d: 'سندات القبض وطرقها',
    period: true,
    run: (db, a, b) => {
      const m = new Map<string, number[]>();
      for (const v of db.vouchers)
        if (v.kind === 'receipt' && v.partyType === 'customer' && v.status === 'posted' && v.date >= a && v.date <= b) {
          const k = repMap(db).get(customerMap(db).get(v.partyId)?.repId ?? '')?.name ?? 'المكتب',
            x = m.get(k) ?? [0, 0, 0, 0, 0];
          x[['cash', 'transfer', 'cheque', 'mada'].indexOf(v.method)] += v.amountSar;
          x[4] += v.amountSar;
          m.set(k, x);
        }
      return {
        cols: [
          T('المندوب'),
          T('نقد', 'money'),
          T('تحويل', 'money'),
          T('شيك', 'money'),
          T('مدى', 'money'),
          T('الإجمالي', 'money'),
        ],
        rows: [...m].sort((p, q) => q[1][4] - p[1][4]).map(([k, x]) => [k, ...x]),
        chart: { col: 5 },
      };
    },
  },
  {
    id: 'opex',
    g: 'المالية',
    t: 'المصروفات حسب الشهر',
    d: 'كل بند مقابل الشهر السابق',
    run: db => {
      const ms = [...new Set(db.journal.map(j => monthKey(j.date)))].sort().slice(-4),
        t = ms.map(m => ledgerTotals(db, { from: `${m}-01`, to: `${m}-31` }));
      return {
        cols: [T('البند'), ...ms.map(m => T(fmtMonth(m), 'money')), T('المجموع', 'money')],
        rows: db.accounts
          .filter(a => a.parent === '52')
          .map(a => {
            const v = t.map(x => {
              const b = x.get(a.code);
              return b ? b.debit - b.credit : 0;
            });
            return [a.name, ...v, v.reduce((p, q) => p + q, 0)] as Cell[];
          })
          .filter(r => Number(r[r.length - 1]) > 0)
          .sort((p, q) => Number(q[q.length - 1]) - Number(p[p.length - 1])),
        chart: { col: ms.length + 1 },
      };
    },
  },
  {
    id: 'pay',
    g: 'الموارد البشرية',
    t: 'كلفة الرواتب حسب القسم',
    d: 'آخر مسير',
    run: db => {
      const r = db.payroll[db.payroll.length - 1],
        m = new Map<string, number[]>();
      for (const l of r.lines) {
        const d = empMap(db).get(l.employeeId)!.dept,
          x = m.get(d) ?? [0, 0, 0];
        x[0]++;
        x[1] += l.net;
        x[2] += l.net + l.gosiCo + l.gosiEmp;
        m.set(d, x);
      }
      return {
        cols: [T('القسم'), T('الموظفون', 'num'), T('الصافي', 'money'), T('الكلفة الكاملة', 'money')],
        rows: [...m].sort((a, b) => b[1][2] - a[1][2]).map(([k, x]) => [k, ...x]),
        chart: { col: 3 },
      };
    },
  },
];
const ICONS: Record<string, LucideIcon> = {
  المبيعات: Receipt,
  المخزون: Boxes,
  المشتريات: ShoppingCart,
  المالية: Landmark,
  'الموارد البشرية': Users,
};
const show = (v: Cell, k: Kind) =>
  k === 'money'
    ? money0(Number(v))
    : k === 'num'
      ? Number(v).toLocaleString('en-US')
      : k === 'pct'
        ? pct(Number(v))
        : k === 'date'
          ? fmtDate(String(v))
          : v;
export default function Reports() {
  const db = useDB(),
    [id, setId] = useState('prod'),
    [q, setQ] = useState(''),
    [from, setFrom] = useState(`${TODAY.slice(0, 7)}-01`),
    [to, setTo] = useState(TODAY);
  const r = REPORTS.find(x => x.id === id)!,
    out = useMemo(() => r.run(db, from, to), [r, db, from, to]),
    rows = out.rows.map((c, i) => ({ c, i }));
  const cols: Column<(typeof rows)[number]>[] = out.cols.map((c, k) => ({
    key: String(k),
    header: c.h,
    align: c.k === 'text' || c.k === 'date' ? 'start' : 'end',
    sort: x => x.c[k],
    cell: x => <span className={cn(k === 0 && 'font-medium', c.k === 'money' && 'tabular-nums')}>{show(x.c[k], c.k)}</span>,
  }));
  const ch =
    out.chart &&
    rows.slice(0, 10).map(x => ({ label: String(x.c[out.chart!.label ?? 0]), value: Math.round(Number(x.c[out.chart!.col])) }));
  const preset = (d: string) => {
    if (d === 'm') {
      setFrom(`${TODAY.slice(0, 7)}-01`);
      setTo(TODAY);
    } else if (d === 'p') {
      const e = addDays(`${TODAY.slice(0, 7)}-01`, -1);
      setFrom(`${e.slice(0, 7)}-01`);
      setTo(e);
    } else {
      setFrom(addDays(TODAY, -90));
      setTo(TODAY);
    }
  };
  const cur = from === `${TODAY.slice(0, 7)}-01` ? 'm' : from === addDays(TODAY, -90) ? 'q' : 'p';
  return (
    <div>
      <PageHeader
        crumbs={['التقارير']}
        title="التقارير"
        sub={`${REPORTS.length} تقريراً من بيانات النظام مباشرة، كلها تُصدّر وتُطبع`}
        actions={
          <>
            <CsvButton
              name={`${r.t}-${TODAY}`}
              header={out.cols.map(c => c.h)}
              rows={() => out.rows.map(x => x.map((v, i) => (out.cols[i].k === 'money' ? Math.round(Number(v) * 100) / 100 : v)))}
            />
            <PrintButton />
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[270px_minmax(0,1fr)]">
        <Card className="no-print !p-3">
          <div className="relative mb-2">
            <Search className="absolute start-3 top-2.5 h-4 w-4 text-ink-4" />
            <Input className="ps-9" placeholder="ابحث عن تقرير..." value={q} onChange={e => setQ(e.target.value)} />
          </div>
          {Object.keys(ICONS).map(g => {
            const l = REPORTS.filter(x => x.g === g && (x.t + x.d).includes(q)),
              I = ICONS[g];
            return (
              l.length > 0 && (
                <div key={g} className="mb-2">
                  <div className="flex items-center gap-1.5 px-2 py-1.5 text-2xs font-semibold text-ink-3">
                    <I className="h-3.5 w-3.5" />
                    {g}
                  </div>
                  {l.map(x => (
                    <button
                      key={x.id}
                      onClick={() => setId(x.id)}
                      className={cn(
                        'block w-full rounded-xl px-3 py-2 text-right text-sm',
                        id === x.id ? 'bg-plum-50 font-semibold text-plum-800' : 'hover:bg-canvas',
                      )}
                    >
                      {x.t}
                    </button>
                  ))}
                </div>
              )
            );
          })}
        </Card>
        <div className="print-sheet min-w-0 space-y-4">
          <Card>
            <div className="print-only mb-3">
              <Logo />
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-base font-semibold">
                  <BarChart3 className="h-4 w-4 text-plum-600" />
                  {r.t}
                </div>
                <div className="text-xs text-ink-3">
                  {r.d}
                  {r.period && ` · من ${fmtDate(from)} إلى ${fmtDate(to)}`}
                </div>
              </div>
              {r.period && (
                <div className="no-print flex flex-wrap items-end gap-2">
                  <Segmented
                    size="sm"
                    value={cur}
                    onChange={preset}
                    items={[
                      { value: 'm', label: 'هذا الشهر' },
                      { value: 'p', label: 'الشهر السابق' },
                      { value: 'q', label: '90 يوماً' },
                    ]}
                  />
                  <Field label="من">
                    <Input type="date" value={from} onChange={e => setFrom(e.target.value)} />
                  </Field>
                  <Field label="إلى">
                    <Input type="date" value={to} onChange={e => setTo(e.target.value)} />
                  </Field>
                </div>
              )}
            </div>
            {out.kpis && (
              <div className="mt-4 grid grid-cols-2 gap-5 border-t border-line pt-4 md:grid-cols-4">
                {out.kpis.map(k => (
                  <Stat key={k.l} label={k.l} value={k.v} unit={k.u} />
                ))}
              </div>
            )}
          </Card>
          {ch && ch.length > 1 && (
            <Card>
              <CardHeader title={out.cols[out.chart!.col].h} sub={rows.length > 10 ? 'أعلى 10' : undefined} />
              {out.chart!.kind === 'bar' ? <BarChart height={190} data={ch} /> : <HBars rows={ch} />}
            </Card>
          )}
          <DataTable
            key={id}
            rows={rows}
            columns={cols}
            rowKey={x => String(x.i)}
            pageSize={20}
            dense
            search={x => x.c.join(' ')}
          />
        </div>
      </div>
    </div>
  );
}
