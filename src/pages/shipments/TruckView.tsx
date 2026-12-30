import { lazy, Suspense, useState, type ReactNode } from 'react';
import { DoorOpen, Rotate3d, ScanEye } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useDB } from '../../data/store';
import type { ColorMode, PalletVis } from '../../components/truck/Truck3D';
import { Badge, Button, Segmented, cn } from '../../components/ui';
import { ProductIcon } from '../../components/brand';
import { daysText } from '../../components/common';
import { productMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { arCartons } from '../../lib/ar';
import { BandLegend, expTone } from './shared';

const Truck3D = lazy(() => import('../../components/truck/Truck3D'));

/** The truck of a shipment in 3D. Its side opens to show the pallets, and a pallet tells what is on it and when it expires. */
export function TruckView({
  s,
  pallets,
  mode,
  open,
  onOpen,
  pallet,
  onPallet,
  height = 380,
  compact,
  children,
}: {
  s: Shipment;
  pallets: PalletVis[];
  mode: ColorMode;
  /** The load is on show. */
  open: boolean;
  onOpen: (open: boolean) => void;
  pallet?: PalletVis;
  onPallet: (p: PalletVis) => void;
  height?: number;
  /** Leaves the camera buttons out. */
  compact?: boolean;
  /** Chips that float over the truck. */
  children?: ReactNode;
}) {
  const pm = productMap(useDB()),
    [view, setView] = useState<'hero' | 'side' | 'rear' | 'top' | undefined>(),
    [doors, setDoors] = useState(false),
    p = pallet && pm.get(pallet.productId),
    // Without a device nobody knows the speed: the wheels turn while the truck is between two stops
    moving = s.feed ? s.feed.speed > 0 : s.status === 'in_transit';
  return (
    <div className="relative -mx-4 mt-1">
      <Suspense fallback={<div style={{ height }} />}>
        <Truck3D
          height={height}
          view={view ?? (open ? 'rear' : 'hero')}
          xray={open}
          doorsOpen={doors || open}
          moving={moving && !open}
          degrees={s.reeferSet}
          pallets={pallets}
          mode={mode}
          interactive
          selected={pallet?.id}
          onSelect={onPallet}
        />
      </Suspense>
      <div className="absolute end-4 top-2 flex flex-col items-end gap-1.5">
        <Button
          size="sm"
          variant={open ? 'ai' : 'outline'}
          icon={<ScanEye className="h-3.5 w-3.5" />}
          onClick={() => {
            onOpen(!open);
            setView(undefined);
            setDoors(false);
          }}
        >
          {open ? 'إغلاق المقطورة' : 'عرض الحمولة'}
        </Button>
        {!open && !compact && (
          <Button
            size="sm"
            variant={doors ? 'dark' : 'outline'}
            icon={<DoorOpen className="h-3.5 w-3.5" />}
            onClick={() => setDoors(!doors)}
          >
            الأبواب
          </Button>
        )}
      </div>
      {!open && children}
      <div className={cn('absolute bottom-2 start-4 flex items-center gap-2', compact && 'hidden')}>
        <Segmented
          size="sm"
          value={view ?? (open ? 'rear' : 'hero')}
          onChange={setView}
          items={[
            { value: 'hero', label: 'أمامي' },
            { value: 'side', label: 'جانبي' },
            { value: 'rear', label: 'خلفي' },
            { value: 'top', label: 'علوي' },
          ]}
        />
        <span className="flex items-center gap-1 text-2xs text-ink-4 max-sm:hidden">
          <Rotate3d className="h-3.5 w-3.5" />
          اسحب للتدوير
        </span>
      </div>
      {open && compact && !pallet && (
        <div className="pointer-events-none absolute bottom-2 end-4 rounded-xl border border-line bg-white/95 px-3 py-2 shadow-card">
          <div className="mb-1 text-2xs font-semibold">الباقي على انتهاء الصلاحية</div>
          <BandLegend pallets={pallets} />
          <div className="mt-1 text-2xs text-ink-4">اضغط طبلية لترى صنفها وتاريخها</div>
        </div>
      )}
      {open && pallet && p && (
        <div
          className={cn(
            'absolute bottom-2 end-4 w-60 rounded-2xl border border-line bg-white p-3 shadow-pop',
            !compact && 'max-sm:bottom-11',
          )}
        >
          <div className="flex items-center gap-2">
            <ProductIcon icon={p.icon} color={p.color} color2={p.color2} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{p.name}</div>
              <div className="truncate text-2xs text-ink-3">
                {[pallet.lot, arCartons(pallet.cartons)].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            {pallet.daysLeft === undefined ? (
              <span className="text-warn">تاريخ الصلاحية غير مكتوب</span>
            ) : (
              <>
                <span className="text-ink-3">ينتهي {fmtDate(pallet.expiryDate)}</span>
                <Badge tone={expTone(pallet.daysLeft)}>{daysText(pallet.daysLeft)}</Badge>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
