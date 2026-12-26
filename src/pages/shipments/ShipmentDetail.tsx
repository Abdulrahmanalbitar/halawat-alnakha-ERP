import { arDays } from '../../lib/ar';
import { lazy, Suspense, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  Phone,
  Share2,
  Thermometer,
  FileCheck2,
  FileClock,
  FileX2,
  PackageCheck,
  DoorOpen,
  ScanEye,
  Truck,
  Rotate3d,
} from 'lucide-react';
import { useAct, useDB, useStore } from '../../data/store';
import { Avatar, Badge, Button, Card, CardHeader, Empty, IconButton, KV, Segmented, cn, type Tone } from '../../components/ui';
import { AreaChart } from '../../components/charts';
import { RegionMap } from '../../components/map/RegionMap';
import { ModuleSuggestions } from '../../components/ai';
import { SHIP_STATUS, StageBar, palletVis, shipTone } from './shared';
import { landedCost } from '../../data/engine';
import { productMap, arrival } from '../../lib/selectors';
import { ProductIcon } from '../../components/brand';
import { daysFromToday, fmtDate, fmtDateShort, fmtHijri } from '../../lib/dates';
import { money, money0, num, pct } from '../../lib/format';
import type { ColorMode, PalletVis } from '../../components/truck/Truck3D';

const Truck3D = lazy(() => import('../../components/truck/Truck3D'));
const expTone = (d: number): Tone => (d <= 30 ? 'bad' : d <= 60 ? 'warn' : d <= 90 ? 'gold' : 'ok');

export default function ShipmentDetail() {
  const { id } = useParams();
  const db = useDB();
  const nav = useNavigate();
  const act = useAct();
  const toast = useStore(s => s.toast);
  const [view, setView] = useState<'hero' | 'side' | 'rear' | 'top'>('hero');
  const [xray, setXray] = useState(false);
  const [doors, setDoors] = useState(false);
  const [mode, setMode] = useState<ColorMode>('expiry');
  const [pallet, setPallet] = useState<PalletVis | null>(null);
  const s = db.shipments.find(x => x.id === id);
  if (!s) return <Empty title="الشحنة غير موجودة" />;
  const pm = productMap(db);
  const pv = palletVis(db, s);
  const lc = landedCost(db, s);
  const st = SHIP_STATUS[s.status];
  const lots = Object.values(
    s.pallets.reduce<
      Record<string, { productId: string; lot: string; cartons: number; pallets: number; pd: string; ed: string }>
    >((m, p) => {
      const k = p.lot;
      m[k] ||= { productId: p.productId, lot: p.lot, cartons: 0, pallets: 0, pd: p.productionDate, ed: p.expiryDate };
      m[k].cartons += p.cartons;
      m[k].pallets++;
      return m;
    }, {}),
  ).sort((a, b) => a.ed.localeCompare(b.ed));
  const showLoad = () => {
    const on = !xray;
    setXray(on);
    setDoors(on);
    setView(on ? 'rear' : 'hero');
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconButton label="رجوع" onClick={() => nav(-1)}>
            <ArrowRight className="h-4 w-4" />
          </IconButton>
          <div>
            <div className="text-2xs text-ink-3">الشحنات / {db.suppliers.find(x => x.id === s.supplierId)?.name}</div>
            <h1 className="text-[22px] font-semibold tracking-tight">
              الشحنة <span className="num">{s.id}</span>
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            icon={<Share2 className="h-4 w-4" />}
            onClick={() => {
              (navigator.clipboard?.writeText(location.href) ?? Promise.reject()).then(
                () => toast('تم نسخ رابط التتبع', 'ok'),
                () => toast('المتصفح منع النسخ، انسخ الرابط من شريط العنوان', 'bad'),
              );
            }}
          >
            مشاركة التتبع
          </Button>
          <Button icon={<Phone className="h-4 w-4" />} onClick={() => toast(`${s.truckSa.driver}: ${s.truckSa.phone}`)}>
            رقم السائق
          </Button>
          {s.status !== 'delivered' && s.cur >= 7 && (
            <Button
              variant="primary"
              icon={<PackageCheck className="h-4 w-4" />}
              onClick={() => act('receiveShipment', { id: s.id })}
            >
              استلام في المستودع
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="space-y-4">
          <Card className="overflow-hidden bg-gradient-to-b from-white to-canvas/60">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <Badge tone={st.tone} dot>
                  {st.label}
                </Badge>
                <div className="mt-2 text-xl font-semibold">{s.origin} ← الرياض</div>
                <div className="mt-1 flex items-center gap-2 text-xs text-ink-3">
                  <Avatar text={s.truckSa.driver.slice(0, 2)} size={22} />
                  {s.truckSa.driver} · {s.truckSa.plate} · {s.truckSa.trailer}
                </div>
              </div>
              <div className="flex gap-7 text-left">
                {[
                  ['موعد الوصول', ...arrival(s)],
                  ['الحمولة', `${s.pallets.length} طبلية`, `${num(s.cartons)} كرتونة`],
                  ['الوزن', `${num(s.weightKg)} كغ`, `${Math.round((s.weightKg / 24000) * 100)}% من السعة`],
                  ['الحرارة', `${s.temps[s.temps.length - 1]}°م`, `المضبوط ${s.reeferSet}°م`],
                ].map(([a, b, c]) => (
                  <div key={a}>
                    <div className="text-2xs text-ink-3">{a}</div>
                    <div className="mt-0.5 text-lg font-semibold tabular-nums">{b}</div>
                    <div className="text-2xs text-ink-3">{c}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="relative -mx-4 mt-1">
              <Suspense fallback={<div className="h-[380px] animate-pulse" />}>
                <Truck3D
                  height={380}
                  view={view}
                  xray={xray}
                  doorsOpen={doors}
                  moving={s.speed > 0 && !xray}
                  pallets={pv}
                  mode={mode}
                  interactive
                  selected={pallet?.id}
                  onSelect={setPallet}
                />
              </Suspense>
              <div className="absolute end-4 top-2 flex flex-col gap-1.5">
                <Button size="sm" variant={xray ? 'ai' : 'outline'} icon={<ScanEye className="h-3.5 w-3.5" />} onClick={showLoad}>
                  {xray ? 'إغلاق المقطورة' : 'عرض الحمولة'}
                </Button>
                <Button
                  size="sm"
                  variant={doors ? 'dark' : 'outline'}
                  icon={<DoorOpen className="h-3.5 w-3.5" />}
                  onClick={() => setDoors(d => !d)}
                >
                  الأبواب
                </Button>
              </div>
              <div className="absolute bottom-2 start-4 flex items-center gap-2">
                <Segmented
                  size="sm"
                  value={view}
                  onChange={setView}
                  items={[
                    { value: 'hero', label: 'أمامي' },
                    { value: 'side', label: 'جانبي' },
                    { value: 'rear', label: 'خلفي' },
                    { value: 'top', label: 'علوي' },
                  ]}
                />
                <span className="flex items-center gap-1 text-2xs text-ink-4">
                  <Rotate3d className="h-3.5 w-3.5" />
                  اسحب للتدوير
                </span>
              </div>
              {pallet && xray && (
                <div className="absolute bottom-2 end-4 w-60 rounded-2xl border border-line bg-white p-3 shadow-pop">
                  <div className="flex items-center gap-2">
                    <ProductIcon icon={pm.get(pallet.productId)!.icon} color={pallet.color} color2={pallet.color2} />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{pallet.name}</div>
                      <div className="num text-2xs text-ink-3">
                        {pallet.lot} · {pallet.cartons} كرتونة
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="text-ink-3">ينتهي {fmtDate(pallet.expiryDate)}</span>
                    <Badge tone={expTone(pallet.daysLeft)}>{arDays(pallet.daysLeft)}</Badge>
                  </div>
                </div>
              )}
            </div>
            <StageBar s={s} />
          </Card>

          <Card>
            <CardHeader
              title="مخطط الحمولة"
              sub="كل مربع طبلية. اضغط عليها لترى الصنف والدفعة وتاريخ الانتهاء"
              actions={
                <Segmented
                  size="sm"
                  value={mode}
                  onChange={setMode}
                  items={[
                    { value: 'expiry', label: 'حسب الصلاحية' },
                    { value: 'product', label: 'حسب الصنف' },
                  ]}
                />
              }
            />
            <div
              className="grid grid-flow-col grid-rows-2 gap-1.5 overflow-x-auto pb-1"
              style={{ gridAutoColumns: 'minmax(48px, 1fr)' }}
            >
              {pv.map(p => {
                const c =
                  mode === 'product'
                    ? p.color
                    : p.daysLeft <= 30
                      ? '#C83A3A'
                      : p.daysLeft <= 60
                        ? '#D98A1C'
                        : p.daysLeft <= 90
                          ? '#C9A227'
                          : '#14855A';
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      setPallet(p);
                      if (!xray) showLoad();
                    }}
                    title={`${p.name} · ${p.lot} · ينتهي ${p.expiryDate}`}
                    className={cn(
                      'rounded-lg border px-1 py-2 text-center transition-transform hover:-translate-y-0.5',
                      pallet?.id === p.id ? 'ring-2 ring-ai' : '',
                    )}
                    style={{ background: `${c}1c`, borderColor: `${c}66` }}
                  >
                    <div className="text-2xs font-semibold" style={{ color: mode === 'product' ? '#1E1A21' : c }}>
                      {p.id}
                    </div>
                    <div className="num text-[9px] text-ink-3">{p.productId.slice(3)}</div>
                  </button>
                );
              })}
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm">
                <thead className="text-2xs text-ink-3">
                  <tr className="border-b border-line">
                    {['الصنف', 'الدفعة', 'الإنتاج', 'الانتهاء', 'المتبقي', 'طبالي', 'كراتين', 'التكلفة الواصلة للكرتونة'].map(
                      h => (
                        <th key={h} className="px-2 py-2 text-right font-medium">
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {lots.map(l => {
                    const p = pm.get(l.productId)!;
                    const d = daysFromToday(l.ed);
                    return (
                      <tr key={l.lot} className="border-b border-line last:border-0">
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-2">
                            <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={30} />
                            <span className="font-medium">{p.name}</span>
                          </div>
                        </td>
                        <td className="num px-2 text-xs text-ink-3">{l.lot}</td>
                        <td className="px-2 text-xs">{fmtDate(l.pd)}</td>
                        <td className="px-2">
                          <div className="text-xs font-semibold">{fmtDate(l.ed)}</div>
                          <div className="text-2xs text-ink-4">{fmtHijri(l.ed)}</div>
                        </td>
                        <td className="px-2">
                          <Badge tone={expTone(d)}>{arDays(d)}</Badge>
                        </td>
                        <td className="px-2 tabular-nums">{l.pallets}</td>
                        <td className="px-2 tabular-nums">{num(l.cartons)}</td>
                        <td className="px-2 font-medium tabular-nums">
                          {money(lc.rows.find(r => r.productId === l.productId)?.unitCost ?? 0)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader
                icon={<Thermometer className="h-4 w-4" />}
                title="حرارة المقطورة آخر 24 ساعة"
                sub={`النطاق المسموح 16° إلى 19°، المضبوط ${s.reeferSet}°`}
              />
              <AreaChart
                height={170}
                format={v => `${v.toFixed(0)}°`}
                labels={s.temps.map((_, i) => `${String(i).padStart(2, '0')}:00`)}
                series={[
                  { name: 'الحرارة', values: s.temps },
                  { name: 'الحد الأعلى', values: s.temps.map(() => 19), dashed: true },
                ]}
              />
            </Card>
            <Card>
              <CardHeader
                icon={<Truck className="h-4 w-4" />}
                title="الموقع على المسار"
                actions={
                  <Button size="sm" onClick={() => nav('/shipments')}>
                    الخريطة الكاملة
                  </Button>
                }
              />
              <RegionMap
                height={180}
                trucks={[{ id: s.id, progress: s.progress, tone: shipTone(s), label: s.id, sub: st.label }]}
              />
            </Card>
          </div>
        </div>

        <div className="space-y-4">
          {s.id === 'SH-2026-031' && <ModuleSuggestions module="shipments" />}
          <Card>
            <CardHeader title="المستندات" sub={`${s.docs.filter(d => d.status === 'ok').length} من ${s.docs.length} مكتملة`} />
            <div className="space-y-1">
              {s.docs.map(d => (
                <div key={d.key} className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-sm hover:bg-canvas">
                  {d.status === 'ok' ? (
                    <FileCheck2 className="h-4 w-4 text-ok" />
                  ) : d.status === 'review' ? (
                    <FileClock className="h-4 w-4 text-warn" />
                  ) : (
                    <FileX2 className="h-4 w-4 text-ink-4" />
                  )}
                  <span className="flex-1">{d.label}</span>
                  <Badge tone={d.status === 'ok' ? 'ok' : d.status === 'review' ? 'warn' : 'neutral'}>
                    {d.status === 'ok' ? 'مكتمل' : d.status === 'review' ? 'قيد المراجعة' : 'لاحقاً'}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader
              title="التكلفة الواصلة"
              sub={`مصاريف +${pct(lc.uplift)} فوق ثمن البضاعة`}
              actions={
                <Button size="sm" onClick={() => nav(`/purchasing/landed-cost?s=${s.id}`)}>
                  التفاصيل
                </Button>
              }
            />
            <KV k={`البضاعة (${num(s.goodsUsd)} دولار)`} v={money0(lc.goodsSar)} />
            {s.costs.map(c => (
              <KV key={c.key} k={c.label} v={money0(c.amount)} />
            ))}
            <div className="mt-1 border-t border-line pt-1">
              <KV k={<b className="text-ink">الإجمالي ر.س</b>} v={<b>{money0(lc.total)}</b>} />
              <KV k="ضريبة استيراد مستردة" v={money0(lc.importVat)} />
            </div>
          </Card>
          <Card>
            <CardHeader title="سجل الشحنة" />
            <div className="space-y-3">
              {(s.events.length
                ? s.events
                : s.stages.filter(x => x.actual).map(x => ({ time: x.actual!, text: x.label, kind: 'ok' as const }))
              )
                .slice()
                .reverse()
                .map((e, i) => (
                  <div key={i} className="flex gap-2.5">
                    <span
                      className={cn(
                        'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                        { ok: 'bg-ok', info: 'bg-info', warn: 'bg-warn', bad: 'bg-bad', ai: 'bg-ai' }[e.kind],
                      )}
                    />
                    <div>
                      <div className="text-sm leading-5">{e.text}</div>
                      <div className="text-2xs text-ink-4">
                        {fmtDateShort(e.time.slice(0, 10))} <span className="num">{e.time.slice(11, 16)}</span>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
