import {
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronDown, LocateFixed, MapPin, MapPinCheck } from 'lucide-react';
import type { Spot } from '../../data/types';
import { cn } from '../ui';
import { hereNow } from '../../lib/here';
import { normalizeDigits } from '../../lib/num';

const BOX =
  'w-full rounded-2xl border border-line-2 bg-white px-4 outline-none placeholder:text-ink-4 focus:border-plum-400 aria-[invalid=true]:border-bad';
/** One question of a form: its name above it, and under it what is wrong or good to know. */
export const Ask = ({
  label,
  error,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  error?: ReactNode;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <label className={cn('block min-w-0', className)}>
    <span className="mb-1.5 block px-1 text-[13px] font-medium text-ink-2">{label}</span>
    {children}
    {(error || hint) && (
      <span className={cn('mt-1 block px-1 text-[12.5px] leading-5', error ? 'text-bad' : 'text-ink-3')}>{error || hint}</span>
    )}
  </label>
);
/** `digits`: a number that is read from the left, like a phone. */
export function Text({
  value,
  onValue,
  digits,
  bad,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value?: string;
  onValue: (v: string) => void;
  digits?: boolean;
  bad?: boolean;
}) {
  return (
    <input
      autoComplete="off"
      {...(digits && { dir: 'ltr', inputMode: 'tel' as const })}
      {...rest}
      aria-invalid={bad}
      value={value ?? ''}
      onChange={e => onValue(digits ? normalizeDigits(e.target.value) : e.target.value)}
      className={cn(BOX, 'h-12', digits && 'text-right tabular-nums', className)}
    />
  );
}
export const Area = ({
  value,
  onValue,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value?: string;
  onValue: (v: string) => void;
}) => (
  <textarea
    rows={2}
    {...rest}
    value={value ?? ''}
    onChange={e => onValue(e.target.value)}
    className={cn(BOX, 'resize-none py-3 leading-6')}
  />
);
/** The phone's own list of choices. */
export const Choose = ({
  value,
  onValue,
  children,
  ...rest
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> & { value: string; onValue: (v: string) => void }) => (
  <span className="relative block">
    <select {...rest} value={value} onChange={e => onValue(e.target.value)} className={cn(BOX, 'h-12 appearance-none pe-10')}>
      {children}
    </select>
    <ChevronDown className="pointer-events-none absolute end-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-3" />
  </span>
);

/** Takes the place where he stands as the door of the shop. */
export function PinHere({ pinned, onPin, className }: { pinned: boolean; onPin: (s: Spot) => unknown; className?: string }) {
  const [busy, setBusy] = useState(false),
    [lost, setLost] = useState(false),
    Icon = busy ? LocateFixed : pinned ? MapPinCheck : MapPin;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const s = await hereNow();
        setLost(!s);
        if (s) await onPin(s);
        setBusy(false);
      }}
      className={cn(
        'flex w-full items-center gap-3 rounded-[20px] border border-dashed px-4 py-3 text-right active:bg-plum-50',
        pinned ? 'border-ok/40' : 'border-plum-300',
        className,
      )}
    >
      <Icon className={cn('h-6 w-6 shrink-0', busy ? 'animate-pulse text-plum-700' : pinned ? 'text-ok' : 'text-plum-700')} />
      <span>
        <span className="block text-[15px] font-semibold text-plum-800">
          {busy ? 'لحظة...' : pinned ? 'موقع المحل محفوظ' : 'أنا عند المحل، احفظ موقعه'}
        </span>
        <span className={cn('block text-[13px] leading-5', lost ? 'text-bad' : 'text-ink-3')}>
          {lost
            ? 'لم نعرف موقعك. اسمح للمتصفح بالموقع ثم حاول مرة ثانية'
            : pinned
              ? 'إذا انتقل المحل، قف عند بابه واضغط هنا'
              : 'فتفتح لك الخريطة الطريق إلى بابه في المرة القادمة'}
        </span>
      </span>
    </button>
  );
}
