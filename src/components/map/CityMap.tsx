import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Maximize2, Minus, Plus, Warehouse } from 'lucide-react';
import { DISTRICT_LABELS, HIGHWAYS, STREETS } from '../../data/geo/riyadh';
import { cn } from '../ui';

const K = 1000,
  LAT0 = 24.7,
  LON0 = 46.7,
  C = Math.cos((LAT0 * Math.PI) / 180);
const P = (lat: number, lon: number): [number, number] => [(lon - LON0) * C * K, (LAT0 - lat) * K];
const path = (pts: [number, number][]) => {
  const q = pts.map(([a, b]) => P(a, b));
  if (q.length < 3) return `M${q.map(p => p.join(',')).join('L')}`;
  let d = `M${q[0].join(',')}`;
  for (let i = 0; i < q.length - 1; i++) {
    const a = q[Math.max(0, i - 1)],
      b = q[i],
      c = q[i + 1],
      e = q[Math.min(q.length - 1, i + 2)];
    d += `C${b[0] + (c[0] - a[0]) / 6},${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6},${c[1] - (e[1] - b[1]) / 6} ${c[0]},${c[1]}`;
  }
  return d;
};
export interface CityStop {
  id: string;
  lat: number;
  lon: number;
  n: number;
  state: 'done' | 'next' | 'planned' | 'skipped';
  label: string;
}
export interface CityVan {
  id: string;
  lat: number;
  lon: number;
  color: string;
  label: string;
  sub: string;
  online: boolean;
}
const S = {
  done: ['#14855A', '#fff'],
  next: ['#3F1337', '#fff'],
  planned: ['#fff', '#3F1337'],
  skipped: ['#C9C3CE', '#fff'],
} as const;

export function CityMap({
  vans,
  selected,
  onSelect,
  stops = [],
  line = [],
  height = 520,
  children,
}: {
  vans: CityVan[];
  selected?: string;
  onSelect?: (id: string) => void;
  stops?: CityStop[];
  line?: { lat: number; lon: number }[];
  height?: number;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [size, setSize] = useState({ w: 800, h: height }),
    [v, setV] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const key = `${selected}-${stops.map(s => s.id).join()}`;
  const fit = useMemo(() => {
    const pts = (
      selected && stops.length
        ? [...stops, ...vans.filter(x => x.id === selected)]
        : [
            { lat: 24.86, lon: 46.56 },
            { lat: 24.55, lon: 46.88 },
          ]
    ).map(p => P(p.lat, p.lon));
    const xs = pts.map(p => p[0]),
      ys = pts.map(p => p[1]),
      pad = selected ? 14 : 0,
      w = Math.max(60, Math.max(...xs) - Math.min(...xs) + pad * 2),
      h = Math.max(50, Math.max(...ys) - Math.min(...ys) + pad * 2),
      k = Math.min(size.w / w, size.h / h) * 0.86;
    return {
      k,
      x: size.w / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * k,
      y: size.h / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * k,
    };
  }, [key, size]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setV(fit), [fit]);
  const at = (lat: number, lon: number) => {
    const [x, y] = P(lat, lon);
    return { left: x * v.k + v.x, top: y * v.k + v.y };
  };
  const zoom = (f: number, cx = size.w / 2, cy = size.h / 2) =>
    setV(o => {
      const k = Math.max(0.05, Math.min(14, o.k * f));
      return { k, x: cx - (cx - o.x) * (k / o.k), y: cy - (cy - o.y) * (k / o.k) };
    });
  const px = (n: number) => n / v.k,
    wh = at(24.6, 46.79);
  return (
    <div
      ref={ref}
      dir="ltr"
      className="relative select-none overflow-hidden rounded-2xl border border-line bg-[#F1F0F3]"
      style={{ height }}
      onPointerDown={e => {
        if ((e.target as HTMLElement).closest('button')) return;
        drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (d) setV(o => ({ ...o, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onWheel={e => {
        if (!e.ctrlKey && !e.metaKey) return;
        const r = ref.current!.getBoundingClientRect();
        zoom(e.deltaY < 0 ? 1.15 : 0.87, e.clientX - r.left, e.clientY - r.top);
      }}
    >
      <svg width="100%" height="100%" className="absolute inset-0">
        <g transform={`translate(${v.x},${v.y}) scale(${v.k})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
          {STREETS.map((p, i) => (
            <path key={i} d={path(p)} stroke="#fff" strokeWidth={px(4)} />
          ))}
          {HIGHWAYS.map(h => (
            <path key={h.name} d={path(h.pts)} stroke="#DAD5DF" strokeWidth={px(9)} />
          ))}
          {HIGHWAYS.map(h => (
            <path key={h.name} d={path(h.pts)} stroke="#fff" strokeWidth={px(6)} />
          ))}
          {HIGHWAYS.map(h => (
            <path key={h.name} d={path(h.pts)} stroke="#EFD9A8" strokeWidth={px(1.6)} />
          ))}
          {line.length > 1 && (
            <>
              <path d={`M${line.map(p => P(p.lat, p.lon).join(',')).join('L')}`} stroke="#fff" strokeWidth={px(7)} />
              <path
                d={`M${line.map(p => P(p.lat, p.lon).join(',')).join('L')}`}
                stroke="#5A2652"
                strokeWidth={px(3)}
                strokeDasharray={`${px(9)} ${px(7)}`}
              />
            </>
          )}
        </g>
      </svg>
      {v.k > 1.1 &&
        DISTRICT_LABELS.map(([n, a, b]) => (
          <span
            key={n}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-[11px] text-ink-4"
            style={at(a, b)}
          >
            {n}
          </span>
        ))}
      <span
        className="absolute z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg bg-plum-800 text-white shadow"
        style={wh}
        title="المستودع"
      >
        <Warehouse className="h-4 w-4" />
      </span>
      {stops.map(s => (
        <span key={s.id} className="group absolute z-10 -translate-x-1/2 -translate-y-1/2" style={at(s.lat, s.lon)}>
          <span
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold shadow',
              s.state === 'planned' ? 'border-plum-800' : 'border-white',
              s.state === 'next' && 'ring-4 ring-plum-200',
            )}
            style={{ background: S[s.state][0], color: S[s.state][1] }}
          >
            {s.n}
          </span>
          <span
            dir="rtl"
            className={cn(
              'pointer-events-none absolute left-1/2 top-8 z-20 -translate-x-1/2 whitespace-nowrap rounded-lg bg-white px-2 py-0.5 text-2xs font-medium shadow group-hover:block',
              s.state === 'next' ? 'block' : 'hidden',
            )}
          >
            {s.label}
          </span>
        </span>
      ))}
      {vans.map(x => (
        <button
          key={x.id}
          onClick={() => onSelect?.(x.id)}
          className={cn(
            'absolute -translate-x-1/2 -translate-y-1/2',
            x.id === selected ? 'z-30' : 'z-20',
            selected && x.id !== selected && 'opacity-40',
          )}
          style={at(x.lat, x.lon)}
          aria-label={x.label}
        >
          <span className="flex items-center gap-1.5 rounded-full bg-white py-1 pl-1 pr-3 shadow-card ring-1 ring-line">
            <span
              className="relative flex h-7 w-7 items-center justify-center rounded-full text-white"
              style={{ background: x.color }}
            >
              <VanGlyph />
              {x.online && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-ok" />}
            </span>
            {(!selected || x.id === selected) && (
              <span dir="rtl" className="text-right leading-tight">
                <span className="block whitespace-nowrap text-[11px] font-semibold">{x.label}</span>
                <span className="block whitespace-nowrap text-[10px] text-ink-3">{x.sub}</span>
              </span>
            )}
          </span>
        </button>
      ))}
      <div className="absolute bottom-3 left-3 z-30 flex flex-col overflow-hidden rounded-xl border border-line bg-white shadow-card">
        {(
          [
            [Plus, 'تكبير', () => zoom(1.35)],
            [Minus, 'تصغير', () => zoom(0.74)],
            [Maximize2, 'ملاءمة', () => setV(fit)],
          ] as const
        ).map(([I, l, f]) => (
          <button
            key={l}
            aria-label={l}
            onClick={f}
            className="flex h-9 w-9 items-center justify-center border-b border-line last:border-0 hover:bg-canvas"
          >
            <I className="h-4 w-4" />
          </button>
        ))}
      </div>
      <span dir="rtl" className="pointer-events-none absolute bottom-3 right-3 z-10 text-[10px] text-ink-4">
        خريطة تقريبية للعرض
      </span>
      {children}
    </div>
  );
}
export const VanGlyph = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M2 6.5A1.5 1.5 0 0 1 3.500 5H14v10.500H9.900a2.600 2.600 0 0 0-4.800 0H2zM15.200 8h3.300c.5 0 1 .2 1.300.6l2 2.700c.2.2.2.500.2.800v3.400h-1.900a2.600 2.600 0 0 0-4.900 0z" />
    <circle cx="7.500" cy="16.800" r="1.800" />
    <circle cx="17.700" cy="16.800" r="1.800" />
  </svg>
);
