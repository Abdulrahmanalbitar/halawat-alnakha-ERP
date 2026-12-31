import { useEffect, useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  MessageCircle,
  Minus,
  Navigation,
  Phone,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { DB, Visit } from '../../data/types';
import { useDB, useMay } from '../../data/store';
import { Badge, cn, type Tone } from '../ui';
import { partyInfo, placeText } from '../visits';
import { customerMap } from '../../lib/selectors';
import { whatsapp } from '../../lib/customers';
import { normalizeDigits } from '../../lib/num';
import { useBack, useFrame } from './Frame';

// ---------- pages ----------
/** The mark of the company, large and faint behind the head of a page. */
const Mark = () => (
  <svg viewBox="0 0 64 64" aria-hidden className="pointer-events-none absolute -end-8 -top-10 h-52 w-52 opacity-[.07]">
    <path
      d="M32 7c1.8 0 3.4 1 4.3 2.6l19.2 33.3c1.9 3.3-.5 7.6-4.3 7.6H12.8c-3.8 0-6.2-4.3-4.3-7.6L27.7 9.6C28.6 8 30.2 7 32 7z"
      fill="none"
      stroke="#fff"
      strokeWidth="3.6"
      strokeLinejoin="round"
    />
    <path d="M32 19c5 6.9 7.9 11.3 7.9 15.2a7.9 7.9 0 0 1-15.8 0c0-3.9 2.9-8.3 7.9-15.2z" fill="#fff" />
  </svg>
);
/** The head of one of the four main pages. `stays`: it is always in view, because it holds the search or the tabs of a list. */
export function Head({ children, stays, className }: { children: ReactNode; stays?: boolean; className?: string }) {
  return (
    <header
      className={cn(
        'no-print relative overflow-hidden rounded-b-[26px] bg-gradient-to-bl from-plum-600 via-plum-800 to-plum-900 px-4 pt-[calc(env(safe-area-inset-top)+12px)] text-white',
        stays && '!sticky top-0 z-20',
        className,
      )}
    >
      <Mark />
      <div className="relative">{children}</div>
    </header>
  );
}
export function MoreButton() {
  const { more } = useFrame();
  return (
    <button
      aria-label="المزيد"
      onClick={more}
      className="-me-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white active:bg-white/20"
    >
      <LayoutGrid className="h-[21px] w-[21px]" strokeWidth={1.8} />
    </button>
  );
}
/** One of the main pages: its name, and under it whatever helps to find something in it. */
export function RootPage({ title, top, children }: { title: string; top?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <Head stays className="pb-3.5">
        <div className="flex items-center justify-between">
          <h1 className="text-[21px] font-semibold">{title}</h1>
          <MoreButton />
        </div>
        {top && <div className="mt-2.5">{top}</div>}
      </Head>
      <div className="animate-fadeUp px-4 pb-8 pt-4">{children}</div>
    </div>
  );
}
/** A page under one of them, with the way back and room for its buttons at the foot. */
export function Page({
  title,
  sub,
  parent,
  action,
  top,
  children,
  footer,
}: {
  title: ReactNode;
  sub?: ReactNode;
  /** The page above it. */
  parent: string;
  action?: ReactNode;
  /** Stays in view under the title: the search or the tabs of a long list. */
  top?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const back = useBack();
  return (
    <div className="flex flex-col">
      <header className="no-print sticky top-0 z-20 bg-canvas/95 pt-[calc(env(safe-area-inset-top)+4px)] backdrop-blur">
        <div className="flex min-h-[52px] items-center gap-1 pb-1 pe-3 ps-1.5">
          <button
            aria-label="رجوع"
            onClick={() => back(parent)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-plum-800 active:bg-plum-50"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] font-semibold leading-6">{title}</h1>
            {sub && <div className="truncate text-[12.5px] leading-4 text-ink-3">{sub}</div>}
          </div>
          {action}
        </div>
        {top && <div className="space-y-2.5 px-4 pb-2.5">{top}</div>}
      </header>
      <div className="flex-1 animate-fadeUp px-4 pb-6 pt-2">{children}</div>
      {footer && (
        <footer className="no-print safe-b sticky bottom-0 z-20 border-t border-line bg-white px-4 pt-3 shadow-[0_-6px_18px_-12px_rgba(42,12,37,.25)]">
          {footer}
        </footer>
      )}
    </div>
  );
}

// ---------- buttons ----------
const ACT = {
  main: 'bg-plum-800 text-white active:bg-plum-700',
  ok: 'bg-ok text-white active:opacity-90',
  plain: 'border border-line-2 bg-white text-ink active:bg-canvas',
  soft: 'bg-plum-50 text-plum-800 active:bg-plum-100',
  bad: 'border border-bad/30 bg-white text-bad active:bg-bad-bg',
  light: 'bg-white text-plum-800 active:bg-plum-50',
};
/** A button for the thumb. `op`: the operation it leads to; whoever may not do it does not find it. */
export function Act({
  op,
  look = 'main',
  icon,
  busy,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { op?: string; look?: keyof typeof ACT; icon?: ReactNode; busy?: boolean }) {
  const may = useMay();
  if (op && !may(op)) return null;
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={cn(
        'flex h-[50px] items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-4 text-[15px] font-semibold transition-colors disabled:pointer-events-none',
        !busy && 'disabled:opacity-40',
        ACT[look],
        className,
      )}
    >
      {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-current/30 border-t-current" /> : icon}
      {children}
    </button>
  );
}
/** Pressed or not, in a row of choices. `show`: the row starts where this one stands. */
export function Chip({
  on,
  show,
  onClick,
  children,
  count,
  dark,
  className,
}: {
  on?: boolean;
  show?: boolean;
  onClick: () => void;
  children: ReactNode;
  count?: number;
  /** On the dark head of a page. */
  dark?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (show) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={!!on}
      onClick={onClick}
      className={cn(
        'inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors',
        dark
          ? on
            ? 'bg-white text-plum-800'
            : 'bg-white/10 text-white/85 active:bg-white/20'
          : on
            ? 'bg-plum-800 text-white'
            : 'border border-line-2 bg-white text-ink-2 active:bg-canvas',
        className,
      )}
    >
      {children}
      {!!count && (
        <span
          className={cn(
            'rounded-full px-1.5 text-[11px] tabular-nums',
            on ? (dark ? 'bg-plum-100 text-plum-800' : 'bg-white/20') : dark ? 'bg-white/15' : 'bg-canvas text-ink-3',
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}
/** Choices that go on beyond the edge of the screen. */
export const ChipRow = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('no-bar -mx-4 flex gap-2 overflow-x-auto px-4', className)}>{children}</div>
);
export const ChipWrap = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={cn('flex flex-wrap gap-2', className)}>{children}</div>
);
/** Finds something by a few letters. */
export function Find({
  value,
  onChange,
  placeholder,
  dark,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  dark?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <div className="relative">
      <Search
        className={cn(
          'pointer-events-none absolute start-3.5 top-1/2 h-5 w-5 -translate-y-1/2',
          dark ? 'text-white/60' : 'text-ink-4',
        )}
      />
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        enterKeyHint="search"
        className={cn(
          'h-12 w-full rounded-2xl pe-11 ps-11 outline-none',
          dark
            ? 'bg-white/10 text-white placeholder:text-white/60 focus:bg-white/15'
            : 'border border-line-2 bg-white placeholder:text-ink-4 focus:border-plum-400',
        )}
      />
      {value && (
        <button
          aria-label="مسح"
          onClick={() => onChange('')}
          className="absolute end-0.5 top-0.5 flex h-11 w-11 items-center justify-center"
        >
          <X className={cn('h-4 w-4', dark ? 'text-white/70' : 'text-ink-3')} />
        </button>
      )}
    </div>
  );
}
/** The letters that people write in more than one way are the same to a search. */
export const plain = (s: string) =>
  normalizeDigits(s)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064b-\u0652]/g, '');
export const finds = (q: string) => {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return (text: string) => {
    const t = plain(text);
    return words.every(w => t.includes(w));
  };
};
/** One more, one less, or a number that is typed. */
export function Stepper({
  value,
  onValue,
  label,
  small,
}: {
  value: number;
  onValue: (n: number) => void;
  label: string;
  small?: boolean;
}) {
  const side = cn(
    'flex shrink-0 items-center justify-center rounded-xl text-plum-800 active:bg-plum-100',
    small ? 'h-10 w-10' : 'h-11 w-11',
  );
  return (
    <div className="flex items-center rounded-2xl bg-plum-50 p-0.5">
      <button type="button" aria-label={`زيادة ${label}`} className={side} onClick={() => onValue(value + 1)}>
        <Plus className="h-5 w-5" />
      </button>
      <input
        inputMode="numeric"
        aria-label={label}
        value={value || ''}
        placeholder="0"
        onFocus={e => e.target.select()}
        onChange={e => {
          const n = Number(normalizeDigits(e.target.value).replace(/\D/g, ''));
          onValue(Math.min(100000, n));
        }}
        className="h-10 w-11 bg-transparent text-center font-semibold tabular-nums outline-none placeholder:text-ink-4"
      />
      <button
        type="button"
        aria-label={`إنقاص ${label}`}
        className={cn(side, !value && 'opacity-30')}
        disabled={!value}
        onClick={() => onValue(Math.max(0, value - 1))}
      >
        <Minus className="h-5 w-5" />
      </button>
    </div>
  );
}

// ---------- blocks ----------
export function Block({
  title,
  action,
  children,
  className,
  flush,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Rows that reach the edges. */
  flush?: boolean;
}) {
  return (
    <section className={cn('rounded-[20px] border border-line bg-white shadow-card', !flush && 'p-4', className)}>
      {title && (
        <div className={cn('flex items-center justify-between gap-3', flush ? 'px-4 pb-1 pt-3.5' : 'mb-3')}>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
/** The name of a group of blocks. */
export const Group = ({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) => (
  <div className={cn('mb-2 mt-5 flex items-center justify-between gap-3 px-1', className)}>
    <h2 className="text-[15px] font-semibold text-ink">{children}</h2>
    {action}
  </div>
);
/** A line that opens something. */
export function Row({
  icon,
  title,
  sub,
  end,
  endSub,
  onClick,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  end?: ReactNode;
  endSub?: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium leading-6">{title}</span>
        {sub && <span className="block truncate text-[12.5px] leading-5 text-ink-3">{sub}</span>}
      </span>
      {(end || endSub) && (
        <span className="shrink-0 text-left">
          {end && <span className="block text-[15px] font-semibold tabular-nums leading-6">{end}</span>}
          {endSub && <span className="block text-[12.5px] leading-5 text-ink-3">{endSub}</span>}
        </span>
      )}
      {onClick && <ChevronLeft className="h-4 w-4 shrink-0 text-ink-4" />}
    </>
  );
  const look = cn('flex min-h-[60px] w-full items-center gap-3 px-4 py-2 text-right', className);
  return onClick ? (
    <button onClick={onClick} className={cn(look, 'active:bg-canvas')}>
      {body}
    </button>
  ) : (
    <div className={look}>{body}</div>
  );
}
export const RowIcon = ({ children, tone = 'plum' }: { children: ReactNode; tone?: Tone }) => (
  <span
    className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl [&>svg]:h-5 [&>svg]:w-5', {
      'bg-plum-50 text-plum-700': tone === 'plum' || tone === 'dark',
      'bg-ok-bg text-ok': tone === 'ok',
      'bg-bad-bg text-bad': tone === 'bad',
      'bg-warn-bg text-warn': tone === 'warn',
      'bg-gold-50 text-gold-700': tone === 'gold',
      'bg-info-bg text-info': tone === 'info',
      'bg-ai-bg text-ai': tone === 'ai',
      'bg-canvas text-ink-2': tone === 'neutral',
    })}
  >
    {children}
  </span>
);
/** A figure with its name above it. */
export const Fact = ({
  label,
  children,
  tone,
  dark,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  tone?: 'bad' | 'ok' | 'warn';
  dark?: boolean;
  className?: string;
}) => (
  <div className={cn('min-w-0', className)}>
    <div className={cn('truncate text-xs', dark ? 'text-white/65' : 'text-ink-3')}>{label}</div>
    <div
      className={cn(
        'mt-0.5 truncate text-[17px] font-semibold tabular-nums leading-6',
        tone === 'bad'
          ? 'text-bad'
          : tone === 'ok'
            ? 'text-ok'
            : tone === 'warn'
              ? 'text-warn'
              : dark
                ? 'text-white'
                : 'text-ink',
      )}
    >
      {children}
    </div>
  </div>
);
/** How much of something is done, as a ring that fills. */
export function Ring({
  value,
  size = 84,
  width = 8,
  children,
  dark,
  color,
}: {
  value: number;
  size?: number;
  width?: number;
  children?: ReactNode;
  dark?: boolean;
  color?: string;
}) {
  const r = (size - width) / 2,
    all = 2 * Math.PI * r,
    part = Math.max(0, Math.min(1, value || 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={width}
          stroke={dark ? 'rgba(255,255,255,.16)' : '#EEE2EC'}
        />
        {part > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={width}
            strokeLinecap="round"
            stroke={color ?? '#E0A645'}
            strokeDasharray={`${all * part} ${all}`}
            className="transition-[stroke-dasharray] duration-700"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
/** It is written down: what, and what comes next. */
export function Finished({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-2 pb-2 pt-8 text-center">
      <span className="relative flex h-[76px] w-[76px] items-center justify-center rounded-full bg-ok-bg">
        <span className="absolute inset-0 animate-ping rounded-full bg-ok/15 [animation-iteration-count:1]" />
        <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-ok text-white">
          <Check className="h-7 w-7" strokeWidth={3} />
        </span>
      </span>
      <div className="mt-4 text-xl font-semibold">{title}</div>
      {sub && <div className="mt-1 text-sm leading-6 text-ink-3">{sub}</div>}
      {children}
    </div>
  );
}

// ---------- on the way to a customer ----------
/** The way there on the phone's own map: to the door when somebody saved it, otherwise a search by name and district. */
export function wayTo(db: DB, v: Pick<Visit, 'customerId' | 'leadId' | 'branchId'>) {
  const c = customerMap(db).get(v.customerId),
    b = db.branches.find(x => x.id === v.branchId),
    l = db.leads.find(x => x.id === v.leadId),
    base = 'https://www.google.com/maps';
  if (!b && c?.pinned) return `${base}/dir/?api=1&destination=${c.lat},${c.lon}`;
  const words = [b?.name ?? l?.name ?? c?.name, placeText(b ?? l ?? c), 'السعودية'].filter(Boolean).join('، ');
  return `${base}/search/?api=1&query=${encodeURIComponent(words)}`;
}
/** The way, a call and a message, each one press away. */
export function Reach({ v, dark }: { v: Pick<Visit, 'customerId' | 'leadId' | 'branchId'>; dark?: boolean }) {
  const db = useDB(),
    p = partyInfo(db, v),
    chat = whatsapp(p.phone, `السلام عليكم${p.contact ? ` ${p.contact}` : ''}، معك ${db.me.name} من ${db.company.name}.`),
    look = cn(
      'flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-medium',
      dark ? 'bg-white/10 text-white active:bg-white/20' : 'bg-canvas text-ink active:bg-line',
    ),
    off = 'pointer-events-none opacity-35';
  return (
    <div className="flex gap-2">
      <a className={look} href={wayTo(db, v)} target="_blank" rel="noopener noreferrer">
        <Navigation className="h-[18px] w-[18px] text-info" />
        الطريق
      </a>
      <a
        className={cn(look, !p.phone && off)}
        href={p.phone ? `tel:${normalizeDigits(p.phone).replace(/[^\d+]/g, '')}` : undefined}
      >
        <Phone className="h-[18px] w-[18px] text-plum-600" />
        اتصال
      </a>
      <a className={cn(look, !chat && off)} href={chat} target="_blank" rel="noopener noreferrer">
        <MessageCircle className="h-[18px] w-[18px] text-ok" />
        واتساب
      </a>
    </div>
  );
}

/** Keeps the first box of a page in view once the keyboard has come up. */
export function useIntoView<T extends HTMLElement>(on: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [on]);
  return ref;
}
export const useGo = () => {
  const nav = useNavigate();
  return (to: string) => () => nav(to);
};
export { Badge };
