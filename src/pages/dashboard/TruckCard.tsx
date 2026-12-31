import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Gauge, MapPin, Package, PackagePlus, Plus, Radio, ShoppingCart, Thermometer, Truck } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useDB } from '../../data/store';
import type { PalletVis } from '../../components/truck/Truck3D';
import { Avatar, Badge, Button, Card, cn, initials, PageLink } from '../../components/ui';
import { ProductIcon } from '../../components/brand';
import { StageBar, SHIP_STATUS, expTone, palletVis } from '../shipments/shared';
import { MoveDialog } from '../shipments/MoveDialog';
import { TruckView } from '../shipments/TruckView';
import { arrival, isHeld, productMap } from '../../lib/selectors';
import { freeOrders } from '../../lib/shipForm';
import {
  arPallets,
  destination,
  driverName,
  firstExpiry,
  fmtAt,
  isLoading,
  lastNews,
  lotsOf,
  truckOf,
  undated,
} from '../../lib/shipments';
import { arCartons, arCount, arItems } from '../../lib/ar';
import { daysFromToday, fmtDate, fmtDateShort } from '../../lib/dates';
import { num } from '../../lib/format';

const Truck3D = lazy(() => import('../../components/truck/Truck3D'));
const chip = 'flex w-fit items-center gap-1.5 rounded-xl border border-line bg-white/95 px-3 py-1.5 text-xs shadow-card';
const box = 'overflow-hidden bg-gradient-to-b from-white to-canvas/70';

/** The truck on the road, with its load and the nearest expiry date on board. */
export function TruckCard({ shipId, onShip, className }: { shipId: string; onShip: (id: string) => void; className?: string }) {
  const db = useDB(),
    live = db.shipments.filter(s => s.status !== 'delivered'),
    // Unless one was picked: the next to arrive, and the ones at the factory after those on the road
    s =
      live.find(x => x.id === shipId) ??
      [...live].sort((a, b) => Number(isLoading(a)) - Number(isLoading(b)) || a.eta.localeCompare(b.eta))[0];
  return s ? <OnRoad key={s.id} s={s} live={live} onShip={onShip} className={className} /> : <Parked className={className} />;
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
    [open, setOpen] = useState(false),
    [move, setMove] = useState(false),
    [pallet, setPallet] = useState<PalletVis>(),
    pallets = useMemo(() => palletVis(db, s.pallets), [db, s.pallets]),
    first = firstExpiry(s),
    news = lastNews(s),
    driver = truckOf(s),
    loading = isLoading(s);
  return (
    <Card className={cn(box, className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap gap-1.5">
            {live.map(x => (
              <button
                key={x.id}
                onClick={() => onShip(x.id)}
                className={cn(
                  'num rounded-full px-2.5 py-1 text-2xs font-medium transition-colors',
                  x === s ? 'bg-ink text-white' : 'bg-canvas text-ink-3 hover:text-ink',
                )}
              >
                {live.length > 1 ? x.id.slice(-3) : x.id}
              </button>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xl font-semibold">
            {s.origin} ← {destination(s)}{' '}
            <Badge tone={SHIP_STATUS[s.status].tone} dot>
              {SHIP_STATUS[s.status].label}
            </Badge>
          </div>
        </div>
        <div className="flex gap-7 text-left">
          {[
            ['موعد الوصول', ...(isHeld(s) ? arrival(s) : [s.etaTime, fmtDateShort(s.eta)])],
            ['الحمولة', arPallets(s.pallets.length), arCartons(s.cartons)],
            first ? ['أقرب انتهاء', fmtDateShort(first), first.slice(0, 4)] : ['أقرب انتهاء', '—', 'لم يُكتب بعد'],
          ].map(([a, b, c]) => (
            <div key={a}>
              <div className="text-2xs text-ink-3">{a}</div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums">{b}</div>
              <div className="text-2xs tabular-nums text-ink-3">{c}</div>
            </div>
          ))}
        </div>
      </div>
      <TruckView
        compact
        height={300}
        s={s}
        pallets={pallets}
        mode="expiry"
        open={open}
        onOpen={setOpen}
        pallet={pallet}
        onPallet={setPallet}
      >
        <div className="pointer-events-none absolute bottom-3 start-4 flex max-w-[calc(100%-2rem)] flex-wrap items-end gap-2">
          <div className="flex items-center gap-2 rounded-xl border border-line bg-white/95 px-3 py-2 shadow-card">
            <Avatar
              text={driver.driver ? initials(driver.driver) : '؟'}
              color={driver.driver ? undefined : '#9A93A1'}
              size={26}
            />
            <div>
              <div className="text-xs font-semibold">{driverName(driver)}</div>
              {driver.plate && <div className="text-2xs text-ink-3">{driver.plate}</div>}
            </div>
          </div>
          {s.feed ? (
            <div className={chip}>
              <Gauge className="h-3.5 w-3.5 text-ink-3" />
              <b>{s.feed.speed}</b> كم/س
            </div>
          ) : (
            news &&
            !loading && (
              <div className={cn(chip, 'min-w-0 max-w-72')}>
                <Radio className="h-3.5 w-3.5 shrink-0 text-ok" />
                <span className="truncate">{news.text}</span>
                <span className="shrink-0 text-2xs text-ink-3">{fmtAt(news.time)}</span>
              </div>
            )
          )}
        </div>
        <div className="pointer-events-none absolute end-4 top-11 flex flex-col items-end gap-2">
          {s.reeferSet !== undefined && (
            <div className={chip}>
              <Thermometer className="h-3.5 w-3.5 text-info" />
              {s.feed ? (
                <>
                  المقطورة <b className="num">{s.feed.temps.at(-1)}°</b> من {s.reeferSet}°
                </>
              ) : (
                <>
                  التبريد المطلوب <b className="num">{s.reeferSet}°</b>
                </>
              )}
            </div>
          )}
          {s.weightKg > 0 && (
            <div className={chip}>
              <Package className="h-3.5 w-3.5 text-ink-3" />
              <b>{num(s.weightKg)}</b> كغ
            </div>
          )}
        </div>
      </TruckView>
      <StageBar s={s} />
      <OnBoard s={s} />
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {!s.feed && !loading && (
          <Button op="shipmentMove" size="sm" onClick={() => setMove(true)} icon={<MapPin className="h-3.5 w-3.5" />}>
            تحديث المكان
          </Button>
        )}
        <Button
          op="shipments.view"
          size="sm"
          onClick={() => nav(`/shipments/${s.id}`)}
          icon={<ArrowLeft className="h-3.5 w-3.5" />}
        >
          ملف الشحنة ومخطط الحمولة
        </Button>
      </div>
      {move && <MoveDialog s={s} onClose={() => setMove(false)} />}
    </Card>
  );
}

/** The items on board with the date each one runs out, the nearest first. */
function OnBoard({ s }: { s: Shipment }) {
  const pm = productMap(useDB()),
    none = undated(s),
    byItem = new Map<string, { cartons: number; expiry: string }>();
  for (const l of lotsOf(s)) {
    const x = byItem.get(l.productId);
    byItem.set(l.productId, {
      cartons: (x?.cartons ?? 0) + l.cartons,
      expiry: x && x.expiry && (!l.expiryDate || x.expiry < l.expiryDate) ? x.expiry : l.expiryDate,
    });
  }
  const items = [...byItem].sort((a, b) => (a[1].expiry || '9').localeCompare(b[1].expiry || '9')),
    more = items.length - 4;
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold">على الشاحنة</span>
        <span className="text-ink-3">
          {none ? <span className="text-warn">{arItems(none)} بدون تاريخ صلاحية</span> : 'تاريخ انتهاء كل صنف'}
          {more > 0 && (
            <PageLink to={`/shipments/${s.id}`} className="ms-2">
              كل الأصناف ({items.length})
            </PageLink>
          )}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-4">
        {items.slice(0, 4).map(([id, x]) => {
          const p = pm.get(id)!;
          return (
            <div key={id} className="flex items-center gap-2.5 rounded-xl border border-line bg-white px-2.5 py-2">
              <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={30} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold">{p.name}</div>
                <div className="truncate text-2xs text-ink-3">{arCartons(x.cartons)}</div>
              </div>
              {x.expiry ? (
                <Badge tone={expTone(daysFromToday(x.expiry))}>{fmtDate(x.expiry)}</Badge>
              ) : (
                <Badge tone="warn">بدون تاريخ</Badge>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Parked({ className }: { className?: string }) {
  const db = useDB(),
    nav = useNavigate(),
    ready = freeOrders(db);
  return (
    <Card className={cn(box, className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xl font-semibold">لا توجد شحنة في الطريق</div>
          <div className="mt-1 text-sm text-ink-3">
            {ready.length
              ? `${
                  ready.length === 1
                    ? `أمر الشراء ${ready[0].id} معتمد وينتظر`
                    : arCount(ready.length, ['', 'أمرا شراء معتمدان ينتظران', 'أوامر شراء معتمدة تنتظر', 'أمر شراء معتمداً تنتظر'])
                } شاحنة. افتح شحنة، فتظهر هنا بحمولتها وتواريخ صلاحيتها.`
              : 'تظهر هنا الشاحنة بحمولتها وتواريخ صلاحيتها وموعد وصولها.'}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button op="stockOpening" icon={<PackagePlus className="h-4 w-4" />} onClick={() => nav('/inventory/receive')}>
            استلام بضاعة
          </Button>
          {ready.length ? (
            <Button
              op="shipmentSave"
              variant="primary"
              icon={<Truck className="h-4 w-4" />}
              onClick={() => nav(`/shipments/new?po=${ready[0].id}`)}
            >
              تجهيز الشحنة
            </Button>
          ) : (
            <>
              <Button op="poAdd" icon={<ShoppingCart className="h-4 w-4" />} onClick={() => nav('/purchasing/orders?new=1')}>
                أمر شراء
              </Button>
              <Button
                op="shipmentSave"
                variant="primary"
                icon={<Plus className="h-4 w-4" />}
                onClick={() => nav('/shipments/new')}
              >
                شحنة جديدة
              </Button>
            </>
          )}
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
