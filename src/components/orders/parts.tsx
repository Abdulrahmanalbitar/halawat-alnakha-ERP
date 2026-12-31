import { CalendarDays } from 'lucide-react';
import type { SalesOrder } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, cn } from '../ui';
import { arCartons, arDays } from '../../lib/ar';
import { TODAY, dayName, daysFromToday, fmtDateShort, relDays } from '../../lib/dates';
import { ORDER_STATE, STEP, arrival, fillText, isOpen, type Cover } from '../../lib/salesOrders';
import { fmtAt } from '../../lib/shipments';

export const OrderBadge = ({ o }: { o: Pick<SalesOrder, 'status'> }) => (
  <Badge tone={ORDER_STATE[o.status].tone} dot>
    {ORDER_STATE[o.status].label}
  </Badge>
);

/** Whether the goods of an open order are there, in a few words. */
export function FillBadge({ o }: { o: SalesOrder }) {
  const f = fillText(useDB(), o);
  return f && <Badge tone={f.tone}>{f.text}</Badge>;
}

/** Where the cartons of one line come from: the shelves, a truck, or nowhere yet. `day`: when the customer wants them. */
export function CoverHint({ cover, day, className }: { cover: Cover; day: string; className?: string }) {
  const { here, road, missing, old } = cover;
  return (
    <span className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {here > 0 && <Badge tone="ok">{road.length || missing ? `${arCartons(here)} في المستودع` : 'متوفر في المستودع'}</Badge>}
      {road.map(r => (
        <Badge
          key={r.ship.id}
          tone={r.ship.eta > day || r.ship.eta < TODAY ? 'warn' : 'info'}
          className="max-sm:whitespace-normal"
        >
          <span>
            {arCartons(r.qty)} مع الشاحنة <span className="num">{r.ship.id}</span>، {arrival(r.ship.eta)}
            {r.ship.eta > day && ' بعد موعد التسليم'}
          </span>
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
