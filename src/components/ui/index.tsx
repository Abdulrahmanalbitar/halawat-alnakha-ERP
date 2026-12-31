import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { X, ChevronLeft, ChevronRight, Search, ArrowUpDown, ArrowUp, ArrowDown, Inbox, Sparkles } from 'lucide-react';
import { UNREAD, useMay, useOpens } from '../../data/store';
import { readNumber } from '../../lib/num';

export const cn = clsx;
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'ai' | 'neutral' | 'plum' | 'gold' | 'dark';
const toneCls: Record<Tone, string> = {
  ok: 'bg-ok-bg text-ok',
  warn: 'bg-warn-bg text-warn',
  bad: 'bg-bad-bg text-bad',
  info: 'bg-info-bg text-info',
  ai: 'bg-ai-bg text-ai',
  neutral: 'bg-canvas text-ink-2',
  plum: 'bg-plum-50 text-plum-700',
  gold: 'bg-gold-50 text-gold-700',
  dark: 'bg-ink text-white',
};
const dotCls: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
  info: 'bg-info',
  ai: 'bg-ai',
  neutral: 'bg-ink-4',
  plum: 'bg-plum-500',
  gold: 'bg-gold-400',
  dark: 'bg-ink',
};

export function Badge({
  tone = 'neutral',
  children,
  dot,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-2xs font-medium whitespace-nowrap',
        toneCls[tone],
        className,
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full', dotCls[tone])} />}
      {children}
    </span>
  );
}
export const Dot = ({ tone = 'neutral', className }: { tone?: Tone; className?: string }) => (
  <span className={cn('inline-block h-2 w-2 rounded-full', dotCls[tone], className)} />
);

type BtnVariant = 'primary' | 'dark' | 'outline' | 'ghost' | 'danger' | 'ai' | 'soft';
const BTN: Record<BtnVariant, string> = {
  primary: 'bg-plum-800 text-white hover:bg-plum-700 shadow-sm',
  dark: 'bg-ink text-white hover:bg-ink-2',
  outline: 'bg-white text-ink border border-line-2 hover:bg-canvas',
  ghost: 'text-ink-2 hover:bg-canvas',
  danger: 'bg-white text-bad border border-bad/30 hover:bg-bad-bg',
  ai: 'bg-ai text-white hover:bg-ai-2',
  soft: 'bg-plum-50 text-plum-800 hover:bg-plum-100',
};
const BTN_SIZE = { sm: 'h-7 px-2.5 text-xs gap-1', md: 'h-8 px-3 text-sm gap-1.5', lg: 'h-10 px-4 text-base gap-2' };
/**
 * `op`: the operation a button leads to, or a permission such as `finance.create`; for a figure, what it takes to see it, such as
 * `cost`. Whoever may not do it, or see it, does not find it on the screen.
 */
type Asks = { op?: string | string[] };
type BtnLook = Asks & { variant?: BtnVariant; size?: keyof typeof BTN_SIZE; icon?: ReactNode };
const btnClass = (variant: BtnVariant, size: keyof typeof BTN_SIZE, className?: string) =>
  cn(
    'inline-flex items-center justify-center rounded-full font-medium transition-colors disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap',
    BTN[variant],
    BTN_SIZE[size],
    className,
  );

export function Button({
  op,
  variant = 'outline',
  size = 'md',
  icon,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & BtnLook) {
  const may = useMay();
  if (op && !may(op)) return null;
  return (
    <button {...rest} className={btnClass(variant, size, className)}>
      {icon}
      {children}
    </button>
  );
}
/** A link that looks like a button, for addresses outside the app. */
export function LinkButton({
  op,
  variant = 'outline',
  size = 'md',
  icon,
  children,
  className,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & BtnLook) {
  const may = useMay();
  if (op && !may(op)) return null;
  return (
    <a {...rest} className={btnClass(variant, size, className)}>
      {icon}
      {children}
    </a>
  );
}
export function IconButton({
  op,
  children,
  className,
  label,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & Asks & { label: string }) {
  const may = useMay();
  if (op && !may(op)) return null;
  return (
    <button
      aria-label={label}
      title={label}
      {...rest}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-2 hover:bg-canvas transition-colors',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Words that open another page of the system. For someone who may not open that page they are only words. */
export function PageLink({
  to,
  children,
  className,
  look = 'text-plum-700 hover:underline',
}: {
  to: string | undefined;
  children: ReactNode;
  className?: string;
  /** Classes that show it can be pressed. */
  look?: string;
}) {
  const nav = useNavigate(),
    opens = useOpens();
  return to && opens(to) ? (
    <button
      type="button"
      className={cn(className, look)}
      onClick={e => {
        // In a row that opens something itself, only the page opens
        e.stopPropagation();
        nav(to);
      }}
    >
      {children}
    </button>
  ) : (
    <span className={className}>{children}</span>
  );
}

export function Card({ children, className, pad = true }: { children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <div className={cn('rounded-2xl border border-line bg-white shadow-card print:break-inside-avoid', pad && 'p-4', className)}>
      {children}
    </div>
  );
}
export function CardHeader({
  title,
  sub,
  actions,
  icon,
  className,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2', className)}>
      {/* Wide buttons go below the title on a phone instead of squeezing it */}
      <div className="flex min-w-36 flex-1 items-start gap-2">
        {icon && <div className="mt-0.5 text-ink-3">{icon}</div>}
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold text-ink truncate">{title}</div>
          {sub && <div className="text-xs text-ink-3 mt-0.5">{sub}</div>}
        </div>
      </div>
      {actions && <div className="flex max-w-full flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  );
}
export function PageHeader({
  title,
  sub,
  actions,
  crumbs,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  crumbs?: string[];
}) {
  return (
    <div className="page-header mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 max-w-full">
        {crumbs && <div className="mb-1 text-2xs text-ink-3">{crumbs.join(' / ')}</div>}
        <h1 className="text-[21px] font-semibold tracking-tight text-ink">{title}</h1>
        {sub && <div className="mt-0.5 text-sm text-ink-3">{sub}</div>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({
  op,
  label,
  value,
  unit,
  delta,
  deltaTone,
  hint,
  icon,
  className,
  spark,
}: Asks & {
  label: ReactNode;
  value: ReactNode;
  unit?: string;
  delta?: ReactNode;
  deltaTone?: Tone;
  hint?: ReactNode;
  icon?: ReactNode;
  className?: string;
  spark?: ReactNode;
}) {
  const may = useMay();
  if (op && !may(op)) return null;
  return (
    <div className={cn('min-w-0', className)}>
      <div className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-ink-3">
        {icon}
        {label}
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
        <span className="whitespace-nowrap text-[22px] font-semibold tabular-nums text-ink leading-none">{value}</span>
        {unit && <span className="text-xs text-ink-3">{unit}</span>}
        {delta && <Badge tone={deltaTone ?? 'ok'}>{delta}</Badge>}
      </div>
      {hint && <div className="mt-1 text-2xs text-ink-3">{hint}</div>}
      {spark && <div className="mt-2">{spark}</div>}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: ReactNode; count?: number }[];
  className?: string;
}) {
  return (
    <div className={cn('no-bar flex items-center gap-1 overflow-x-auto overflow-y-hidden border-b border-line', className)}>
      {items.map(it => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            'relative flex shrink-0 items-center gap-1.5 whitespace-nowrap px-2 py-2 text-sm transition-colors 2xl:px-3',
            value === it.value ? 'text-ink font-semibold' : 'text-ink-3 hover:text-ink',
          )}
        >
          {it.label}
          {it.count !== undefined && (
            <span
              className={cn(
                'rounded-full px-1.5 text-2xs',
                value === it.value ? 'bg-plum-800 text-white' : 'bg-canvas text-ink-3',
              )}
            >
              {it.count}
            </span>
          )}
          {value === it.value && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-plum-800" />}
        </button>
      ))}
    </div>
  );
}
export function Segmented<T extends string>({
  value,
  onChange,
  items,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: ReactNode }[];
  size?: 'sm' | 'md';
}) {
  return (
    <div className="no-bar inline-flex max-w-full overflow-x-auto rounded-full bg-canvas p-0.5">
      {items.map(it => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={cn(
            'shrink-0 rounded-full transition-all whitespace-nowrap',
            size === 'sm' ? 'px-2.5 py-0.5 text-xs' : 'px-3 py-1 text-sm',
            value === it.value ? 'bg-white text-ink shadow-sm font-medium' : 'text-ink-3 hover:text-ink',
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Progress({
  value,
  tone = 'plum',
  className,
  height = 6,
}: {
  value: number;
  tone?: Tone | 'plum';
  className?: string;
  height?: number;
}) {
  const c: Record<string, string> = {
    ok: 'bg-ok',
    warn: 'bg-warn',
    bad: 'bg-bad',
    info: 'bg-info',
    ai: 'bg-ai',
    neutral: 'bg-ink-4',
    plum: 'bg-plum-700',
    gold: 'bg-gold-400',
    dark: 'bg-ink',
  };
  return (
    <div className={cn('w-full overflow-hidden rounded-full bg-canvas', className)} style={{ height }}>
      <div
        className={cn('h-full rounded-full transition-all', c[tone])}
        style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }}
      />
    </div>
  );
}
export function Avatar({ text, color = '#3F1337', size = 28 }: { text: string; color?: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: color, fontSize: size * 0.36 }}
    >
      {text}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn('flex flex-col gap-1', className)}>
      <span className="text-xs font-medium text-ink-2">{label}</span>
      {children}
      {error ? (
        <span className="text-2xs text-bad">{error}</span>
      ) : hint ? (
        <span className="text-2xs text-ink-3">{hint}</span>
      ) : null}
    </label>
  );
}
const inputCls =
  'h-9 w-full rounded-xl border border-line-2 bg-white px-3 text-sm text-ink placeholder:text-ink-4 focus:border-plum-400 focus:outline-none focus:ring-2 focus:ring-plum-100 disabled:bg-canvas';
export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input {...rest} className={cn(inputCls, className)} />;
}
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cn(inputCls, 'pe-8', className)}>
      {children}
    </select>
  );
}
export function Textarea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cn(inputCls, 'h-auto py-2', className)} />;
}
/** A hidden figure arrives as NaN and has no text. */
const shown = (n: number | '') => (n === '' || Number.isNaN(n) ? '' : String(n));
/**
 * A box for a number in Arabic or Latin digits. The text stays as it is typed. When it cannot be read, the box turns red, the form
 * has no number from it, and `useAct` records nothing until it is put right. A `whole` box takes no part of a carton or a day, only
 * a `signed` one goes below zero, and `most` is the end of a percentage.
 */
export function NumberInput({
  value,
  onValue,
  whole,
  signed,
  most,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: number | '';
  onValue: (n: number | '') => void;
  whole?: boolean;
  signed?: boolean;
  most?: number;
}) {
  const read = (x: string) => readNumber(x, { whole, signed, most }),
    [text, setText] = useState(() => shown(value)),
    typed = read(text),
    odd = typed === undefined;
  useEffect(() => {
    // The form has another number than the one in the box. For many forms an empty box and a zero are the same
    if ((value || 0) !== (typed || 0)) setText(shown(value));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input
      inputMode={whole ? 'numeric' : 'decimal'}
      {...rest}
      {...(odd
        ? { [UNREAD]: '', 'aria-invalid': true, title: `${whole ? 'عدد صحيح' : 'رقم'}${most ? ` حتى ${most}` : ' بلا حروف'}` }
        : {})}
      value={text}
      onChange={e => {
        setText(e.target.value);
        onValue(read(e.target.value) ?? '');
      }}
      className={cn(inputCls, 'tabular-nums', className, odd && '!border-bad !ring-2 !ring-bad/20')}
      dir="ltr"
      style={{ textAlign: 'right' }}
    />
  );
}
export function SearchInput({
  value,
  onChange,
  placeholder = 'بحث...',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-2.5 h-4 w-4 text-ink-4" />
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn(inputCls, 'h-8 rounded-full ps-8')}
      />
    </div>
  );
}

/** Open windows, the last one on top. Escape closes only that one, so the form under it keeps what was typed. */
const layers: object[] = [];
function useEscape(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const me = {},
      h = (e: KeyboardEvent) => e.key === 'Escape' && layers.at(-1) === me && close.current();
    layers.push(me);
    window.addEventListener('keydown', h);
    return () => {
      layers.splice(layers.indexOf(me), 1);
      window.removeEventListener('keydown', h);
    };
  }, [open]);
}
/** Tells a screen reader that a window opened, and its name. */
const dialog = (title: ReactNode, id: string) => ({
  role: 'dialog',
  'aria-modal': true,
  'aria-labelledby': title ? id : undefined,
});

export function Modal({
  open,
  onClose,
  title,
  sub,
  children,
  footer,
  width = 560,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const name = useId();
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="overlay fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="no-print absolute inset-0 bg-plum-900/30 backdrop-blur-[3px]" onClick={onClose} />
      <div
        {...dialog(title, name)}
        className="overlay-panel relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl bg-white shadow-pop animate-fadeUp"
        style={{ maxWidth: width }}
      >
        {title && (
          <div className="no-print flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <div id={name} className="text-base font-semibold">
                {title}
              </div>
              {sub && <div className="mt-0.5 text-xs text-ink-3">{sub}</div>}
            </div>
            <IconButton label="إغلاق" onClick={onClose}>
              <X className="h-4 w-4" />
            </IconButton>
          </div>
        )}
        {/* A long form scrolls between its title and its buttons */}
        <div className="min-h-0 overflow-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="no-print flex shrink-0 items-center justify-end gap-2 border-t border-line bg-canvas/60 px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
export function Drawer({
  open,
  onClose,
  title,
  sub,
  children,
  width = 560,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  width?: number;
  footer?: ReactNode;
}) {
  const name = useId();
  useEscape(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="overlay fixed inset-0 z-40">
      <div className="no-print absolute inset-0 bg-plum-900/20" onClick={onClose} />
      <div
        {...dialog(title, name)}
        className="overlay-panel absolute inset-y-0 end-0 flex w-full flex-col bg-white shadow-pop animate-fadeUp"
        style={{ maxWidth: width }}
      >
        <div className="no-print flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div id={name} className="text-base font-semibold truncate">
              {title}
            </div>
            {sub && <div className="mt-0.5 text-xs text-ink-3">{sub}</div>}
          </div>
          <IconButton label="إغلاق" onClick={onClose}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
        {/* An iPhone draws its line over the foot of an installed app */}
        <div className={cn('flex-1 overflow-auto px-5 pt-4', footer ? 'pb-4' : 'safe-b')}>{children}</div>
        {footer && (
          <div className="no-print flex items-center justify-end gap-2 border-t border-line px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function Empty({
  title = 'لا توجد بيانات',
  sub,
  icon,
  action,
}: {
  title?: string;
  sub?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <div className="mb-2 text-ink-4">{icon ?? <Inbox className="h-8 w-8" />}</div>
      <div className="text-sm font-medium text-ink-2">{title}</div>
      {sub && <div className="mt-1 max-w-md text-xs leading-5 text-ink-3">{sub}</div>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** Something that is not there, or not any more, with the way to the list it belongs to. */
export function NotThere({ title, sub, list, to }: { title: string; sub?: string; list: string; to: string }) {
  const nav = useNavigate();
  return <Empty title={title} sub={sub} action={<Button onClick={() => nav(to)}>{list}</Button>} />;
}

export interface Column<T> extends Asks {
  key: string;
  header: ReactNode;
  cell: (r: T, i: number) => ReactNode;
  sort?: (r: T) => string | number;
  align?: 'start' | 'end' | 'center';
  width?: number | string;
  className?: string;
  hideSm?: boolean;
  /** Words that go on to a second line where the table is short of room. */
  wrap?: boolean;
}
/** True while the browser prints, so that a table puts every row on paper and not only the page on screen. */
function usePrinting() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const start = () => flushSync(() => setOn(true));
    const end = () => setOn(false);
    window.addEventListener('beforeprint', start);
    window.addEventListener('afterprint', end);
    return () => {
      window.removeEventListener('beforeprint', start);
      window.removeEventListener('afterprint', end);
    };
  }, []);
  return on;
}

/** Closer together on a laptop, where a wide table would otherwise lose its last column. */
const CELL = 'px-2 first:ps-3 last:pe-3 2xl:px-3';
export function DataTable<T>({
  rows,
  columns: all,
  onRow,
  rowTo,
  pageSize = 12,
  search,
  searchPlaceholder,
  toolbar,
  empty,
  rowKey,
  dense,
  rowClass,
  footer,
  initialSort,
}: {
  rows: T[];
  columns: Column<T>[];
  onRow?: (r: T) => void;
  /** The page that a row opens, for those who may open it. */
  rowTo?: (r: T) => string | undefined;
  pageSize?: number;
  search?: (r: T) => string;
  searchPlaceholder?: string;
  toolbar?: ReactNode;
  /** Shown when there are no rows: a sentence, or an <Empty> with more to say. */
  empty?: ReactNode;
  rowKey: (r: T, i: number) => string;
  dense?: boolean;
  rowClass?: (r: T) => string | undefined;
  footer?: ReactNode;
  initialSort?: { key: string; dir: 1 | -1 };
}) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initialSort ?? null);
  const printing = usePrinting(),
    may = useMay(),
    nav = useNavigate(),
    opens = useOpens(),
    columns = all.filter(c => !c.op || may(c.op));
  const press = (r: T) => {
    const to = rowTo?.(r);
    return onRow ? () => onRow(r) : to && opens(to) ? () => nav(to) : undefined;
  };
  const filtered = useMemo(() => {
    let r = rows;
    if (q && search) {
      const qq = q.trim().toLowerCase();
      r = r.filter(x => search(x).toLowerCase().includes(qq));
    }
    if (sort) {
      const col = all.find(c => c.key === sort.key);
      if (col?.sort) {
        const f = col.sort;
        r = [...r].sort((a, b) => {
          const va = f(a),
            vb = f(b);
          return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir;
        });
      }
    }
    return r;
  }, [rows, q, sort, search, all]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const p = printing ? 0 : Math.min(page, pages - 1);
  const view = printing ? filtered : filtered.slice(p * pageSize, p * pageSize + pageSize);
  useEffect(() => setPage(0), [q, rows.length]);
  return (
    <div>
      {(search || toolbar) && (
        <div className="no-print mb-3 flex flex-wrap items-center gap-2">
          {search && <SearchInput value={q} onChange={setQ} placeholder={searchPlaceholder} className="w-full sm:w-64" />}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:justify-end">{toolbar}</div>
        </div>
      )}
      <div className="overflow-hidden rounded-xl border border-line bg-white print:overflow-visible">
        <div className="x-scroll">
          <table className="w-full text-sm">
            <thead className="bg-canvas/70 text-2xs font-medium text-ink-3">
              <tr>
                {columns.map(c => (
                  <th
                    key={c.key}
                    style={{ width: c.width }}
                    className={cn(
                      'whitespace-nowrap py-2 font-medium',
                      CELL,
                      c.align === 'end' ? 'text-left' : c.align === 'center' ? 'text-center' : 'text-right',
                      c.hideSm && 'hidden lg:table-cell',
                    )}
                  >
                    {c.sort && !printing ? (
                      <button
                        className="inline-flex items-center gap-1 hover:text-ink"
                        onClick={() =>
                          setSort(s => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: -1 }))
                        }
                      >
                        {c.header}
                        {sort?.key === c.key ? (
                          sort.dir === 1 ? (
                            <ArrowUp className="no-print h-3 w-3" />
                          ) : (
                            <ArrowDown className="no-print h-3 w-3" />
                          )
                        ) : (
                          <ArrowUpDown className="no-print h-3 w-3 opacity-40 max-2xl:hidden" />
                        )}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.map((r, i) => (
                <tr
                  key={rowKey(r, i)}
                  onClick={press(r)}
                  className={cn(
                    'border-t border-line transition-colors',
                    press(r) && 'cursor-pointer hover:bg-plum-50/40',
                    rowClass?.(r),
                  )}
                >
                  {columns.map(c => (
                    <td
                      key={c.key}
                      className={cn(
                        c.wrap ? 'min-w-28' : 'whitespace-nowrap',
                        CELL,
                        dense ? 'py-1.5' : 'py-2.5',
                        c.align === 'end' ? 'text-left tabular-nums' : c.align === 'center' ? 'text-center' : 'text-right',
                        c.hideSm && 'hidden lg:table-cell',
                        c.className,
                      )}
                    >
                      {c.cell(r, p * pageSize + i)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {footer}
          </table>
        </div>
        {!view.length && (
          <div className="border-t border-line px-3">
            {rows.length ? (
              <Empty
                title="لا توجد نتيجة لهذا البحث"
                action={
                  <Button size="sm" onClick={() => setQ('')}>
                    مسح البحث
                  </Button>
                }
              />
            ) : typeof empty === 'string' ? (
              <Empty title={empty} />
            ) : (
              (empty ?? <Empty />)
            )}
          </div>
        )}
      </div>
      {pages > 1 && (
        <div className="no-print mt-2 flex items-center justify-between text-xs text-ink-3">
          <span>
            {filtered.length.toLocaleString('en-US')} سجل · صفحة {p + 1} من {pages}
          </span>
          <div className="flex gap-1">
            <IconButton label="السابق" disabled={p === 0} onClick={() => setPage(p - 1)}>
              <ChevronRight className="h-4 w-4" />
            </IconButton>
            <IconButton label="التالي" disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>
              <ChevronLeft className="h-4 w-4" />
            </IconButton>
          </div>
        </div>
      )}
    </div>
  );
}

export function KV({ op, k, v, className }: Asks & { k: ReactNode; v: ReactNode; className?: string }) {
  const may = useMay();
  if (op && !may(op)) return null;
  return (
    <div className={cn('flex items-center justify-between gap-3 py-1.5 text-sm', className)}>
      <span className="text-ink-3">{k}</span>
      <span className="text-ink font-medium text-left">{v}</span>
    </div>
  );
}
export function AIBadge({ children = 'المساعد الذكي' }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ai-bg px-2 py-0.5 text-2xs font-semibold text-ai">
      <Sparkles className="h-3 w-3" />
      {children}
    </span>
  );
}
export function Section({
  title,
  children,
  actions,
  className,
}: {
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mt-5', className)}>
      <div className="mb-2 flex items-center justify-between">
        <div className="text-xs font-semibold uppercase tracking-wide text-ink-3">{title}</div>
        {actions}
      </div>
      {children}
    </div>
  );
}

/** Two-letter initials for a company or person, skipping generic words and the definite article. */
export const initials = (name: string) => {
  const w = name
    .split(' ')
    .filter(x => !/^(مصنع|معمل|شركة|مصانع|مكتب|مؤسسة|أسواق|بقالة|تموينات|سوبرماركت|هايبر|مقصف|محطة|صيدلية|مجموعة)$/.test(x));
  const t = (w[0] ?? name).replace(/^ال/, '');
  return t.slice(0, 2);
};
