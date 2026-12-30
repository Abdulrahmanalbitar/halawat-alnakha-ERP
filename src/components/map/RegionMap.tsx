import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Plus, Minus, Maximize2 } from 'lucide-react';
import { COUNTRY_PATHS, ROADS_MAJOR, ROADS_MINOR, URBAN, ADMIN_LINES, MAP_BOUNDS } from '../../data/geo/region';
import { project, PLACES, BORDERS, ROUTE, pointAt } from '../../data/geo/places';
import { cn } from '../ui';

export interface MapTruck {
  id: string;
  progress: number;
  /** Where on the route it started, for a truck that was loaded on the way. */
  from?: number;
  tone: 'ok' | 'warn' | 'bad' | 'ai';
  label: string;
  sub: string;
}
export interface MapPoint {
  id: string;
  lon: number;
  lat: number;
  color: string;
  label?: string;
  kind?: 'dot' | 'home';
}

const HOME: Record<string, string> = { SYR: '#F4EEF3', JOR: '#F6F3F6', SAU: '#F8F5F1', IRQ: '#F2F1F4', LBN: '#F2F1F4' };
export type View = { x: number; y: number; k: number };
/** Pannable, zoomable vector map of Syria–Jordan–Saudi with the truck route drawn on real road and border geometry. */
export function RegionMap({
  trucks,
  selected,
  onSelect,
  proposal,
  height = 480,
  initial,
  points,
  children,
  showRoute = true,
  showLabels = true,
}: {
  trucks: MapTruck[];
  selected?: string;
  onSelect?: (id: string) => void;
  proposal?: { lon: number; lat: number }[];
  height?: number;
  initial?: View;
  points?: MapPoint[];
  children?: ReactNode;
  showRoute?: boolean;
  showLabels?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: height });
  const [v, setV] = useState<View>(initial ?? { x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const route = useMemo(() => ROUTE.map(p => project(p.lon, p.lat)), []);
  const fit = useMemo(() => {
    const xs = route.map(p => p[0]),
      ys = route.map(p => p[1]);
    const minX = Math.min(...xs) - 90,
      maxX = Math.max(...xs) + 90,
      minY = Math.min(...ys) - 70,
      maxY = Math.max(...ys) + 70;
    const k = Math.min(size.w / (maxX - minX), size.h / (maxY - minY));
    return { x: size.w / 2 - ((minX + maxX) / 2) * k, y: size.h / 2 - ((minY + maxY) / 2) * k, k };
  }, [route, size]);
  useEffect(() => {
    if (!initial) setV(fit);
  }, [fit, initial]);
  // focus the selected truck
  useEffect(() => {
    if (!selected || initial) return;
    const t = trucks.find(x => x.id === selected);
    if (!t) return;
    const p = pointAt(t.progress);
    const [px, py] = project(p.lon, p.lat);
    const k = Math.max(fit.k * 1.9, 1.6);
    setV({ k, x: size.w / 2 - px * k, y: size.h / 2 - py * k });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const zoom = (f: number, cx = size.w / 2, cy = size.h / 2) =>
    setV(o => {
      const k = Math.max(0.45, Math.min(9, o.k * f));
      return { k, x: cx - (cx - o.x) * (k / o.k), y: cy - (cy - o.y) * (k / o.k) };
    });
  const s = (n: number) => n / v.k; // keep strokes constant on screen
  const pathD = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  const toScreen = (lon: number, lat: number) => {
    const [x, y] = project(lon, lat);
    return [x * v.k + v.x, y * v.k + v.y] as const;
  };

  // Cards flip to the side with room and step down when two trucks are close together.
  const placed = (() => {
    const pts = trucks
      .map(t => {
        const p = pointAt(t.progress);
        const [x, y] = toScreen(p.lon, p.lat);
        return { t, x, y, dy: 0, side: (x < 210 ? 'left' : 'right') as 'left' | 'right' };
      })
      .sort((a, b) => a.y - b.y);
    pts.forEach((p, i) => {
      const above = pts
        .slice(0, i)
        .filter(q => q.side === p.side && Math.abs(q.x - p.x) < 220)
        .map(q => q.y + q.dy);
      if (above.length) p.dy = Math.max(0, Math.max(...above) + 48 - p.y);
    });
    return pts;
  })();
  return (
    <div
      ref={ref}
      className="map-grab relative select-none overflow-hidden rounded-2xl"
      style={{ height, background: '#DCE7EF' }}
      onWheel={e => {
        const r = ref.current!.getBoundingClientRect();
        zoom(e.deltaY < 0 ? 1.18 : 0.85, e.clientX - r.left, e.clientY - r.top);
      }}
      onPointerDown={e => {
        drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y };
        (e.target as Element).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={e => {
        if (!drag.current) return;
        setV(o => ({
          ...o,
          x: drag.current!.vx + e.clientX - drag.current!.x,
          y: drag.current!.vy + e.clientY - drag.current!.y,
        }));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerLeave={() => (drag.current = null)}
    >
      <svg width={size.w} height={size.h} direction="ltr" className="absolute inset-0">
        <g transform={`translate(${v.x},${v.y}) scale(${v.k})`}>
          <rect x={-2000} y={-2000} width={MAP_BOUNDS.w + 4000} height={MAP_BOUNDS.h + 4000} fill="#DCE7EF" />
          {Object.entries(COUNTRY_PATHS).map(([k, d]) => (
            <path key={k} d={d} fill={HOME[k] ?? '#EFEEF1'} stroke="#CFC7D3" strokeWidth={s(0.9)} />
          ))}
          <path d={URBAN} fill="#E3DBE4" />
          <path d={ADMIN_LINES} fill="none" stroke="#D9D2DD" strokeWidth={s(0.6)} strokeDasharray={`${s(3)} ${s(3)}`} />
          <path d={ROADS_MINOR} fill="none" stroke="#D8D1DC" strokeWidth={s(0.9)} />
          <path d={ROADS_MAJOR} fill="none" stroke="#C9BFCE" strokeWidth={s(1.6)} />
          {['SYR', 'JOR', 'SAU'].map(k => (
            <path key={k} d={COUNTRY_PATHS[k]} fill="none" stroke="#9A8AA2" strokeWidth={s(1.4)} />
          ))}
          {showRoute && (
            <>
              <path d={pathD(route)} fill="none" stroke="#fff" strokeWidth={s(6)} strokeLinejoin="round" strokeLinecap="round" />
              <path
                d={pathD(route)}
                fill="none"
                stroke="#B9A9C0"
                strokeWidth={s(3)}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </>
          )}
          {showRoute &&
            trucks.map(t => {
              const a = pointAt(t.from ?? 0),
                p = pointAt(t.progress);
              const done = [project(a.lon, a.lat), ...route.slice(a.idx, p.idx), project(p.lon, p.lat)] as [number, number][];
              const col = t.tone === 'bad' ? '#C83A3A' : t.tone === 'warn' ? '#D98A1C' : '#1E1A21';
              return (
                (selected === t.id || trucks.length === 1) && (
                  <path
                    key={t.id}
                    d={pathD(done)}
                    fill="none"
                    stroke={col}
                    strokeWidth={s(3.4)}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )
              );
            })}
          {proposal && (
            <path
              d={pathD(proposal.map(p => project(p.lon, p.lat)))}
              fill="none"
              stroke="#6C3FC5"
              strokeWidth={s(3)}
              strokeDasharray={`${s(1)} ${s(6)}`}
              strokeLinecap="round"
            />
          )}
          {BORDERS.map(b => {
            const [x, y] = project(b.lon, b.lat);
            return (
              <g key={b.key}>
                <rect
                  x={x - s(4)}
                  y={y - s(4)}
                  width={s(8)}
                  height={s(8)}
                  rx={s(2)}
                  fill="#fff"
                  stroke="#3F1337"
                  strokeWidth={s(1.6)}
                />
              </g>
            );
          })}
        </g>
      </svg>
      {/* labels and markers stay in screen space so text never scales */}
      <div className="pointer-events-none absolute inset-0">
        {showLabels &&
          PLACES.filter(p => p.kind === 'capital' || v.k > 1.15).map(p => {
            const [x, y] = toScreen(p.lon, p.lat);
            if (x < -40 || y < -20 || x > size.w + 40 || y > size.h + 20) return null;
            return (
              <div
                key={p.name}
                className="absolute flex items-center gap-1"
                style={{ left: x, top: y, transform: 'translate(-3px,-50%)' }}
              >
                <span
                  className={cn(
                    'block rounded-full bg-white ring-[1.5px] ring-ink-2',
                    p.kind === 'capital' ? 'h-2 w-2' : 'h-1.5 w-1.5',
                  )}
                />
                <span
                  className={cn('text-ink-2', p.kind === 'capital' ? 'text-[11px] font-semibold' : 'text-[10px]')}
                  style={{ textShadow: '0 0 3px #fff, 0 0 3px #fff' }}
                >
                  {p.name}
                </span>
              </div>
            );
          })}
        {v.k > 1.7 &&
          BORDERS.map(b => {
            const [x, y] = toScreen(b.lon, b.lat);
            return (
              <div
                key={b.key}
                className="absolute whitespace-nowrap text-[10px] font-semibold text-plum-700"
                style={{ left: x + 8, top: y - 8, textShadow: '0 0 3px #fff, 0 0 3px #fff' }}
              >
                {b.name}
              </div>
            );
          })}
        {points?.map(p => {
          const [x, y] = toScreen(p.lon, p.lat);
          return (
            <div key={p.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: x, top: y }}>
              <span className="block h-2 w-2 rounded-full ring-2 ring-white" style={{ background: p.color }} />
            </div>
          );
        })}
        {placed.map(({ t, x, y, dy, side }) => {
          const on = selected === t.id;
          const c = t.tone === 'bad' ? 'bg-bad' : t.tone === 'warn' ? 'bg-warn' : t.tone === 'ai' ? 'bg-ai' : 'bg-ink';
          return (
            <button
              key={t.id}
              onClick={() => onSelect?.(t.id)}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2"
              style={{ left: x, top: y, zIndex: on ? 10 : 5 }}
            >
              <span className="relative flex items-center">
                <span className={cn('absolute inset-0 m-auto h-7 w-7 animate-pulseRing rounded-full', c)} />
                <span
                  className={cn(
                    'relative flex h-7 w-7 items-center justify-center rounded-full text-white shadow-pop ring-2 ring-white',
                    c,
                  )}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 6h13v10H1zM14 9h4l4 4v3h-8z" />
                    <circle cx="5.5" cy="18" r="2" />
                    <circle cx="17.5" cy="18" r="2" />
                  </svg>
                </span>
                {(on || (trucks.length < 5 && height > 260)) && (
                  <span
                    className={cn(
                      'absolute max-w-[190px] whitespace-nowrap rounded-xl bg-white px-2.5 py-1.5 text-right shadow-pop',
                      on && 'ring-1 ring-plum-300',
                    )}
                    style={{ [side]: 36, top: -10 + dy }}
                  >
                    <span className="block text-[11px] font-semibold text-ink">{t.label}</span>
                    <span
                      className={cn(
                        'block truncate text-[10px]',
                        t.tone === 'bad' ? 'text-bad' : t.tone === 'warn' ? 'text-warn' : 'text-ink-3',
                      )}
                    >
                      {t.sub}
                    </span>
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="no-print absolute end-3 top-3 flex flex-col overflow-hidden rounded-xl border border-line bg-white shadow-card">
        <button className="p-2 hover:bg-canvas" onClick={() => zoom(1.4)} aria-label="تكبير">
          <Plus className="h-4 w-4" />
        </button>
        <button className="border-y border-line p-2 hover:bg-canvas" onClick={() => zoom(0.7)} aria-label="تصغير">
          <Minus className="h-4 w-4" />
        </button>
        <button className="p-2 hover:bg-canvas" onClick={() => setV(fit)} aria-label="ملاءمة">
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
      {children}
    </div>
  );
}
export const MapLegend = () => (
  <div className="absolute bottom-3 start-3 flex items-center gap-3 rounded-full border border-line bg-white/95 px-3 py-1.5 text-2xs text-ink-2 shadow-card">
    <span className="flex items-center gap-1.5">
      <span className="h-0.5 w-4 rounded bg-ink" />
      المسار المقطوع
    </span>
    <span className="flex items-center gap-1.5">
      <span className="h-0.5 w-4 rounded bg-[#B9A9C0]" />
      المتبقي
    </span>
    <span className="flex items-center gap-1.5">
      <span className="h-0.5 w-4 rounded bg-bad" />
      متأخر
    </span>
    <span className="flex items-center gap-1.5">
      <span className="w-4 border-t-2 border-dotted border-ai" />
      مقترح ذكي
    </span>
    <span className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-[3px] border-[1.5px] border-plum-800 bg-white" />
      معبر حدودي
    </span>
  </div>
);
