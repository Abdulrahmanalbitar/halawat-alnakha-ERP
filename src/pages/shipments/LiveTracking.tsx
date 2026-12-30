import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Thermometer, Droplets, Fuel, Gauge, X, Phone, ExternalLink, ListFilter } from 'lucide-react';
import { useDB, useStore } from '../../data/store';
import { Avatar, Badge, Button, Card, Empty, IconButton, PageHeader, Progress, Segmented, cn } from '../../components/ui';
import { RegionMap, MapLegend } from '../../components/map/RegionMap';
import { SHIP_STATUS, shipTone } from './shared';
import { ModuleSuggestions } from '../../components/ai';
import { TOTAL_KM } from '../../data/geo/places';
import { num } from '../../lib/format';
import { arCount } from '../../lib/ar';
import { arrival, isHeld } from '../../lib/selectors';

const Truck3D = lazy(() => import('../../components/truck/Truck3D'));

export default function LiveTracking() {
  const db = useDB();
  const toast = useStore(x => x.toast);
  const nav = useNavigate();
  const live = db.shipments.filter(s => s.status !== 'delivered');
  const [filter, setFilter] = useState<'all' | 'late' | 'ok'>('all');
  const [sel, setSel] = useState<string>((live.find(isHeld) ?? live[0])?.id ?? '');
  const list = live.filter(s => filter === 'all' || (filter === 'late' ? shipTone(s) !== 'ok' : shipTone(s) === 'ok'));
  const s = live.find(x => x.id === sel);
  return (
    <div>
      <PageHeader
        crumbs={['العمليات', 'الشحنات']}
        title="التتبع المباشر"
        sub={
          live.length
            ? `${arCount(live.length, ['شحنة نشطة', 'شحنتان نشطتان', 'شحنات نشطة', 'شحنة نشطة'])} بين سوريا والرياض، المسافة الكاملة ${num(TOTAL_KM)} كم`
            : `الطريق من حلب إلى الرياض ${num(TOTAL_KM)} كم عبر الأردن`
        }
        actions={
          <Button onClick={() => nav('/shipments/list')} icon={<ListFilter className="h-4 w-4" />}>
            كل الشحنات
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[290px_minmax(0,1fr)_300px]">
        <div className="space-y-2.5">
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
          {!live.length && (
            <Card>
              <Empty title="لا توجد شحنات في الطريق" sub="عند إضافة شحنة تظهر هنا مع مرحلتها على الطريق وموعد وصولها" />
            </Card>
          )}
          {list.map(x => {
            const tone = shipTone(x),
              st = SHIP_STATUS[x.status];
            return (
              <button
                key={x.id}
                onClick={() => setSel(x.id)}
                className={cn(
                  'block w-full rounded-2xl border bg-white p-3.5 text-right transition-all',
                  sel === x.id ? 'border-plum-300 shadow-pop' : 'border-line hover:border-plum-200',
                )}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <Avatar text={x.truckSa.driver.slice(0, 2)} color={tone === 'bad' ? '#C83A3A' : '#3F1337'} size={30} />
                    <div>
                      <div className="text-sm font-semibold">{x.truckSa.driver}</div>
                      <div className="num text-2xs text-ink-3">{x.id}</div>
                    </div>
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-semibold tabular-nums">{x.speed} كم/س</div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <Progress value={x.progress} tone={tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : 'plum'} />
                  <span className="text-2xs tabular-nums text-ink-3">{Math.round(x.progress * 100)}%</span>
                </div>
                <div className="mt-2 flex justify-between text-2xs text-ink-3">
                  <span>{x.origin} ← الرياض</span>
                  <span>الوصول {arrival(x).join(' ')}</span>
                </div>
              </button>
            );
          })}
        </div>
        <div className="relative">
          <RegionMap
            height={690}
            selected={sel}
            onSelect={setSel}
            trucks={live.map(x => ({
              id: x.id,
              progress: x.progress,
              tone: shipTone(x),
              label: x.id,
              sub: `${SHIP_STATUS[x.status].label} · ${x.stages[x.cur].place.split(' - ')[0]}`,
            }))}
          >
            <MapLegend />
          </RegionMap>
        </div>
        <div className="space-y-3">
          {s ? (
            <Card>
              <div className="flex items-start justify-between">
                <div>
                  <Badge tone={SHIP_STATUS[s.status].tone} dot>
                    {SHIP_STATUS[s.status].label}
                  </Badge>
                  <div className="mt-1.5 text-lg font-semibold">{s.id}</div>
                  <div className="text-xs text-ink-3">
                    {s.origin} ← الرياض · {s.truckSa.trailer}
                  </div>
                </div>
                <IconButton label="إغلاق" onClick={() => setSel('')}>
                  <X className="h-4 w-4" />
                </IconButton>
              </div>
              <div className="my-2 overflow-hidden rounded-xl bg-gradient-to-b from-canvas to-white">
                <Suspense fallback={<div className="h-[150px]" />}>
                  <Truck3D height={150} moving={s.speed > 0} />
                </Suspense>
              </div>
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <Avatar text={s.truckSa.driver.slice(0, 2)} />
                  <div>
                    <div className="font-medium">{s.truckSa.driver}</div>
                    <div className="text-2xs text-ink-3">{s.truckSa.plate}</div>
                  </div>
                </div>
                <IconButton label="رقم السائق" onClick={() => toast(`${s.truckSa.driver}: ${s.truckSa.phone}`)}>
                  <Phone className="h-4 w-4" />
                </IconButton>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {[
                  [Gauge, 'السرعة', `${s.speed} كم/س`],
                  [Thermometer, 'المقطورة', `${s.temps[s.temps.length - 1]}°م`],
                  [Fuel, 'الوقود', `${Math.round(s.fuelPct * 100)}%`],
                  [Droplets, 'الرطوبة', `${s.humidity}%`],
                ].map(([I, l, val]) => {
                  const Icon = I as typeof Gauge;
                  return (
                    <div key={l as string} className="rounded-xl bg-canvas p-2.5">
                      <div className="flex items-center gap-1 text-2xs text-ink-3">
                        <Icon className="h-3 w-3" />
                        {l as string}
                      </div>
                      <div className="mt-1 text-base font-semibold tabular-nums">{val as string}</div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-2xs text-ink-3">
                  <span>
                    {num(s.progress * TOTAL_KM)} من {num(TOTAL_KM)} كم
                  </span>
                  <span>الوصول {isHeld(s) ? arrival(s)[0] : s.etaTime}</span>
                </div>
                <Progress value={s.progress} />
              </div>
              <Button
                className="mt-3 w-full"
                variant="primary"
                onClick={() => nav(`/shipments/${s.id}`)}
                icon={<ExternalLink className="h-4 w-4" />}
              >
                ملف الشحنة الكامل
              </Button>
            </Card>
          ) : (
            <Card>
              <div className="py-8 text-center text-sm text-ink-3">اختر شحنة من الخريطة أو القائمة</div>
            </Card>
          )}
          <ModuleSuggestions module="shipments" />
        </div>
      </div>
    </div>
  );
}
