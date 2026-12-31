import { lazy, Suspense, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Droplets, ExternalLink, Fuel, Gauge, ListFilter, MapPin, Plus, Thermometer, X } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  IconButton,
  KV,
  PageHeader,
  Progress,
  Segmented,
  cn,
  initials,
} from '../../components/ui';
import { RegionMap, MapLegend } from '../../components/map/RegionMap';
import { ModuleSuggestions } from '../../components/ai';
import { TOTAL_KM, originProgress } from '../../data/geo/places';
import { arCartons, arCount } from '../../lib/ar';
import { daysFromToday, fmtDate } from '../../lib/dates';
import { num } from '../../lib/format';
import { arrival, isHeld } from '../../lib/selectors';
import { shipChecks } from '../../lib/shipAdvice';
import {
  arrivesIn,
  destination,
  driverName,
  firstExpiry,
  fmtAt,
  isLoading,
  lastNews,
  travelled,
  truckOf,
  whereIs,
} from '../../lib/shipments';
import { MoveDialog } from './MoveDialog';
import { DriverRow } from './SideCards';
import { SHIP_STATUS, expTone, mapTruck, palletVis, shipTone } from './shared';

const Truck3D = lazy(() => import('../../components/truck/Truck3D'));

export default function LiveTracking() {
  const db = useDB(),
    nav = useNavigate(),
    [sp] = useSearchParams(),
    live = db.shipments.filter(s => s.status !== 'delivered'),
    [filter, setFilter] = useState<'all' | 'late' | 'ok'>('all'),
    [sel, setSel] = useState<string>(sp.get('s') ?? (live.find(isHeld) ?? live[0])?.id ?? '');
  const list = live.filter(s => filter === 'all' || (filter === 'late') === (shipTone(s) !== 'ok')),
    s = live.find(x => x.id === sel),
    from = live[0] && Math.min(...live.map(x => originProgress(x.stages[0].place)));
  return (
    <div>
      <PageHeader
        crumbs={['العمليات', 'الشحنات']}
        title="تتبع الشحنات"
        sub={
          live.length
            ? `${arCount(live.length, ['شحنة نشطة', 'شحنتان نشطتان', 'شحنات نشطة', 'شحنة نشطة'])} بين سوريا والسعودية، والطريق ${num(TOTAL_KM * (1 - (from ?? 0)))} كم`
            : `الطريق من حلب إلى الرياض ${num(TOTAL_KM)} كم عبر الأردن`
        }
        actions={
          <>
            <Button onClick={() => nav('/shipments/list')} icon={<ListFilter className="h-4 w-4" />}>
              كل الشحنات
            </Button>
            <Button op="shipmentSave" variant="primary" onClick={() => nav('/shipments/new')} icon={<Plus className="h-4 w-4" />}>
              شحنة جديدة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[290px_minmax(0,1fr)_300px]">
        <div className="space-y-2.5">
          {live.length > 0 && (
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              items={[
                { value: 'all', label: `الكل ${live.length}` },
                { value: 'late', label: 'تحتاج متابعة' },
                { value: 'ok', label: 'في الموعد' },
              ]}
            />
          )}
          {!live.length && (
            <Card>
              <Empty
                title="لا توجد شحنات نشطة"
                sub="افتح شحنة من أمر شراء معتمد، فتظهر هنا مع مكانها على الطريق وموعد وصولها"
                action={
                  <Button
                    op="shipmentSave"
                    variant="primary"
                    onClick={() => nav('/shipments/new')}
                    icon={<Plus className="h-4 w-4" />}
                  >
                    شحنة جديدة
                  </Button>
                }
              />
            </Card>
          )}
          {live.length > 0 && !list.length && (
            <Card>
              <div className="py-4 text-center text-sm text-ink-3">
                {filter === 'late' ? 'لا توجد شحنة تحتاج متابعة' : 'كل الشحنات تحتاج متابعة'}
              </div>
            </Card>
          )}
          {list.map(x => (
            <Row key={x.id} s={x} on={sel === x.id} onPick={() => setSel(x.id)} />
          ))}
        </div>
        <div className="relative">
          <RegionMap height={690} selected={sel} onSelect={setSel} trucks={live.map(mapTruck)}>
            <MapLegend />
          </RegionMap>
        </div>
        <div className="space-y-3">
          {s ? (
            <Selected key={s.id} s={s} onClose={() => setSel('')} />
          ) : (
            live.length > 0 && (
              <Card>
                <div className="py-8 text-center text-sm text-ink-3">اختر شحنة من الخريطة أو القائمة</div>
              </Card>
            )
          )}
          <ModuleSuggestions module="shipments" />
        </div>
      </div>
    </div>
  );
}

function Row({ s, on, onPick }: { s: Shipment; on: boolean; onPick: () => void }) {
  const tone = shipTone(s),
    t = truckOf(s);
  return (
    <button
      onClick={onPick}
      className={cn(
        'block w-full rounded-2xl border bg-white p-3.5 text-right transition-all',
        on ? 'border-plum-300 shadow-pop' : 'border-line hover:border-plum-200',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar
            text={t.driver ? initials(t.driver) : '؟'}
            color={tone === 'bad' ? '#C83A3A' : t.driver ? '#3F1337' : '#9A93A1'}
            size={30}
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{driverName(t)}</div>
            <div className="num text-2xs text-ink-3">{s.id}</div>
          </div>
        </div>
        <div className="shrink-0 text-left">
          <Badge tone={SHIP_STATUS[s.status].tone}>{SHIP_STATUS[s.status].label}</Badge>
          {s.feed && <div className="mt-1 text-2xs tabular-nums text-ink-3">{s.feed.speed} كم/س</div>}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Progress value={travelled(s)} tone={tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : 'plum'} />
        <span className="text-2xs tabular-nums text-ink-3">{Math.round(travelled(s) * 100)}%</span>
      </div>
      <div className="mt-2 flex justify-between gap-2 text-2xs text-ink-3">
        <span className="truncate">{whereIs(s)}</span>
        <span className="shrink-0">{arrivesIn(s)}</span>
      </div>
    </button>
  );
}

function Selected({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const db = useDB(),
    nav = useNavigate(),
    [move, setMove] = useState(false),
    first = firstExpiry(s),
    news = lastNews(s),
    todo = shipChecks(db, s).filter(c => c.tone === 'bad' || c.tone === 'warn');
  return (
    <Card>
      <div className="flex items-start justify-between">
        <div>
          <Badge tone={SHIP_STATUS[s.status].tone} dot>
            {SHIP_STATUS[s.status].label}
          </Badge>
          <div className="mt-1.5 text-lg font-semibold">{s.id}</div>
          <div className="text-xs text-ink-3">
            {s.origin} ← {destination(s)}، {arCartons(s.cartons)}
          </div>
        </div>
        <IconButton label="إغلاق" onClick={onClose}>
          <X className="h-4 w-4" />
        </IconButton>
      </div>
      <div className="my-2 overflow-hidden rounded-xl bg-gradient-to-b from-canvas to-white">
        <Suspense fallback={<div className="h-[150px]" />}>
          <Truck3D
            height={150}
            moving={s.feed ? s.feed.speed > 0 : s.status === 'in_transit'}
            degrees={s.reeferSet}
            pallets={palletVis(db, s.pallets)}
          />
        </Suspense>
      </div>
      <DriverRow t={truckOf(s)} />
      {s.feed ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Sensor icon={Gauge} label="السرعة" value={`${s.feed.speed} كم/س`} />
          <Sensor icon={Thermometer} label="المقطورة" value={`${s.feed.temps.at(-1)}°م`} />
          <Sensor icon={Fuel} label="الوقود" value={`${Math.round(s.feed.fuelPct * 100)}%`} />
          <Sensor icon={Droplets} label="الرطوبة" value={`${s.feed.humidity}%`} />
        </div>
      ) : (
        news && (
          <div className="mt-3 rounded-xl bg-canvas p-2.5">
            <div className="text-2xs text-ink-3">{isLoading(s) ? 'في المصنع' : `آخر خبر، ${fmtAt(news.time)}`}</div>
            <div className="mt-0.5 text-sm leading-5">{isLoading(s) ? whereIs(s) : news.text}</div>
          </div>
        )
      )}
      <div className="mt-3">
        <KV k="المكان" v={whereIs(s)} />
        <KV k="الوصول" v={arrival(s).join(' ')} />
        <KV
          k="أقرب انتهاء"
          v={
            first ? (
              <Badge tone={expTone(daysFromToday(first))}>{fmtDate(first)}</Badge>
            ) : (
              <span className="text-warn">غير مكتوب</span>
            )
          }
        />
      </div>
      {todo.length > 0 && (
        <ul className="mt-2 space-y-1 rounded-xl bg-warn-bg/60 p-2.5 text-xs leading-5">
          {todo.slice(0, 3).map(c => (
            <li key={c.key}>{c.text}</li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid gap-2">
        {!isLoading(s) && (
          <Button op="shipmentMove" icon={<MapPin className="h-4 w-4" />} onClick={() => setMove(true)}>
            تحديث المكان
          </Button>
        )}
        <Button variant="primary" onClick={() => nav(`/shipments/${s.id}`)} icon={<ExternalLink className="h-4 w-4" />}>
          ملف الشحنة الكامل
        </Button>
      </div>
      {move && <MoveDialog s={s} onClose={() => setMove(false)} />}
    </Card>
  );
}
const Sensor = ({ icon: Icon, label, value }: { icon: typeof Gauge; label: string; value: string }) => (
  <div className="rounded-xl bg-canvas p-2.5">
    <div className="flex items-center gap-1 text-2xs text-ink-3">
      <Icon className="h-3 w-3" />
      {label}
    </div>
    <div className="mt-1 text-base font-semibold tabular-nums">{value}</div>
  </div>
);
