import { arDays } from '../lib/ar';
import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Truck, Wallet, TrendingUp, ArrowLeft, Thermometer, Gauge, Package } from 'lucide-react';
import { useDB } from '../data/store';
import { AIBadge, Avatar, Badge, Button, Card, CardHeader, Progress, Segmented, Stat, cn } from '../components/ui';
import { BarChart, Donut, Sparkline, CAT, Legend } from '../components/charts';
import { SuggestionCard } from '../components/ai';
import { RegionMap } from '../components/map/RegionMap';
import { ProductIcon } from '../components/brand';
import { StageBar, SHIP_STATUS, shipTone, palletVis } from './shipments/shared';
import {
  BUCKET_LABEL,
  BUCKET_TONE,
  cashPosition,
  collectionsBetween,
  customerMap,
  docExpiry,
  expiryRows,
  salesBetween,
  salesByDay,
  stockByProduct,
  velocity,
  arrival,
  isHeld,
} from '../lib/selectors';
import { agingBuckets } from '../data/engine';
import { D, TODAY, dayName, fmtDate, fmtDateShort, parse } from '../lib/dates';
import { compact, money, money0, num, pct } from '../lib/format';

const Truck3D = lazy(() => import('../components/truck/Truck3D'));
const greet = () => (new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير');

export default function Dashboard() {
  const db = useDB();
  const nav = useNavigate();
  const [period, setPeriod] = useState<'today' | 'week' | 'month'>('month');
  const [shipId, setShipId] = useState('SH-2026-031');
  const span = { today: 0, week: 6, month: 29 }[period];
  const cur = salesBetween(db, D(-span), TODAY),
    prev = salesBetween(db, D(-span * 2 - 1), D(-span - 1));
  const coll = collectionsBetween(db, D(-span), TODAY);
  const delta = prev.net ? cur.net / prev.net - 1 : 0;
  const days = salesByDay(db, 14);
  const exp = expiryRows(db);
  const byBucket = (['expired', 'd30', 'd60', 'd90'] as const).map(b => {
    const r = exp.filter(x => x.bucket === b);
    return { b, n: r.length, qty: r.reduce((s, x) => s + x.b.qty, 0), value: r.reduce((s, x) => s + x.b.qty * x.b.unitCost, 0) };
  });
  const cash = cashPosition(db),
    aging = agingBuckets(db);
  const live = db.shipments.filter(s => s.status !== 'delivered');
  const s = db.shipments.find(x => x.id === shipId)!;
  const sug = db.suggestions.filter(x => x.status === 'pending');
  const cm = customerMap(db);
  const stock = stockByProduct(db),
    vel = velocity(db);
  const invValue = [...stock.values()].reduce((a, x) => a + x.value, 0);
  const low = db.products
    .map(p => ({
      p,
      q: stock.get(p.id)!.sellable,
      cover: (vel.get(p.id) ?? 0) > 0 ? stock.get(p.id)!.sellable / vel.get(p.id)! : 999,
    }))
    .filter(x => x.cover < 14)
    .sort((a, b) => a.cover - b.cover)
    .slice(0, 5);
  const docs = db.compliance
    .map(d => ({ d, ...docExpiry(d) }))
    .filter(x => x.days <= 45)
    .sort((a, b) => a.days - b.days);
  const agSeg = [
    { label: 'غير مستحق', value: aging.current, color: CAT[3] },
    { label: '1-30 يوم', value: aging.d30, color: CAT[1] },
    { label: '31-60 يوم', value: aging.d60, color: CAT[2] },
    { label: 'أكثر من 60', value: aging.d90 + aging.d90p, color: CAT[0] },
  ];
  // Below the two-column width the page is one stream, and the truck comes before the figures.
  return (
    <div className="max-xl:flex max-xl:flex-col max-xl:gap-4">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 max-xl:-order-3 max-xl:mb-0">
        <div>
          <div className="text-2xs text-ink-3">
            {dayName(TODAY)} {fmtDate(TODAY)}
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight">{greet()}، سامر</h1>
          <div className="text-sm text-ink-3">هذا ما يحتاج انتباهك في عمليات اليوم.</div>
        </div>
        <Segmented
          value={period}
          onChange={setPeriod}
          items={[
            { value: 'today', label: 'اليوم' },
            { value: 'week', label: '7 أيام' },
            { value: 'month', label: '30 يوماً' },
          ]}
        />
      </div>

      <div className="mb-5 grid grid-cols-2 gap-x-6 gap-y-5 border-y border-line-2 py-4 max-xl:-order-1 max-xl:mb-0 md:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="صافي المبيعات"
          value={compact(cur.net)}
          unit="ر.س"
          delta={prev.net ? `${delta >= 0 ? '+' : ''}${pct(delta)}` : undefined}
          deltaTone={delta >= 0 ? 'ok' : 'bad'}
          hint={`${num(cur.count)} فاتورة`}
        />
        <Stat label="التحصيلات" value={compact(coll)} unit="ر.س" hint="نقد ومدى وتحويل وشيكات" />
        <Stat label="هامش الربح" value={pct(cur.margin)} hint="بعد التكلفة الواصلة" />
        <Stat label="النقد والبنوك" value={compact(cash.total)} unit="ر.س" hint={`${cash.rows.length} حسابات`} />
        <Stat
          label="قيمة المخزون"
          value={compact(invValue)}
          unit="ر.س"
          hint={`${num([...stock.values()].reduce((a, x) => a + x.qty, 0))} كرتونة`}
        />
        <Stat
          label="تنتهي خلال 90 يوماً"
          value={byBucket.slice(1).reduce((a, x) => a + x.n, 0)}
          unit="دفعات"
          delta={byBucket[0].n ? `${byBucket[0].n} منتهية` : undefined}
          deltaTone="bad"
          hint={`بقيمة ${compact(byBucket.slice(1).reduce((a, x) => a + x.value, 0))} ر.س`}
        />
      </div>

      <div className="max-xl:contents xl:grid xl:grid-cols-[minmax(0,1.75fr)_minmax(330px,1fr)] xl:gap-4">
        <div className="max-xl:contents xl:space-y-4">
          <Card className="overflow-hidden bg-gradient-to-b from-white to-canvas/70 max-xl:-order-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex gap-1.5">
                  {live.map(x => (
                    <button
                      key={x.id}
                      onClick={() => setShipId(x.id)}
                      className={cn(
                        'num rounded-full px-2.5 py-1 text-2xs font-medium transition-colors',
                        x.id === shipId ? 'bg-ink text-white' : 'bg-canvas text-ink-3 hover:text-ink',
                      )}
                    >
                      {x.id.slice(-3)}
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex items-center gap-2 text-xl font-semibold">
                  {s.origin} ← الرياض{' '}
                  <Badge tone={SHIP_STATUS[s.status].tone} dot>
                    {SHIP_STATUS[s.status].label}
                  </Badge>
                </div>
              </div>
              <div className="flex gap-7 text-left">
                {[
                  ['موعد الوصول', ...(isHeld(s) ? arrival(s) : [s.etaTime, fmtDateShort(s.eta)])],
                  ['الحمولة', `${s.pallets.length} طبلية`, `${num(s.cartons)} كرتونة`],
                  [
                    'أقرب انتهاء',
                    fmtDateShort(s.pallets.map(p => p.expiryDate).sort()[0]),
                    String(parse(s.pallets.map(p => p.expiryDate).sort()[0]).getFullYear()),
                  ],
                ].map(([a, b, c]) => (
                  <div key={a}>
                    <div className="text-2xs text-ink-3">{a}</div>
                    <div className="mt-0.5 text-lg font-semibold tabular-nums">{b}</div>
                    <div className="text-2xs text-ink-3 tabular-nums">{c}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="relative -mx-4">
              <Suspense fallback={<div className="h-[300px]" />}>
                <Truck3D height={300} moving={s.speed > 0} interactive pallets={palletVis(db, s)} />
              </Suspense>
              <div className="pointer-events-none absolute bottom-3 start-4 flex items-end gap-2">
                <div className="flex items-center gap-2 rounded-xl border border-line bg-white/95 px-3 py-2 shadow-card">
                  <Avatar text={s.truckSa.driver.slice(0, 2)} size={26} />
                  <div>
                    <div className="text-xs font-semibold">{s.truckSa.driver}</div>
                    <div className="text-2xs text-ink-3">{s.truckSa.plate}</div>
                  </div>
                </div>
                <div className="flex w-fit items-center gap-1.5 rounded-xl border border-line bg-white/95 px-3 py-1.5 text-xs shadow-card">
                  <Gauge className="h-3.5 w-3.5 text-ink-3" />
                  <b>{s.speed}</b> كم/س
                </div>
              </div>
              <div className="pointer-events-none absolute end-4 top-2 flex flex-col items-end gap-2">
                <div className="flex items-center gap-1.5 rounded-xl border border-line bg-white/95 px-3 py-1.5 text-xs shadow-card">
                  <Thermometer className="h-3.5 w-3.5 text-info" />
                  المقطورة <b className="num">{s.temps[s.temps.length - 1]}°</b> من {s.reeferSet}°
                </div>
                <div className="flex items-center gap-1.5 rounded-xl border border-line bg-white/95 px-3 py-1.5 text-xs shadow-card">
                  <Package className="h-3.5 w-3.5 text-ink-3" />
                  <b>{num(s.weightKg)}</b> كغ
                </div>
              </div>
            </div>
            <StageBar s={s} />
            <div className="mt-2 flex justify-end">
              <Button size="sm" onClick={() => nav(`/shipments/${s.id}`)} icon={<ArrowLeft className="h-3.5 w-3.5" />}>
                ملف الشحنة ومخطط الحمولة
              </Button>
            </div>
          </Card>

          <Card>
            <CardHeader
              icon={<CalendarClock className="h-4 w-4" />}
              title="تواريخ الصلاحية"
              sub="كل دفعة موجودة بالمستودع مرتبة حسب الأقرب انتهاءً"
              actions={
                <Button size="sm" variant="soft" onClick={() => nav('/inventory/expiry')}>
                  مركز الصلاحيات
                </Button>
              }
            />
            <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
              {byBucket.map(x => (
                <div
                  key={x.b}
                  className={cn(
                    'rounded-xl p-3',
                    { bad: 'bg-bad-bg', warn: 'bg-warn-bg', gold: 'bg-gold-50', info: '', ok: '' }[BUCKET_TONE[x.b]],
                  )}
                >
                  <div className="text-2xs text-ink-2">{BUCKET_LABEL[x.b]}</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {x.n} <span className="text-xs font-normal text-ink-3">دفعات</span>
                  </div>
                  <div className="text-2xs text-ink-3 tabular-nums">
                    {num(x.qty)} كرتونة · {money0(x.value)} ر.س
                  </div>
                </div>
              ))}
            </div>
            <div className="divide-y divide-line">
              {exp.slice(0, 6).map(r => (
                <button
                  key={r.b.id}
                  onClick={() => nav('/inventory/expiry')}
                  className="flex w-full items-center gap-3 py-2 text-right hover:bg-canvas/60"
                >
                  <ProductIcon icon={r.p.icon} color={r.p.color} color2={r.p.color2} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{r.p.name}</div>
                    <div className="truncate text-2xs text-ink-3">
                      <span className="num">{r.b.lot}</span> · <span className="num">{r.b.location}</span>
                    </div>
                  </div>
                  <div className="hidden w-32 md:block">
                    <Progress value={r.consumed} tone={BUCKET_TONE[r.bucket] as 'bad'} />
                    <div className="mt-1 text-[9.5px] text-ink-4">مضى {Math.round(r.consumed * 100)}% من العمر</div>
                  </div>
                  <div className="w-16 shrink-0 text-left text-xs tabular-nums max-sm:hidden">{num(r.b.qty)} كرتونة</div>
                  <div className="w-28 shrink-0 text-left">
                    <div className="text-xs font-semibold">{fmtDate(r.b.expiryDate)}</div>
                    <Badge tone={BUCKET_TONE[r.bucket]}>
                      {r.days <= 0 ? `منتهية منذ ${arDays(-r.days)}` : `باقي ${arDays(r.days)}`}
                    </Badge>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader
                icon={<TrendingUp className="h-4 w-4" />}
                title="المبيعات آخر 14 يوماً"
                sub={`${money0(days.reduce((a, d) => a + d.total, 0))} ر.س شاملة الضريبة`}
              />
              <BarChart
                height={190}
                data={days.map(d => ({ label: String(parse(d.date).getDate()), value: d.total, sub: d.date }))}
                highlight={13}
                tip={d => (
                  <>
                    <b>
                      {dayName(d.sub!)} {fmtDateShort(d.sub)}
                    </b>
                    <div>{money(d.value)} ر.س</div>
                  </>
                )}
              />
            </Card>
            <Card>
              <CardHeader
                icon={<Truck className="h-4 w-4" />}
                title="الشبكة المباشرة"
                sub={`${live.length} شحنات نشطة`}
                actions={
                  <Button size="sm" onClick={() => nav('/shipments')}>
                    التتبع
                  </Button>
                }
              />
              <RegionMap
                height={190}
                trucks={live.map(x => ({
                  id: x.id,
                  progress: x.progress,
                  tone: shipTone(x),
                  label: x.id.slice(-3),
                  sub: SHIP_STATUS[x.status].label,
                }))}
                onSelect={setShipId}
                showLabels={false}
              />
            </Card>
          </div>

          <Card>
            <CardHeader
              title="آخر الفواتير"
              actions={
                <Button size="sm" onClick={() => nav('/sales/invoices')}>
                  كل الفواتير
                </Button>
              }
            />
            <table className="w-full text-sm">
              <tbody>
                {db.invoices
                  .slice(-6)
                  .reverse()
                  .map(i => (
                    <tr
                      key={i.id}
                      onClick={() => nav(`/sales/invoices/${i.id}`)}
                      className="cursor-pointer border-t border-line first:border-0 hover:bg-canvas/60"
                    >
                      <td className="num py-2 text-xs font-medium">{i.id}</td>
                      <td className="py-2">{cm.get(i.customerId)?.name}</td>
                      <td className="hidden py-2 text-xs text-ink-3 md:table-cell">
                        {fmtDateShort(i.date)} <span className="num">{i.time}</span>
                      </td>
                      <td className="py-2">
                        <Badge tone="ok">{i.kind === 'standard' ? 'معتمدة من زاتكا' : 'مُبلّغة لزاتكا'}</Badge>
                      </td>
                      <td className="py-2 text-left font-semibold tabular-nums">{money(i.total)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </Card>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl bg-ai-bg p-4">
            <div className="flex items-center justify-between">
              <AIBadge>موجز العمليات</AIBadge>
              <span className="text-2xs text-ink-3">من بيانات النظام الآن</span>
            </div>
            <div className="mt-2.5 text-[17px] font-semibold leading-7">
              {sug.length} قرارات بانتظارك، و{docs.filter(x => x.days <= 15).length} وثائق تحتاج تجديداً هذا الأسبوع.
            </div>
            <div className="mt-3 space-y-2">
              {sug.slice(0, 4).map((x, i) => (
                <SuggestionCard key={x.id} s={x} index={i + 1} compact={i > 1} />
              ))}
            </div>
            {sug.length > 4 && (
              <button onClick={() => nav('/assistant')} className="mt-3 w-full text-center text-xs font-medium text-ai">
                عرض باقي الاقتراحات ({sug.length - 4})
              </button>
            )}
          </div>
          <Card>
            <CardHeader
              icon={<Wallet className="h-4 w-4" />}
              title="النقد والبنوك"
              sub={`${money(cash.total)} ر.س`}
              actions={<Sparkline values={days.map(d => d.total)} />}
            />
            {cash.rows.map(r => (
              <button
                key={r.code}
                onClick={() => nav(`/finance/ledger/${r.code}`)}
                className="flex w-full items-center justify-between border-t border-line py-2 text-sm hover:bg-canvas/60"
              >
                <span className="text-ink-2">{r.name}</span>
                <span className="font-medium tabular-nums">{money(r.balance)}</span>
              </button>
            ))}
          </Card>
          <Card>
            <CardHeader
              title="أعمار ذمم العملاء"
              sub={`${money0(aging.total)} ر.س`}
              actions={
                <Button size="sm" onClick={() => nav('/customers')}>
                  التحصيل
                </Button>
              }
            />
            <div className="flex items-center gap-5">
              <Donut
                size={124}
                segments={agSeg}
                center={
                  <>
                    <div className="text-2xs text-ink-3">متأخر</div>
                    <div className="text-base font-semibold">{pct(1 - aging.current / Math.max(1, aging.total), 0)}</div>
                  </>
                }
              />
              <Legend
                className="flex-1 !flex-col !items-start !gap-y-2"
                items={agSeg.map(x => ({ label: x.label, color: x.color, value: money0(x.value) }))}
              />
            </div>
          </Card>
          <Card>
            <CardHeader
              title="أصناف قاربت النفاد"
              sub="حسب معدل البيع آخر 30 يوماً"
              actions={
                <Button size="sm" onClick={() => nav('/purchasing/orders?new=1')}>
                  طلب شراء
                </Button>
              }
            />
            <div className="space-y-2.5">
              {low.map(x => (
                <div key={x.p.id} className="flex items-center gap-2.5">
                  <ProductIcon icon={x.p.icon} color={x.p.color} color2={x.p.color2} size={30} />
                  <div className="min-w-0 flex-1 truncate text-sm">{x.p.name}</div>
                  <span className="text-xs text-ink-3 tabular-nums">{num(x.q)} كرتونة</span>
                  <Badge tone={x.cover < 5 ? 'bad' : 'warn'}>{arDays(Math.floor(x.cover))}</Badge>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader
              title="وثائق قاربت الانتهاء"
              actions={
                <Button size="sm" onClick={() => nav('/compliance')}>
                  الكل
                </Button>
              }
            />
            <div className="space-y-2">
              {docs.slice(0, 5).map(x => (
                <div key={x.d.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{x.d.title}</span>
                  <Badge tone={x.tone}>{x.days < 0 ? `منتهية منذ ${arDays(-x.days)}` : `${arDays(x.days)}`}</Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
