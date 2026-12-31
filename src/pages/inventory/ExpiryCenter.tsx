import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ShieldAlert, Truck, Warehouse as WhIcon, Van } from 'lucide-react';
import type { Batch } from '../../data/types';
import { useDB, useMay } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  DataTable,
  IconButton,
  PageHeader,
  Progress,
  Segmented,
  Stat,
  Tabs,
  type Column,
} from '../../components/ui';
import { BarChart } from '../../components/charts';
import { BATCH_STATUS, CsvButton, ExpiryCell, ProductCell } from '../../components/common';
import { ModuleSuggestions } from '../../components/ai';
import {
  BUCKET_LABEL,
  BUCKET_TONE,
  batchMap,
  expiryInfo,
  expiryRows,
  madeOn,
  productMap,
  repMap,
  type ExpiryBucket,
} from '../../lib/selectors';
import {
  TODAY,
  addDays,
  daysFromToday,
  fmtDate,
  fmtDateShort,
  fmtHijri,
  fmtMonth,
  monthKey,
  parse,
  weekday,
} from '../../lib/dates';
import { arBatches, arCartons, batchWord } from '../../lib/ar';
import { compact, money0, num, pct } from '../../lib/format';
import { lifeLeft, lotsOf } from '../../lib/shipments';
import { leftoverAtExpiry, paceKnown } from './shared';
import { BatchDrawer } from './BatchDrawer';

const HEX: Record<ExpiryBucket, string> = { expired: '#8E1F1F', d30: '#C83A3A', d60: '#C2740A', d90: '#E0A645', ok: '#14855A' };
const dayBucket = (d: number): ExpiryBucket => (d <= 0 ? 'expired' : d <= 30 ? 'd30' : d <= 60 ? 'd60' : d <= 90 ? 'd90' : 'ok');
const addMonths = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function ExpiryCenter() {
  const db = useDB();
  const rows = expiryRows(db),
    left = leftoverAtExpiry(db),
    pm = productMap(db);
  const [bucket, setBucket] = useState<ExpiryBucket | 'all'>('all');
  const [where, setWhere] = useState<'wh' | 'van' | 'road'>(
    // Before the first truck arrives, the only dates there are belong to the goods on the road
    !rows.length && db.shipments.some(s => s.status !== 'delivered') ? 'road' : 'wh',
  );
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState(monthKey(TODAY));
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? batchMap(db).get(openId) : undefined;
  // Weighed by what the goods cost, or by cartons for a person who does not see the costs
  const byCost = useMay()('cost'),
    worth = (b: Batch) => (byCost ? b.unitCost : 1);
  const totalValue = rows.reduce((s, r) => s + r.b.qty * worth(r.b), 0);
  const sums = (['expired', 'd30', 'd60', 'd90', 'ok'] as ExpiryBucket[]).map(k => {
    const x = rows.filter(r => r.bucket === k);
    return { k, n: x.length, qty: x.reduce((s, r) => s + r.b.qty, 0), value: x.reduce((s, r) => s + r.b.qty * r.b.unitCost, 0) };
  });
  const risk = rows.reduce((s, r) => s + (left.get(r.b.id) ?? 0) * worth(r.b), 0);
  const avgLeft = rows.reduce((s, r) => s + Math.max(0, r.remainingPct) * r.b.qty * worth(r.b), 0) / Math.max(1, totalValue);
  const weeks = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => {
        const from = addDays(TODAY, i * 7 + 1),
          to = addDays(TODAY, i * 7 + 7);
        const x = rows.filter(r => r.b.expiryDate >= from && r.b.expiryDate <= to);
        return {
          label: fmtDateShort(from).split(' ')[0] + '/' + (parse(from).getMonth() + 1),
          value: Math.round(x.reduce((s, r) => s + r.b.qty * (byCost ? r.b.unitCost : 1), 0)),
          sub: `${fmtDateShort(from)} - ${fmtDateShort(to)} · ${arBatches(x.length)}`,
          color: HEX[dayBucket(i * 7 + 1)],
        };
      }),
    [rows, byCost],
  );
  // month calendar
  const first = `${month}-01`,
    lead = (weekday(first) + 1) % 7; // weeks start on Saturday
  const dim = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
  const byDay = useMemo(() => {
    const m = new Map<string, typeof rows>();
    for (const r of rows) (m.get(r.b.expiryDate) ?? m.set(r.b.expiryDate, []).get(r.b.expiryDate)!).push(r);
    return m;
  }, [rows]);
  const shown = rows.filter(r => (bucket === 'all' || r.bucket === bucket) && (!day || r.b.expiryDate === day));
  const cols: Column<(typeof rows)[number]>[] = [
    {
      key: 'p',
      header: 'الصنف',
      cell: r => <ProductCell p={r.p} sub={<span className="num">{r.b.lot}</span>} />,
      sort: r => r.p.name,
    },
    {
      key: 'pd',
      header: 'الإنتاج',
      hideSm: true,
      cell: r => <span className="whitespace-nowrap text-ink-3">{madeOn(r.b)}</span>,
      sort: r => r.b.productionDate,
    },
    {
      key: 'ed',
      header: 'تاريخ الانتهاء',
      cell: r => <ExpiryCell date={r.b.expiryDate} days={r.days} />,
      sort: r => r.b.expiryDate,
    },
    {
      key: 'cons',
      header: 'العمر المستهلك',
      width: 130,
      hideSm: true,
      cell: r => (
        <div className="flex items-center gap-2">
          <Progress value={r.consumed} tone={BUCKET_TONE[r.bucket] as 'bad'} />
          <span className="w-8 text-2xs tabular-nums">{Math.round(r.consumed * 100)}%</span>
        </div>
      ),
      sort: r => r.consumed,
    },
    { key: 'loc', header: 'الموقع', cell: r => <span className="num text-xs">{r.b.location}</span>, sort: r => r.b.location },
    { key: 'q', header: 'كراتين', align: 'end', cell: r => num(r.b.qty), sort: r => r.b.qty },
    {
      key: 'v',
      op: 'cost',
      header: 'القيمة ر.س',
      align: 'end',
      cell: r => money0(r.b.qty * r.b.unitCost),
      sort: r => r.b.qty * r.b.unitCost,
    },
    {
      key: 'lf',
      header: 'متوقع أن يبقى',
      align: 'end',
      cell: r => {
        const l = left.get(r.b.id);
        if (l === undefined) return <span className="text-ink-4">—</span>;
        return l > 0 ? <span className="font-medium text-bad">{num(l)}</span> : <span className="text-ok">يُباع كاملاً</span>;
      },
      sort: r => left.get(r.b.id) ?? 0,
    },
    {
      key: 's',
      header: 'الحالة',
      cell: r => <Badge tone={BATCH_STATUS[r.b.status].tone}>{BATCH_STATUS[r.b.status].label}</Badge>,
    },
  ];
  const van = db.vanStock
    .map(v => ({ v, b: batchMap(db).get(v.batchId)!, p: pm.get(v.productId)!, rep: repMap(db).get(v.repId)! }))
    .filter(x => x.b)
    .sort((a, b) => a.b.expiryDate.localeCompare(b.b.expiryDate));
  const road = db.shipments
    .filter(x => x.status !== 'delivered')
    .flatMap(x => lotsOf(x).map(l => ({ ...l, ship: x.id, p: pm.get(l.productId)! })))
    .sort((a, b) => (a.expiryDate || '9').localeCompare(b.expiryDate || '9'));
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'مركز الصلاحيات']}
        title="مركز الصلاحيات"
        sub="تاريخ إنتاج وانتهاء كل دفعة في المستودع وعلى سيارات المناديب وفي الطريق"
        actions={
          <CsvButton
            name={`الصلاحيات-${TODAY}`}
            header={[
              'الصنف',
              'رقم الصنف',
              'الدفعة',
              'الإنتاج',
              'الانتهاء',
              'الأيام الباقية',
              'الموقع',
              'كراتين',
              'القيمة',
              'متوقع أن يبقى',
            ]}
            rows={() =>
              rows.map(r => [
                r.p.name,
                r.p.id,
                r.b.lot,
                r.b.productionUnknown ? '' : r.b.productionDate,
                r.b.expiryDate,
                r.days,
                r.b.location,
                r.b.qty,
                Math.round(r.b.qty * r.b.unitCost),
                left.get(r.b.id) ?? '',
              ])
            }
          />
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {sums.map(s => (
          <button
            key={s.k}
            onClick={() => {
              setBucket(bucket === s.k ? 'all' : s.k);
              setDay(null);
              setWhere('wh');
            }}
            className={cn(
              'rounded-2xl border bg-white p-3.5 text-right transition-all hover:shadow-card',
              bucket === s.k ? 'border-plum-800 ring-1 ring-plum-800' : 'border-line',
            )}
          >
            <div className="flex items-center gap-1.5 text-2xs text-ink-3">
              <span className="h-2 w-2 rounded-full" style={{ background: HEX[s.k] }} />
              {BUCKET_LABEL[s.k]}
            </div>
            <div className="mt-1.5 text-2xl font-semibold tabular-nums">
              {s.n}
              <span className="ms-1 text-xs font-normal text-ink-3">{batchWord(s.n)}</span>
            </div>
            <div className="mt-0.5 text-2xs text-ink-3 tabular-nums">
              {arCartons(s.qty)}
              {byCost && ` · ${compact(s.value)} ر.س`}
            </div>
          </button>
        ))}
        <div className="rounded-2xl bg-plum-800 p-3.5 text-white">
          <div className="flex items-center gap-1.5 text-2xs text-lilac-200">
            <ShieldAlert className="h-3 w-3" />
            {byCost ? 'قيمة معرضة للتلف' : 'كمية معرضة للتلف'}
          </div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums">
            {compact(risk)}
            <span className="ms-1 text-xs font-normal text-lilac-200">{byCost ? 'ر.س' : 'كرتونة'}</span>
          </div>
          <div className="mt-0.5 text-2xs text-lilac-200">
            {paceKnown(db)
              ? `${pct(risk / Math.max(1, totalValue))} من المخزون بمعدل البيع الحالي`
              : 'المنتهي فقط. يبدأ التوقع بعد أسبوعين من المبيعات'}
          </div>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,1fr)]">
        <Card>
          <CardHeader
            title={byCost ? 'قيمة البضاعة التي تنتهي كل أسبوع' : 'البضاعة التي تنتهي كل أسبوع'}
            sub={`الأسابيع الستة عشر القادمة، ${byCost ? 'بالتكلفة الواصلة' : 'بالكراتين'}`}
          />
          <BarChart
            data={weeks}
            height={236}
            tip={d => (
              <>
                <b>{d.sub}</b>
                <div>
                  {num(d.value)} {byCost ? 'ر.س' : 'كرتونة'}
                </div>
              </>
            )}
          />
          <div className="mt-2 grid grid-cols-3 gap-4 border-t border-line pt-3">
            <Stat label="متوسط العمر المتبقي" value={pct(avgLeft, 0)} hint={byCost ? 'مرجح بالقيمة' : 'مرجح بالكمية'} />
            <Stat
              label="أقرب انتهاء"
              value={fmtDateShort(rows.find(r => r.days > 0)?.b.expiryDate)}
              hint={rows.find(r => r.days > 0)?.p.name}
            />
            <Stat label="دفعات بالمستودع" value={rows.length} hint={arCartons(rows.reduce((s, r) => s + r.b.qty, 0))} />
          </div>
        </Card>
        <Card>
          <CardHeader
            title={fmtMonth(month)}
            sub={<>{fmtHijri(first).split(' ').slice(1).join(' ')} · اضغط اليوم لعرض دفعاته</>}
            actions={
              <>
                <IconButton label="الشهر السابق" onClick={() => setMonth(addMonths(month, -1))}>
                  <ChevronRight className="h-4 w-4" />
                </IconButton>
                <Button
                  size="sm"
                  onClick={() => {
                    setMonth(monthKey(TODAY));
                    setDay(null);
                  }}
                >
                  اليوم
                </Button>
                <IconButton label="الشهر التالي" onClick={() => setMonth(addMonths(month, 1))}>
                  <ChevronLeft className="h-4 w-4" />
                </IconButton>
              </>
            }
          />
          <div className="grid grid-cols-7 gap-1 text-center text-2xs text-ink-4">
            {['سبت', 'أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'].map(d => (
              <div key={d} className="pb-1">
                {d}
              </div>
            ))}
            {Array.from({ length: lead }).map((_, i) => (
              <div key={`e${i}`} />
            ))}
            {Array.from({ length: dim }).map((_, i) => {
              const d = `${month}-${String(i + 1).padStart(2, '0')}`,
                x = byDay.get(d),
                b = dayBucket(daysFromToday(d));
              return (
                <button
                  key={d}
                  disabled={!x}
                  onClick={() => {
                    setDay(day === d ? null : d);
                    setBucket('all');
                    setWhere('wh');
                  }}
                  title={x?.map(r => r.p.name).join('، ')}
                  className={cn(
                    'flex h-[42px] flex-col items-center justify-center rounded-lg text-xs tabular-nums transition-all',
                    d === TODAY && !x && 'ring-1 ring-ink',
                    x ? 'font-semibold text-white hover:opacity-90' : 'text-ink-3',
                    day === d && 'ring-2 ring-offset-1 ring-ink',
                  )}
                  style={x ? { background: HEX[b] } : undefined}
                >
                  <span>{i + 1}</span>
                  {x && (
                    <span className="text-[9px] font-normal opacity-90">
                      {x.length > 1 ? arBatches(x.length) : `${num(x[0].b.qty)} ك`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <Tabs
            className="mb-3"
            value={where}
            onChange={setWhere}
            items={[
              {
                value: 'wh',
                label: (
                  <span className="flex items-center gap-1.5">
                    <WhIcon className="h-3.5 w-3.5" />
                    في المستودع
                  </span>
                ),
                count: rows.length,
              },
              {
                value: 'van',
                label: (
                  <span className="flex items-center gap-1.5">
                    <Van className="h-3.5 w-3.5" />
                    على السيارات
                  </span>
                ),
                count: van.length,
              },
              {
                value: 'road',
                label: (
                  <span className="flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5" />
                    في الطريق
                  </span>
                ),
                count: road.length,
              },
            ]}
          />
          {where === 'wh' && (
            <DataTable
              rows={shown}
              columns={cols}
              empty="لا توجد دفعات في هذه القائمة"
              rowKey={r => r.b.id}
              onRow={r => setOpenId(r.b.id)}
              initialSort={{ key: 'ed', dir: 1 }}
              search={r => `${r.p.name} ${r.b.lot} ${r.b.location} ${r.p.id}`}
              searchPlaceholder="صنف أو دفعة أو موقع..."
              pageSize={14}
              toolbar={
                <>
                  {day && (
                    <Badge tone="plum">
                      ينتهي {fmtDate(day)}{' '}
                      <button onClick={() => setDay(null)} aria-label="إزالة">
                        ✕
                      </button>
                    </Badge>
                  )}
                  <Segmented
                    size="sm"
                    value={bucket}
                    onChange={b => {
                      setBucket(b);
                      setDay(null);
                    }}
                    items={[
                      { value: 'all', label: 'الكل' },
                      { value: 'expired', label: 'منتهية' },
                      { value: 'd30', label: '30 يوم' },
                      { value: 'd60', label: '60 يوم' },
                      { value: 'd90', label: '90 يوم' },
                    ]}
                  />
                </>
              }
            />
          )}
          {where === 'van' && (
            <DataTable
              rows={van}
              empty="لا توجد بضاعة في سيارات المناديب"
              rowKey={x => x.v.repId + x.v.batchId}
              onRow={x => setOpenId(x.b.id)}
              search={x => `${x.p.name} ${x.b.lot} ${x.rep.name}`}
              columns={[
                { key: 'p', header: 'الصنف', cell: x => <ProductCell p={x.p} sub={<span className="num">{x.b.lot}</span>} /> },
                { key: 'r', header: 'المندوب', cell: x => x.rep.name, sort: x => x.rep.name },
                { key: 'pd', header: 'الإنتاج', cell: x => madeOn(x.b) },
                {
                  key: 'ed',
                  header: 'تاريخ الانتهاء',
                  cell: x => <ExpiryCell date={x.b.expiryDate} days={expiryInfo(x.b).days} />,
                  sort: x => x.b.expiryDate,
                },
                { key: 'q', header: 'كراتين', align: 'end', cell: x => num(x.v.qty), sort: x => x.v.qty },
              ]}
            />
          )}
          {where === 'road' && (
            <DataTable
              rows={road}
              empty="لا توجد بضاعة في الطريق"
              rowKey={x => x.ship + x.key}
              rowTo={x => `/shipments/${x.ship}`}
              search={x => `${x.p.name} ${x.lot} ${x.ship}`}
              columns={[
                {
                  key: 'p',
                  header: 'الصنف',
                  cell: x => <ProductCell p={x.p} sub={<span className="num">{x.lot || x.p.id}</span>} />,
                },
                { key: 's', header: 'الشحنة', cell: x => <span className="num">{x.ship}</span>, sort: x => x.ship },
                { key: 'pd', header: 'الإنتاج', cell: x => fmtDate(x.productionDate) },
                {
                  key: 'ed',
                  header: 'تاريخ الانتهاء',
                  cell: x =>
                    x.expiryDate ? (
                      <ExpiryCell date={x.expiryDate} days={daysFromToday(x.expiryDate)} />
                    ) : (
                      <Badge tone="warn">لم يُكتب بعد</Badge>
                    ),
                  sort: x => x.expiryDate || '9',
                },
                {
                  key: 'sh',
                  header: 'العمر المتبقي',
                  cell: x => {
                    if (!x.expiryDate) return '—';
                    const r = lifeLeft(x.p, x.expiryDate, x.productionDate, TODAY);
                    return <Badge tone={r >= 0.66 ? 'ok' : r >= 0.5 ? 'warn' : 'bad'}>{pct(r, 0)}</Badge>;
                  },
                },
                { key: 'q', header: 'كراتين', align: 'end', cell: x => num(x.cartons), sort: x => x.cartons },
                { key: 'pl', header: 'طبليات', align: 'end', cell: x => x.pallets },
              ]}
            />
          )}
        </Card>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 2xl:grid-cols-1">
          <ModuleSuggestions module="inventory" />
          <Card>
            <CardHeader title="قواعد التنبيه" sub="يعمل النظام عليها تلقائياً" />
            <ul className="space-y-2.5 text-xs leading-5 text-ink-2">
              {[
                ['الصرف بالأقرب انتهاءً (FEFO)', 'كل فاتورة تسحب من أقرب دفعة صلاحية'],
                ['شرط العميل', 'الهايبر ماركت لا يستلم أقل من ثلثي العمر'],
                ['90 يوماً', 'تنبيه لمدير المبيعات'],
                ['60 يوماً', 'اقتراح عرض تصريف'],
                ['30 يوماً', 'إيقاف البيع للهايبر والسوبرماركت'],
                ['يوم الانتهاء', 'قفل الدفعة ومنع بيعها ثم محضر إتلاف'],
              ].map(([a, b]) => (
                <li key={a} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-400" />
                  <span>
                    <b className="font-semibold text-ink">{a}:</b> {b}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
      {open && <BatchDrawer batch={open as Batch} onClose={() => setOpenId(null)} />}
    </div>
  );
}
