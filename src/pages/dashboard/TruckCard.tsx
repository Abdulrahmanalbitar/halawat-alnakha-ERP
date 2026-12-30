import { lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Gauge, Package, PackagePlus, ShoppingCart, Thermometer } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useDB } from '../../data/store';
import { Avatar, Badge, Button, Card, cn } from '../../components/ui';
import { StageBar, SHIP_STATUS, palletVis } from '../shipments/shared';
import { arrival, isHeld } from '../../lib/selectors';
import { fmtDateShort, parse } from '../../lib/dates';
import { num } from '../../lib/format';

const Truck3D = lazy(() => import('../../components/truck/Truck3D'));
const chip = 'flex w-fit items-center gap-1.5 rounded-xl border border-line bg-white/95 px-3 py-1.5 text-xs shadow-card';
const box = 'overflow-hidden bg-gradient-to-b from-white to-canvas/70';

/** The truck on the road, with its load and the nearest expiry date on board. */
export function TruckCard({ shipId, onShip, className }: { shipId: string; onShip: (id: string) => void; className?: string }) {
  const db = useDB(),
    live = db.shipments.filter(s => s.status !== 'delivered'),
    s = live.find(x => x.id === shipId) ?? live[0];
  return s ? <OnRoad s={s} live={live} onShip={onShip} className={className} /> : <Parked className={className} />;
}

function OnRoad({
  s,
  live,
  onShip,
  className,
}: {
  s: Shipment;
  live: Shipment[];
  onShip: (id: string) => void;
  className?: string;
}) {
  const db = useDB(),
    nav = useNavigate(),
    first = s.pallets.map(p => p.expiryDate).sort()[0];
  return (
    <Card className={cn(box, className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex gap-1.5">
            {live.map(x => (
              <button
                key={x.id}
                onClick={() => onShip(x.id)}
                className={cn(
                  'num rounded-full px-2.5 py-1 text-2xs font-medium transition-colors',
                  x === s ? 'bg-ink text-white' : 'bg-canvas text-ink-3 hover:text-ink',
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
            ['أقرب انتهاء', fmtDateShort(first), String(parse(first).getFullYear())],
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
          <div className={chip}>
            <Gauge className="h-3.5 w-3.5 text-ink-3" />
            <b>{s.speed}</b> كم/س
          </div>
        </div>
        <div className="pointer-events-none absolute end-4 top-2 flex flex-col items-end gap-2">
          <div className={chip}>
            <Thermometer className="h-3.5 w-3.5 text-info" />
            المقطورة <b className="num">{s.temps[s.temps.length - 1]}°</b> من {s.reeferSet}°
          </div>
          <div className={chip}>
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
  );
}

function Parked({ className }: { className?: string }) {
  const nav = useNavigate();
  return (
    <Card className={cn(box, className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xl font-semibold">لا توجد شحنة في الطريق</div>
          <div className="mt-1 text-sm text-ink-3">تظهر هنا الشاحنة بحمولتها وتواريخ صلاحيتها وموعد وصولها.</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon={<PackagePlus className="h-4 w-4" />} onClick={() => nav('/inventory/receive')}>
            استلام بضاعة
          </Button>
          <Button variant="primary" icon={<ShoppingCart className="h-4 w-4" />} onClick={() => nav('/purchasing/orders?new=1')}>
            أمر شراء
          </Button>
        </div>
      </div>
      <div className="relative -mx-4">
        <Suspense fallback={<div className="h-[300px]" />}>
          <Truck3D height={300} moving={false} interactive pallets={[]} />
        </Suspense>
      </div>
    </Card>
  );
}
