import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Boxes, Landmark, Receipt, Search, ShoppingCart, Target, UserCog, Users, type LucideIcon } from 'lucide-react';
import { useDB, useMay } from '../data/store';
import {
  Card,
  CardHeader,
  cn,
  DataTable,
  Empty,
  Field,
  Input,
  PageHeader,
  Segmented,
  Select,
  Stat,
  type Column,
} from '../components/ui';
import { BarChart, HBars } from '../components/charts';
import { CsvButton, PrintButton } from '../components/common';
import { Logo } from '../components/brand';
import { REPORT_GROUPS, REPORTS, seen, type Cell, type Kind, type Report } from '../lib/reports';
import { arCount } from '../lib/ar';
import { TODAY, addDays, fmtDate } from '../lib/dates';
import { money0, num, pct } from '../lib/format';

const ICONS: Record<Report['group'], LucideIcon> = {
  المبيعات: Receipt,
  المناديب: Target,
  العملاء: Users,
  المخزون: Boxes,
  المشتريات: ShoppingCart,
  المالية: Landmark,
  'الموارد البشرية': UserCog,
};
const show = (v: Cell, k: Kind) => {
  if (v === '') return <span className="text-ink-4">—</span>;
  if (k === 'money') return money0(Number(v));
  if (k === 'num') return num(Number(v));
  if (k === 'pct') return pct(Number(v));
  return k === 'date' ? fmtDate(String(v)) : v;
};
/** What goes to the CSV file: full numbers, so a spreadsheet can add them up. */
const plain = (v: Cell, k: Kind): Cell =>
  v === '' || (k !== 'money' && k !== 'pct') ? v : Math.round(Number(v) * (k === 'pct' ? 1e4 : 100)) / (k === 'pct' ? 1e4 : 100);

const MONTH = `${TODAY.slice(0, 7)}-01`,
  LAST = addDays(MONTH, -1);
const PERIODS = [
  { value: 'm', label: 'هذا الشهر', from: MONTH, to: TODAY },
  { value: 'p', label: 'الشهر السابق', from: `${LAST.slice(0, 7)}-01`, to: LAST },
  { value: 'q', label: '90 يوماً', from: addDays(TODAY, -89), to: TODAY },
  { value: 'y', label: 'هذه السنة', from: `${TODAY.slice(0, 4)}-01-01`, to: TODAY },
];

export default function Reports() {
  const may = useMay(),
    mine = REPORTS.filter(r => may(r.op));
  return mine.length ? <Page list={mine} /> : <Empty title="لا توجد تقارير ضمن صلاحياتك" />;
}

function Page({ list: reports }: { list: Report[] }) {
  const db = useDB(),
    [params, setParams] = useSearchParams(),
    [q, setQ] = useState(''),
    [from, setFrom] = useState(MONTH),
    [to, setTo] = useState(TODAY);
  const r = reports.find(x => x.id === params.get('r')) ?? reports[0],
    open = (id: string) => setParams({ r: id }, { replace: true }),
    out = useMemo(() => seen(r.run(db, from, to)), [r, db, from, to]),
    rows = out.rows.map((c, i) => ({ c, i }));
  const cols: Column<(typeof rows)[number]>[] = out.cols.map((c, k) => ({
    key: String(k),
    header: c.h,
    align: c.k === 'text' || c.k === 'date' ? 'start' : 'end',
    wrap: c.k === 'text' && k > 0,
    sort: x => x.c[k],
    cell: x => <span className={cn(k === 0 && 'font-medium')}>{show(x.c[k], c.k)}</span>,
  }));
  const chart = out.chart,
    bars = chart
      ? rows
          .slice(chart.kind === 'bar' ? -12 : 0, chart.kind === 'bar' ? undefined : 10)
          .map(x => ({ label: String(x.c[0]), value: Math.round(Number(x.c[chart.col])) }))
      : [];
  const found = REPORT_GROUPS.map(g => ({
    g,
    list: reports.filter(x => x.group === g && `${x.title} ${x.sub}`.includes(q.trim())),
  })).filter(x => x.list.length);

  return (
    <div>
      <PageHeader
        crumbs={['التقارير']}
        title="التقارير"
        sub={`${arCount(reports.length, ['تقرير واحد', 'تقريران', 'تقارير', 'تقريراً'])} من بيانات النظام مباشرة، كلها تُصدّر وتُطبع`}
        actions={
          <>
            <CsvButton
              name={`${r.title}-${TODAY}`}
              header={out.cols.map(c => c.h)}
              rows={() => out.rows.map(x => x.map((v, i) => plain(v, out.cols[i].k)))}
            />
            <PrintButton />
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 min-[1360px]:grid-cols-[218px_minmax(0,1fr)] 2xl:grid-cols-[270px_minmax(0,1fr)]">
        <Select
          aria-label="التقرير"
          className="no-print !h-11 font-medium min-[1360px]:hidden"
          value={r.id}
          onChange={e => open(e.target.value)}
        >
          {REPORT_GROUPS.filter(g => reports.some(x => x.group === g)).map(g => (
            <optgroup key={g} label={g}>
              {reports
                .filter(x => x.group === g)
                .map(x => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
        <Card className="no-print hidden !p-3 min-[1360px]:block">
          <div className="relative mb-2">
            <Search className="absolute start-3 top-2.5 h-4 w-4 text-ink-4" />
            <Input
              className="ps-9"
              aria-label="ابحث عن تقرير"
              placeholder="ابحث عن تقرير..."
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>
          {found.map(({ g, list }) => {
            const I = ICONS[g];
            return (
              <div key={g} className="mb-2">
                <div className="flex items-center gap-1.5 px-2 py-1.5 text-2xs font-semibold text-ink-3">
                  <I className="h-3.5 w-3.5" />
                  {g}
                </div>
                {list.map(x => (
                  <button
                    key={x.id}
                    onClick={() => open(x.id)}
                    className={cn(
                      'block w-full rounded-xl px-3 py-1.5 text-right text-sm',
                      r.id === x.id ? 'bg-plum-50 font-semibold text-plum-800' : 'hover:bg-canvas',
                    )}
                  >
                    {x.title}
                  </button>
                ))}
              </div>
            );
          })}
          {!found.length && <div className="px-2 py-6 text-center text-sm text-ink-3">لا يوجد تقرير بهذا الاسم</div>}
        </Card>
        {/* Many columns need a sheet on its side */}
        <div className={cn('print-sheet min-w-0 space-y-4', out.cols.length > 8 && 'print-wide')}>
          <Card>
            <div className="print-only mb-3">
              <Logo />
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-base font-semibold">
                  <BarChart3 className="h-4 w-4 text-plum-600" />
                  {r.title}
                </div>
                <div className="text-xs text-ink-3">
                  {r.sub}
                  {r.period && ` · من ${fmtDate(from)} إلى ${fmtDate(to)}`}
                </div>
              </div>
              {r.period && (
                <div className="no-print flex max-w-full flex-wrap items-end gap-2">
                  <Segmented
                    size="sm"
                    value={PERIODS.find(p => p.from === from && p.to === to)?.value ?? ''}
                    onChange={v => {
                      const p = PERIODS.find(x => x.value === v)!;
                      setFrom(p.from);
                      setTo(p.to);
                    }}
                    items={PERIODS}
                  />
                  <Field label="من">
                    <Input type="date" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} />
                  </Field>
                  <Field label="إلى">
                    <Input type="date" value={to} min={from} onChange={e => e.target.value && setTo(e.target.value)} />
                  </Field>
                </div>
              )}
            </div>
            {out.kpis && rows.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-5 border-t border-line pt-4 md:grid-cols-4">
                {out.kpis.map(k => (
                  <Stat key={k.l} label={k.l} value={k.v} unit={k.u} />
                ))}
              </div>
            )}
            {out.note && <div className="mt-3 text-xs text-ink-3">{out.note}</div>}
          </Card>
          {chart && bars.length > 1 && bars.some(b => b.value > 0) && (
            <Card>
              <CardHeader
                title={out.cols[chart.col].h}
                sub={rows.length > bars.length ? `أعلى ${num(bars.length)}` : undefined}
              />
              {chart.kind === 'bar' ? <BarChart height={190} data={bars} /> : <HBars rows={bars} />}
            </Card>
          )}
          <DataTable
            key={r.id}
            rows={rows}
            columns={cols}
            rowKey={x => String(x.i)}
            pageSize={20}
            dense
            search={x => x.c.join(' ')}
            empty={<Empty title={r.period ? 'لا توجد بيانات في هذه الفترة' : 'لا توجد بيانات بعد'} sub={r.empty} />}
          />
        </div>
      </div>
    </div>
  );
}
