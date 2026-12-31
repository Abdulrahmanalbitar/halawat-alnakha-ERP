import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { DB, Pallet, Shipment } from '../../data/types';
import { useMay } from '../../data/store';
import type { ColorMode, PalletVis } from '../../components/truck/Truck3D';
import { EXPIRY_BANDS, expColor, expiryBand } from '../../components/truck/colors';
import type { MapTruck } from '../../components/map/RegionMap';
import { originProgress } from '../../data/geo/places';
import { AIBadge, Card, Progress, cn, type Tone } from '../../components/ui';
import { isHeld, productMap } from '../../lib/selectors';
import { expectedAt, isLate, isLoading, missingPapers, stopName, whereIs } from '../../lib/shipments';
import type { Check } from '../../lib/shipForm';
import { daysFromToday, fmtDate, fmtDateShort, rightNow } from '../../lib/dates';
import { num } from '../../lib/format';

export const SHIP_STATUS: Record<Shipment['status'], { label: string; tone: Tone }> = {
  planned: { label: 'مخططة', tone: 'neutral' },
  loading: { label: 'قيد التحميل', tone: 'gold' },
  in_transit: { label: 'في الطريق', tone: 'info' },
  at_border: { label: 'في المعبر', tone: 'warn' },
  customs: { label: 'محتجزة بالجمارك', tone: 'bad' },
  delivered: { label: 'تم الاستلام', tone: 'ok' },
};
export const expTone = (days: number): Tone => (days <= 30 ? 'bad' : days <= 60 ? 'warn' : days <= 90 ? 'gold' : 'ok');
export const shipTone = (s: Shipment): 'ok' | 'warn' | 'bad' =>
  s.status === 'delivered'
    ? 'ok'
    : isHeld(s)
      ? 'bad'
      : isLate(s) || (s.risk && s.risk !== 'low') || missingPapers(s).length
        ? 'warn'
        : 'ok';

/** A shipment as the map shows it. */
export const mapTruck = (s: Shipment): MapTruck => ({
  id: s.id,
  progress: s.progress,
  from: originProgress(s.stages[0].place),
  tone: shipTone(s),
  label: s.id,
  sub: whereIs(s),
});
export const palletVis = (db: DB, pallets: Pallet[]): PalletVis[] =>
  pallets.map((p, i) => {
    const pr = productMap(db).get(p.productId)!;
    return {
      id: `P${i + 1}`,
      productId: p.productId,
      name: pr.name,
      lot: p.lot,
      cartons: p.cartons,
      expiryDate: p.expiryDate,
      daysLeft: p.expiryDate ? daysFromToday(p.expiryDate) : undefined,
      color: pr.color,
      color2: pr.color2,
    };
  });

/** What the colours of the pallets say, with only the bands that are on board. */
export function BandLegend({ pallets, className }: { pallets: PalletVis[]; className?: string }) {
  const bands = new Set(pallets.map(p => expiryBand(p.daysLeft)));
  return (
    <div className={cn('flex flex-wrap gap-x-4 gap-y-1 text-2xs text-ink-3', className)}>
      {EXPIRY_BANDS.filter(b => bands.has(b)).map(b => (
        <span key={b.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: b.color }} />
          {b.label}
        </span>
      ))}
    </div>
  );
}

/** The floor of the trailer seen from above, two pallets in a row. */
export function LoadMap({
  pallets,
  mode,
  selected,
  onPick,
}: {
  pallets: PalletVis[];
  mode: ColorMode;
  selected?: string;
  onPick?: (p: PalletVis) => void;
}) {
  return (
    <div className="x-scroll grid auto-cols-[minmax(46px,1fr)] grid-flow-col grid-rows-2 gap-1 pb-1 lg:auto-cols-[minmax(31px,1fr)] 2xl:gap-1.5">
      {pallets.map(p => {
        const c = mode === 'product' ? p.color : expColor(p.daysLeft);
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onPick?.(p)}
            title={[p.name, p.lot, p.expiryDate ? `ينتهي ${fmtDate(p.expiryDate)}` : 'بدون تاريخ صلاحية']
              .filter(Boolean)
              .join(' · ')}
            className={cn(
              'rounded-lg border px-0.5 py-2 text-center transition-transform hover:-translate-y-0.5',
              selected === p.id && 'ring-2 ring-ai',
            )}
            style={{ background: `${c}1c`, borderColor: `${c}66` }}
          >
            <div className="text-2xs font-semibold" style={{ color: mode === 'product' ? '#1E1A21' : c }}>
              {p.id}
            </div>
            <div className="text-[9px] tabular-nums text-ink-3">{p.productId.slice(-3)}</div>
          </button>
        );
      })}
    </div>
  );
}

/** Horizontal route bar with every stop, like a transit line. RTL: origin on the right. */
export function StageBar({ s }: { s: Shipment }) {
  const n = s.stages.length,
    done = s.status === 'delivered',
    late = isHeld(s),
    pos = done ? 1 : Math.min(1, (s.cur + (s.status === 'in_transit' ? 0.5 : 0)) / (n - 1));
  return (
    <div className="pb-1 pt-7">
      <div className="relative mx-3 h-[3px] rounded-full bg-line-2">
        <div
          className={cn('absolute inset-y-0 start-0 rounded-full', late ? 'bg-bad' : 'bg-ink')}
          style={{ width: `${pos * 100}%` }}
        />
        {s.stages.map((st, i) => (
          <span
            key={st.key}
            title={st.place}
            className={cn(
              'absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 translate-x-1/2 rounded-full border-2',
              i < s.cur || done
                ? 'border-ink bg-ink'
                : i === s.cur
                  ? late
                    ? 'border-bad bg-white'
                    : 'border-ai bg-white'
                  : 'border-line-2 bg-white',
            )}
            style={{ insetInlineStart: `${(i / (n - 1)) * 100}%` }}
          />
        ))}
        {!done && (
          <span
            className={cn(
              'absolute -top-7 flex translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-medium text-white',
              late ? 'bg-bad' : 'bg-ink',
            )}
            style={{ insetInlineStart: `${Math.min(90, Math.max(10, pos * 100))}%` }}
          >
            {whereIs(s)}
          </span>
        )}
      </div>
      <div className="mt-3 flex justify-between">
        {s.stages.map((st, i) => {
          // A stop that was passed without a word has no time, and neither has one that should be behind the truck by now
          const next = isLoading(s) ? st.planned : expectedAt(s, st.key),
            time = st.actual ?? (i < s.cur || done || (!isLoading(s) && next < rightNow()) ? undefined : next);
          return (
            <div key={st.key} className="w-0 flex-1 px-0.5 text-center">
              <div className={cn('truncate text-2xs', i === s.cur ? 'font-semibold text-ink' : 'text-ink-3')}>
                {stopName(s, i)}
              </div>
              <div
                className={cn('text-[9.5px] leading-3', st.actual ? 'font-medium text-ink-2' : 'text-ink-4')}
                title={time && `${st.actual ? 'وصلت' : 'المتوقع'} ${fmtDate(time.slice(0, 10))} ${time.slice(11, 16)}`}
              >
                {time ? (
                  <>
                    <span className="block tabular-nums">{time.slice(11, 16)}</span>
                    <span className="block truncate max-sm:hidden">{fmtDateShort(time.slice(0, 10))}</span>
                    <span className="block tabular-nums sm:hidden">
                      {Number(time.slice(8, 10))}/{Number(time.slice(5, 7))}
                    </span>
                  </>
                ) : (
                  '—'
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const CHECK = {
  bad: { icon: CircleAlert, cls: 'text-bad' },
  warn: { icon: TriangleAlert, cls: 'text-warn' },
  info: { icon: Info, cls: 'text-info' },
  ok: { icon: CircleCheck, cls: 'text-ok' },
};
/** What the assistant sees in a shipment, the most urgent first. */
export function Checks({
  list,
  sub,
  fine,
  actions,
  className,
}: {
  list: Check[];
  sub?: ReactNode;
  /** Shown when there is nothing to say. */
  fine: string;
  /** A button for a point, by its key. `op`: what it takes to use it. */
  actions?: Record<string, { op?: string; label: string; run: () => void }>;
  className?: string;
}) {
  const may = useMay();
  return (
    <Card className={cn('!border-ai/20 bg-gradient-to-b from-ai-bg/70 to-white', className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <AIBadge />
        {sub && <span className="text-2xs text-ink-3">{sub}</span>}
      </div>
      {!list.length && (
        <div className="flex items-center gap-2 py-1 text-sm">
          <CircleCheck className="h-4 w-4 text-ok" />
          {fine}
        </div>
      )}
      <ul className="space-y-2.5">
        {list.map(c => {
          const { icon: Icon, cls } = CHECK[c.tone],
            go = actions?.[c.key];
          return (
            <li key={c.key} className="flex items-start gap-2">
              <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', cls)} />
              <div className="min-w-0">
                <div className="text-sm font-medium leading-5">{c.text}</div>
                {c.sub && <div className="text-xs leading-5 text-ink-3">{c.sub}</div>}
                {go && (!go.op || may(go.op)) && (
                  <button type="button" className="mt-0.5 text-xs font-semibold text-ai hover:underline" onClick={go.run}>
                    {go.label}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** How much of the truck a load takes, with a word on what that means. */
export function Capacity({
  label,
  value,
  max,
  unit,
  hint,
  className,
}: {
  label: string;
  value: number;
  max: number;
  unit: string;
  hint?: string;
  className?: string;
}) {
  const part = value / max;
  return (
    <div className={className}>
      <div className="flex justify-between gap-2 text-xs">
        <span className="text-ink-2">{label}</span>
        <span className="tabular-nums text-ink-3">
          <b className="text-ink">{num(value)}</b> من {num(max)} {unit}
        </span>
      </div>
      <Progress className="mt-1.5" value={part} tone={part > 1 ? 'bad' : part > 0.8 ? 'ok' : 'plum'} />
      {hint && <div className="mt-1 text-2xs text-ink-3">{hint}</div>}
    </div>
  );
}
