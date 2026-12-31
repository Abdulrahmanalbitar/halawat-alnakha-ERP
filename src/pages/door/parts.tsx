import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { CalendarClock, CircleAlert, Eye, EyeOff, ReceiptText, ShieldCheck, Truck } from 'lucide-react';
import { Logo, LogoMark } from '../../components/brand';
import { cn } from '../../components/ui';
import truck from '../../assets/truck.webp';

const SHOWS: [typeof Truck, string, string][] = [
  [Truck, 'الشاحنة وحمولتها', 'من المصنع حتى باب المستودع'],
  [CalendarClock, 'تواريخ الصلاحية', 'لكل دفعة، والأقرب يخرج أولاً'],
  [ReceiptText, 'سند القبض في دقيقة', 'مع قيده ورصيد العميل'],
];

/** The page in front of the system: what is asked for on one side, the company's truck on the other. */
export function Frame({ title, sub, children, foot }: { title: string; sub?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-white lg:grid lg:grid-cols-[minmax(420px,0.8fr)_1fr]">
      <div className="flex w-full flex-col px-5 py-6 max-lg:pt-0 sm:px-10">
        <div className="max-lg:hidden">
          <Logo />
        </div>
        <div className="relative -mx-5 overflow-hidden bg-gradient-to-bl from-plum-600 via-plum-800 to-plum-900 pt-5 sm:-mx-10 lg:hidden">
          <div className="absolute -end-10 -top-16 h-56 w-56 rounded-full bg-lilac-400/20 blur-3xl" />
          <div className="relative flex justify-center">
            <Logo dark />
          </div>
          {/* The picture keeps an empty edge for the shadow, which is cut here */}
          <img src={truck} alt="" width={1333} height={556} className="relative mx-auto -mb-3 mt-1 w-[92%] max-w-[430px]" />
        </div>
        <div className="mx-auto flex w-full max-w-[380px] flex-1 flex-col justify-center py-10 max-lg:justify-start max-lg:py-7">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          {sub && <p className="mt-1.5 text-sm leading-6 text-ink-3">{sub}</p>}
          <div className="mt-6">{children}</div>
        </div>
        <div className="text-center text-2xs text-ink-4">{foot ?? 'نظام إدارة الشركة'}</div>
      </div>
      <div className="relative hidden overflow-hidden bg-gradient-to-bl from-plum-600 via-plum-800 to-plum-900 text-cream lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -start-24 -top-24 h-[420px] w-[420px] rounded-full bg-lilac-400/20 blur-3xl" />
        <div className="absolute -bottom-32 -end-20 h-[420px] w-[420px] rounded-full bg-gold-400/15 blur-3xl" />
        <div className="relative px-12 pt-14">
          <LogoMark size={44} dark />
          <div className="mt-5 max-w-md text-[30px] font-semibold leading-[1.35]">
            كل كرتونة، من المصنع <br />
            حتى رف العميل
          </div>
          <div className="mt-2 text-sm text-lilac-200">استيراد وتوزيع المواد الغذائية</div>
        </div>
        <img src={truck} alt="" width={1333} height={556} className="relative -me-[4.5%] w-[108%] max-w-none self-end" />
        <div className="relative grid grid-cols-3 gap-3 px-12 pb-12">
          {SHOWS.map(([Icon, t, d]) => (
            <div key={t} className="rounded-2xl border border-white/10 bg-white/[0.07] p-3.5 backdrop-blur">
              <Icon className="h-4 w-4 text-gold-300" />
              <div className="mt-2 text-sm font-semibold">{t}</div>
              <div className="mt-0.5 text-2xs leading-4 text-lilac-200/90">{d}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const box =
  'h-12 w-full rounded-xl border border-line-2 bg-white px-3.5 text-[16px] text-ink placeholder:text-ink-4 focus:border-plum-400 focus:outline-none focus:ring-2 focus:ring-plum-100';
/** Large enough for a thumb. Letters of a name or a password are typed from the left, also on an Arabic page. */
export function Line({
  label,
  hint,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-ink-2">{label}</span>
      <input {...rest} className={cn(box, className)} />
      {hint && <span className="mt-1 block text-2xs leading-4 text-ink-3">{hint}</span>}
    </label>
  );
}
export function Password({ label, hint, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  const [shown, setShown] = useState(false),
    Icon = shown ? EyeOff : Eye;
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-ink-2">{label}</span>
      <span className="relative block">
        <input
          {...rest}
          type={shown ? 'text' : 'password'}
          dir="ltr"
          spellCheck={false}
          autoCapitalize="none"
          className={cn(box, 'pl-3.5 pr-12 text-left')}
        />
        <button
          type="button"
          aria-label={shown ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
          onClick={() => setShown(!shown)}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-ink-3 hover:bg-canvas"
        >
          <Icon className="h-[18px] w-[18px]" />
        </button>
      </span>
      {hint && <span className="mt-1 block text-2xs leading-4 text-ink-3">{hint}</span>}
    </label>
  );
}
export const HINT = '10 أحرف على الأقل. ثلاث كلمات لا علاقة بينها أسهل للحفظ وأصعب على التخمين';

/** Sends a form once, shows that it is on its way, and keeps the server's answer on the page until the next try. */
export function useSend() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    send = async (go: () => Promise<unknown>) => {
      if (busy) return;
      setBusy(true);
      setError('');
      try {
        await go();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      setBusy(false);
    };
  return { busy, error, setError, send };
}
export function Form({
  children,
  busy,
  error,
  label,
  disabled,
  onSend,
}: {
  children: ReactNode;
  busy: boolean;
  error?: string;
  label: string;
  disabled?: boolean;
  onSend: () => void;
}) {
  return (
    <form
      className="space-y-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!disabled) onSend();
      }}
    >
      {children}
      {error && <Wrong>{error}</Wrong>}
      <button
        type="submit"
        disabled={busy || disabled}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-plum-800 text-[15px] font-semibold text-white transition-colors hover:bg-plum-700 disabled:opacity-50"
      >
        {busy ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" /> : label}
      </button>
    </form>
  );
}
export const Wrong = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="flex items-start gap-2 rounded-xl bg-bad-bg px-3 py-2.5 text-sm leading-6 text-bad">
    <CircleAlert className="mt-1 h-4 w-4 shrink-0" />
    <span>{children}</span>
  </div>
);
export const Note = ({ children }: { children: ReactNode }) => (
  <div className="flex items-start gap-2 rounded-xl bg-plum-50 px-3 py-2.5 text-xs leading-5 text-plum-700">
    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
    <span>{children}</span>
  </div>
);
