import { CalendarDays } from 'lucide-react';
import type { SalesOrder } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, cn, type Tone } from '../ui';
import { arCartons, arDays } from '../../lib/ar';
import { TODAY, dayName, daysFromToday, fmtDateShort, relDays } from '../../lib/dates';
import { ORDER_STATE, STEP, fillOf, isOpen, type Cover } from '../../lib/salesOrders';
import { fmtAt } from '../../lib/shipments';

export const OrderBadge = ({ o }: { o: Pick<SalesOrder, 'status'> }) => (
  <Badge tone={ORDER_STATE[o.status].tone} dot>
    {ORDER_STATE[o.status].label}
  </Badge>
);

/** When a truck is expected. One that is past its day has no other date until someone writes one. */
export const arrival = (eta: string) => (eta < TODAY ? `كان موعدها ${fmtDateShort(eta)}` : `تصل ${fmtDateShort(eta)}`);

/** Whether the goods of an open order are there, in a few words. */
export function FillBadge({ o }: { o: SalesOrder }) {
  const f = fillOf(useDB(), o);
  if (!f) return null;
  const [tone, text]: [Tone, string] =
    f.state === 'held'
      ? ['ok', 'محجوز في المستودع']
      : f.state === 'stopped'
        ? ['bad', 'دفعة موقوفة، تحتاج تبديلاً']
        : f.state === 'here'
          ? ['ok', 'البضاعة موجودة']
          : f.state === 'road'
            ? [f.late ? 'warn' : 'info', `الباقي مع الشاحنة، ${arrival(f.arrives!)}`]
            : ['bad', `ينقص ${arCartons(f.missing)}`];
  return <Badge tone={tone}>{text}</Badge>;
}

/** Where the cartons of one line come from: the shelves, a truck, or nowhere yet. `day`: when the customer wants them. */
export function CoverHint({ cover, day, className }: { cover: Cover; day: string; className?: string }) {
  const { here, road, missing, old } = cover;
  return (
    <span className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {here > 0 && <Badge tone="ok">{road.length || missing ? `${arCartons(here)} في المستودع` : 'متوفر في المستودع'}</Badge>}
      {road.map(r => (
        <Badge key={r.ship.id} tone={r.ship.eta > day || r.ship.eta < TODAY ? 'warn' : 'info'}>
          {arCartons(r.qty)} مع الشاحنة <span className="num">{r.ship.id}</span>، {arrival(r.ship.eta)}
          {r.ship.eta > day && ' بعد موعد التسليم'}
        </Badge>
      ))}
      {missing > 0 && <Badge tone="bad">ينقص {arCartons(missing)}</Badge>}
      {missing > 0 && old > 0 && (
        <span className="text-2xs text-bad">في المستودع {arCartons(old)} صلاحيتها لا تكفي هذا العميل</span>
      )}
    </span>
  );
}

/** The day an order is promised for. It turns red when that day is behind us and the goods are still here. */
export function DueDate({ o, className }: { o: SalesOrder; className?: string }) {
  const n = daysFromToday(o.deliveryDate),
    open = isOpen(o);
  return (
    <span
      title={dayName(o.deliveryDate)}
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap',
        open && n < 0 ? 'font-semibold text-bad' : open && n === 0 ? 'font-semibold text-gold-700' : 'text-ink-3',
        className,
      )}
    >
      <CalendarDays className="h-3 w-3" />
      {!open ? fmtDateShort(o.deliveryDate) : n < 0 ? `متأخر ${arDays(-n)}` : n < 2 ? relDays(n) : fmtDateShort(o.deliveryDate)}
    </span>
  );
}

const STEP_DOT: Record<string, string> = { back: 'bg-warn', cancelled: 'bg-bad', delivered: 'bg-ok', ready: 'bg-plum-500' };
/** What happened to an order, by whom and when. */
export const OrderSteps = ({ o }: { o: SalesOrder }) => (
  <ol className="space-y-3">
    {[...(o.steps ?? [])].reverse().map((s, i) => (
      <li key={i} className="flex gap-2.5 text-xs">
        <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', STEP_DOT[s.what] ?? 'bg-ink-4')} />
        <span className="min-w-0">
          <span className="font-medium text-ink">{STEP[s.what]}</span>
          {s.note && <span className="block leading-5 text-ink-2">{s.note}</span>}
          <span className="block text-2xs text-ink-3">
            {fmtAt(s.at)} · {s.by}
          </span>
        </span>
      </li>
    ))}
  </ol>
);
