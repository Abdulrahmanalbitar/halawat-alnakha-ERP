import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { cn } from '../ui';

/** Categorical slots validated for colour-vision deficiency (gold needs visible labels: always shown with values). */
export const CAT = ['#8E4596', '#E09A2C', '#3A78D6', '#22A38C'] as const;
export const SERIES = '#5A2652';

/** Charts draw 1:1 in screen pixels, so text and strokes never stretch. */
function useWidth(ref: RefObject<HTMLDivElement | null>, initial = 600) {
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(160, el.clientWidth)));
    ro.observe(el);
    setW(Math.max(160, el.clientWidth));
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
/** The grid lines of a chart, in steps that read as round numbers. Small counts go up one by one. */
function gridValues(max: number) {
  if (max <= 5) return Array.from({ length: Math.floor(max) + 1 }, (_, i) => i);
  const top = max / 10 ** Math.floor(Math.log10(max) + 1e-9),
    steps = max > 10 && (top < 1.5 || Math.abs(top - 2) < 0.1) ? 4 : 5;
  return Array.from({ length: steps + 1 }, (_, i) => (max * i) / steps);
}
function Grid({
  max,
  from,
  to,
  y,
  format,
}: {
  /** The top of the scale, or nothing when there are no figures yet: then only the base line is drawn. */
  max: number;
  from: number;
  to: number;
  y: (v: number) => number;
  format: (v: number) => string;
}) {
  return (max ? gridValues(max) : [0]).map(v => (
    <g key={v}>
      <line x1={from} x2={to} y1={y(v)} y2={y(v)} stroke="#ECE9EF" strokeDasharray={v ? '3 4' : undefined} />
      <text x={from - 6} y={y(v) + 3} textAnchor="end" fontSize="9.5" fill="#A49EAA">
        {format(v)}
      </text>
    </g>
  ));
}
const kfmt = (v: number) =>
  Math.abs(v) >= 1e6
    ? `${(v / 1e6).toFixed(1)}م`
    : Math.abs(v) >= 1e3
      ? `${(v / 1e3).toFixed(Math.abs(v) < 1e4 && v % 1000 ? 1 : 0)}ك`
      : `${Math.round(v)}`;

function Tip({ x, y, children, w }: { x: number; y: number; children: ReactNode; w: number }) {
  const left = Math.min(Math.max(x, 70), w - 70);
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-ink px-2.5 py-1.5 text-2xs text-white shadow-pop whitespace-nowrap"
      style={{ left, top: y - 8 }}
      dir="rtl"
    >
      {children}
    </div>
  );
}

export function BarChart({
  data,
  height = 180,
  format = kfmt,
  color = SERIES,
  tip,
  highlight,
  labelEvery = 1,
}: {
  data: { label: string; value: number; sub?: string; color?: string }[];
  height?: number;
  format?: (v: number) => string;
  color?: string;
  tip?: (d: { label: string; value: number; sub?: string }) => ReactNode;
  highlight?: number;
  labelEvery?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = useWidth(ref),
    H = height,
    padL = 38,
    padB = 22,
    padT = 8;
  const max = niceMax(Math.max(...data.map(d => d.value), 1));
  const bw = (W - padL) / data.length;
  const barW = Math.max(3, Math.min(28, bw * 0.62));
  const every = Math.max(labelEvery, Math.ceil(data.length / Math.max(3, Math.floor(W / 34))));
  const y = (v: number) => padT + (H - padB - padT) * (1 - v / max);
  return (
    <div ref={ref} className="relative" onMouseLeave={() => setHover(null)}>
      <svg width={W} height={H} direction="ltr" className="block">
        <Grid max={data.some(d => d.value) ? max : 0} from={padL} to={W} y={y} format={format} />
        {data.map((d, i) => {
          const x = padL + i * bw + (bw - barW) / 2,
            top = y(d.value),
            h = Math.max(0, H - padB - top);
          const r = Math.min(4, barW / 2, h);
          const on = hover === i || highlight === i;
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={padL + i * bw} y={padT} width={bw} height={H - padB - padT} fill="transparent" />
              <path
                d={`M${x},${H - padB} L${x},${top + r} Q${x},${top} ${x + r},${top} L${x + barW - r},${top} Q${x + barW},${top} ${x + barW},${top + r} L${x + barW},${H - padB} Z`}
                fill={d.color ?? color}
                opacity={hover === null || on ? 1 : 0.45}
              />
              {i % every === 0 && (
                <text x={x + barW / 2} y={H - 6} textAnchor="middle" fontSize="9.5" fill={on ? '#1E1A21' : '#A49EAA'}>
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && ref.current && (
        <Tip w={ref.current.clientWidth} x={padL + hover * bw + bw / 2} y={y(data[hover].value)}>
          {tip ? (
            tip(data[hover])
          ) : (
            <>
              <b>{data[hover].label}</b>: {data[hover].value.toLocaleString('en-US')}
            </>
          )}
        </Tip>
      )}
    </div>
  );
}

export function AreaChart({
  series,
  labels,
  height = 200,
  format = kfmt,
  tip,
  colors = [SERIES, CAT[1]],
}: {
  series: { name: string; values: number[]; dashed?: boolean }[];
  labels: string[];
  height?: number;
  format?: (v: number) => string;
  tip?: (i: number) => ReactNode;
  colors?: readonly string[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = useWidth(ref),
    H = height,
    padL = 40,
    padB = 22,
    padT = 10;
  const n = labels.length;
  const max = niceMax(Math.max(1, ...series.flatMap(s => s.values)));
  const x = (i: number) => padL + (i / Math.max(1, n - 1)) * (W - padL - 6);
  const y = (v: number) => padT + (H - padB - padT) * (1 - v / max);
  const paths = series.map(s => s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(''));
  const every = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(W / 78))));
  return (
    <div
      ref={ref}
      className="relative"
      onMouseLeave={() => setHover(null)}
      onMouseMove={e => {
        const r = ref.current!.getBoundingClientRect();
        const px = e.clientX - r.left;
        setHover(Math.max(0, Math.min(n - 1, Math.round(((px - padL) / (W - padL - 6)) * (n - 1)))));
      }}
    >
      <svg width={W} height={H} direction="ltr" className="block">
        <defs>
          {series.map((_, k) => (
            <linearGradient key={k} id={`ag${k}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={colors[k]} stopOpacity=".18" />
              <stop offset="1" stopColor={colors[k]} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        <Grid max={series.some(x => x.values.some(v => v)) ? max : 0} from={padL} to={W} y={y} format={format} />
        {labels.map(
          (l, i) =>
            i % every === 0 && (
              <text key={i} x={x(i)} y={H - 6} textAnchor={x(i) > W - 24 ? 'end' : 'middle'} fontSize="9.5" fill="#A49EAA">
                {l}
              </text>
            ),
        )}
        {series.map((s, k) => (
          <g key={s.name}>
            {k === 0 && <path d={`${paths[k]}L${x(n - 1)},${H - padB}L${x(0)},${H - padB}Z`} fill={`url(#ag${k})`} />}
            <path
              d={paths[k]}
              fill="none"
              stroke={colors[k]}
              strokeWidth="2"
              strokeDasharray={s.dashed ? '5 5' : undefined}
              strokeLinejoin="round"
            />
          </g>
        ))}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} stroke="#1E1A21" strokeOpacity=".25" />
            {series.map((s, k) => (
              <circle key={k} cx={x(hover)} cy={y(s.values[hover])} r="4" fill="#fff" stroke={colors[k]} strokeWidth="2" />
            ))}
          </g>
        )}
      </svg>
      {hover !== null && ref.current && (
        <Tip w={ref.current.clientWidth} x={x(hover)} y={y(Math.max(...series.map(s => s.values[hover])))}>
          {tip ? (
            tip(hover)
          ) : (
            <>
              <b>{labels[hover]}</b>
              {series.map(s => (
                <div key={s.name}>
                  {s.name}: {s.values[hover].toLocaleString('en-US')}
                </div>
              ))}
            </>
          )}
        </Tip>
      )}
    </div>
  );
}

export function Donut({
  segments,
  size = 140,
  thickness = 16,
  center,
}: {
  segments: { label: string; value: number; color: string }[];
  size?: number;
  thickness?: number;
  center?: ReactNode;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const r = size / 2 - thickness / 2,
    c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F5F4F7" strokeWidth={thickness} />
        {segments.map((s, i) => {
          const len = (s.value / total) * c;
          const gap = segments.length > 1 ? Math.min(2, len) : 0;
          const el = (
            <circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={hover === i ? thickness + 3 : thickness}
              strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
              strokeDashoffset={-acc}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              style={{ transition: 'stroke-width .15s' }}
            />
          );
          acc += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {hover !== null ? (
          <>
            <div className="text-2xs text-ink-3">{segments[hover].label}</div>
            <div className="text-sm font-semibold tabular-nums">{((segments[hover].value / total) * 100).toFixed(1)}%</div>
          </>
        ) : (
          center
        )}
      </div>
    </div>
  );
}

export function Sparkline({
  values,
  color = SERIES,
  width = 90,
  height = 26,
  fill = true,
}: {
  values: number[];
  color?: string;
  width?: number;
  height?: number;
  fill?: boolean;
}) {
  if (!values.length) return null;
  const max = Math.max(...values),
    min = Math.min(...values),
    span = max - min || 1;
  const pts = values.map((v, i) => [
    (i / Math.max(1, values.length - 1)) * width,
    height - 2 - ((v - min) / span) * (height - 4),
  ]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  return (
    <svg width={width} height={height} direction="ltr">
      {fill && <path d={`${d}L${width},${height}L0,${height}Z`} fill={color} opacity=".1" />}
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="2.2" fill={color} />
    </svg>
  );
}

export function HBars({
  rows,
  format = (v: number) => v.toLocaleString('en-US'),
  color = SERIES,
  max: maxIn,
}: {
  rows: { label: ReactNode; value: number; sub?: ReactNode; color?: string }[];
  format?: (v: number) => string;
  color?: string;
  max?: number;
}) {
  const max = maxIn ?? Math.max(1, ...rows.map(r => r.value));
  return (
    <div className="space-y-2.5">
      {rows.map((r, i) => (
        <div key={i}>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-ink-2">{r.label}</span>
            <span className="shrink-0 font-medium tabular-nums text-ink">
              {format(r.value)}
              {r.sub && <span className="ms-1 text-ink-3 font-normal">{r.sub}</span>}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-canvas">
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: r.color ?? color }} />
          </div>
        </div>
      ))}
    </div>
  );
}
export function Legend({ items, className }: { items: { label: string; color: string; value?: string }[]; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-3', className)}>
      {items.map(i => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ background: i.color }} />
          {i.label}
          {i.value && <b className="text-ink font-medium tabular-nums">{i.value}</b>}
        </span>
      ))}
    </div>
  );
}
