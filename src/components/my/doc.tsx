import { useState, type ReactNode } from 'react';
import { Check, MessageCircle } from 'lucide-react';
import type { OrderLine } from '../../data/types';
import { useDB } from '../../data/store';
import { ProductIcon } from '../brand';
import { cn } from '../ui';
import { arCartons } from '../../lib/ar';
import { whatsapp } from '../../lib/customers';
import { money } from '../../lib/format';
import { freeCartons, totalsOf } from '../../lib/salesOrders';
import { productMap } from '../../lib/selectors';
import { Sheet } from './Frame';
import { Act, Block, Chip, ChipWrap } from './parts';

/** Opens WhatsApp with the words ready: at the customer's own number, or with the question whom to send them to. */
export const Chat = ({
  phone,
  text,
  look = 'soft',
  children = 'واتساب',
  className,
}: {
  phone?: string;
  text: string;
  look?: 'soft' | 'main';
  children?: ReactNode;
  className?: string;
}) => (
  <a
    href={whatsapp(phone ?? '', text) ?? `https://wa.me/?text=${encodeURIComponent(text)}`}
    target="_blank"
    rel="noopener noreferrer"
    className={cn(
      'flex h-[50px] items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-4 text-[15px] font-semibold',
      look === 'main' ? 'bg-ok text-white active:opacity-90' : 'bg-ok-bg text-ok active:bg-ok/20',
      className,
    )}
  >
    <MessageCircle className="h-5 w-5" />
    {children}
  </a>
);

/** Why something came to nothing: one press for the usual reasons, or a few words. */
export function Reasons({
  title,
  sub,
  reasons,
  yes,
  onYes,
  onClose,
}: {
  title: string;
  sub?: string;
  reasons: string[];
  yes: string;
  onYes: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [why, setWhy] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <Sheet
      title={title}
      sub={sub}
      onClose={onClose}
      footer={
        <Act
          look="bad"
          className="w-full"
          disabled={!why.trim()}
          busy={busy}
          onClick={async () => {
            setBusy(true);
            await onYes(why.trim());
            setBusy(false);
          }}
        >
          {yes}
        </Act>
      }
    >
      <ChipWrap>
        {reasons.map(x => (
          <Chip key={x} on={why === x} onClick={() => setWhy(x)}>
            {x}
          </Chip>
        ))}
      </ChipWrap>
      <input
        aria-label="سبب آخر"
        placeholder="سبب آخر"
        value={reasons.includes(why) ? '' : why}
        onChange={e => setWhy(e.target.value)}
        className="mt-3 h-12 w-full rounded-2xl border border-line-2 px-4 outline-none placeholder:text-ink-4 focus:border-plum-400"
      />
    </Sheet>
  );
}

/** On top of a paper that was written a moment ago. */
export const Fresh = ({ title, sub }: { title: ReactNode; sub?: ReactNode }) => (
  <div className="mb-3 flex animate-fadeUp items-center gap-3.5 rounded-[20px] bg-ok px-4 py-3.5 text-white">
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20">
      <Check className="h-6 w-6" strokeWidth={2.6} />
    </span>
    <span className="min-w-0">
      <span className="block text-base font-semibold leading-6">{title}</span>
      {sub && <span className="block text-[13px] leading-5 text-white/85">{sub}</span>}
    </span>
  </div>
);

/** The stages of a paper on its way, the ones behind it filled. */
export const Track = ({ steps, at }: { steps: string[]; at: number }) => (
  <ol className="flex">
    {steps.map((s, i) => (
      <li
        key={s}
        className="relative flex flex-1 flex-col items-center gap-1.5 text-center"
        aria-current={i === at ? 'step' : undefined}
      >
        {i > 0 && (
          <span
            className={cn('absolute end-1/2 top-3 h-[3px] w-full -translate-y-1/2', i <= at ? 'bg-ok' : 'bg-line-2')}
            aria-hidden
          />
        )}
        <span
          className={cn(
            'relative z-[1] flex h-6 w-6 items-center justify-center rounded-full border-[3px] border-white',
            i <= at ? 'bg-ok text-white' : 'bg-line-2',
          )}
        >
          {i <= at && <Check className="h-3 w-3" strokeWidth={4} />}
        </span>
        <span className={cn('text-xs leading-4', i === at ? 'font-semibold text-ink' : i < at ? 'text-ink-2' : 'text-ink-3')}>
          {s}
        </span>
      </li>
    ))}
  </ol>
);

/** What a quote or an order holds, with the total that the customer pays. */
export function Lines({ lines, hint }: { lines: OrderLine[]; hint?: (l: OrderLine, i: number) => ReactNode }) {
  const db = useDB(),
    pm = productMap(db),
    t = totalsOf(lines);
  return (
    <Block flush className="mt-3 overflow-hidden">
      <div className="divide-y divide-line">
        {lines.map((l, i) => {
          const p = pm.get(l.productId),
            free = freeCartons(db, l),
            more = hint?.(l, i);
          return (
            <div key={l.productId} className="flex gap-3 px-4 py-3">
              {p && <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={40} />}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 text-[15px] font-medium leading-6">{p?.name ?? l.productId}</span>
                  <span className="shrink-0 font-semibold tabular-nums leading-6">
                    {money(l.qty * l.price * (1 - (l.discPct ?? 0) / 100))}
                  </span>
                </div>
                <div className="text-[13px] leading-5 text-ink-3">
                  {arCartons(l.qty - free)} × <span className="tabular-nums">{money(l.price)}</span>
                  {free > 0 ? (
                    <span className="text-gold-700"> · و{arCartons(free)} مجاناً</span>
                  ) : (
                    !!l.discPct && <span className="text-gold-700"> · خصم {+l.discPct.toFixed(2)}%</span>
                  )}
                </div>
                {more && <div className="mt-1.5">{more}</div>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="space-y-1 border-t border-line bg-canvas/60 px-4 py-3 text-sm text-ink-2">
        <div className="flex justify-between">
          <span>قبل الضريبة</span>
          <span className="tabular-nums">{money(t.net)}</span>
        </div>
        <div className="flex justify-between">
          <span>الضريبة 15%</span>
          <span className="tabular-nums">{money(t.vat)}</span>
        </div>
        <div className="flex justify-between pt-1 text-[17px] font-semibold text-ink">
          <span>الإجمالي</span>
          <span className="tabular-nums">{money(t.total)} ر.س</span>
        </div>
      </div>
    </Block>
  );
}
