import { useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useDB } from '../../data/store';
import { Badge, Empty, cn } from '../ui';
import { placeText } from '../visits';
import { TODAY, addDays, dayName, diffDays, fmtDateShort } from '../../lib/dates';
import { dayOf } from '../../lib/day';
import { money0 } from '../../lib/format';
import { HEAT, dueRows, isOpenLead, isWorkday, partyOf } from '../../lib/plan';
import { buyers } from '../../lib/salesOrders';
import { custBalances } from '../../lib/selectors';
import { useRep } from './Frame';
import { Block, Chip, ChipRow, Find, Group, Row } from './parts';
import { finds } from '../../lib/words';

export interface Chosen {
  customerId: string;
  leadId?: string;
}
/** Who it is about. The ones he sees today stand first, because that is mostly where he is. */
export function PickParty({
  leads,
  owing,
  onPick,
}: {
  leads?: boolean;
  /** Those who owe something in front, the ones who are late first. */
  owing?: boolean;
  onPick: (x: Chosen) => void;
}) {
  const db = useDB(),
    rep = useRep(),
    [q, setQ] = useState(''),
    has = finds(q),
    bal = custBalances(db),
    day = dayOf(db, rep),
    now = new Set([...(day.here ? [day.here] : []), ...day.open.map(l => l.v), ...day.over].map(partyOf)),
    late = new Map(dueRows(db).late.map(x => [x.c.id, x.total])),
    all = buyers(db).filter(c => has(`${c.name} ${c.district} ${c.city} ${c.contact} ${c.phone}`)),
    maybe = leads ? db.leads.filter(l => isOpenLead(l) && has(`${l.name} ${l.district} ${l.city} ${l.contact} ${l.phone}`)) : [];
  const customer = (c: (typeof all)[number]) => {
    const b = bal.get(c.id) ?? 0,
      l = late.get(c.id) ?? 0;
    return (
      <Row
        key={c.id}
        title={c.name}
        sub={[placeText(c), c.contact].filter(Boolean).join(' · ')}
        end={b > 0.5 ? money0(b) : undefined}
        endSub={b > 0.5 ? l > 0.5 ? <span className="text-bad">متأخر {money0(l)}</span> : 'عليه' : undefined}
        onClick={() => onPick({ customerId: c.id })}
      />
    );
  };
  const today = q || owing ? [] : all.filter(c => now.has(c.id)),
    debt = (c: (typeof all)[number]) => bal.get(c.id) ?? 0,
    debtors = owing
      ? all
          .filter(c => debt(c) > 0.5)
          .sort(
            (a, b) =>
              Number(now.has(b.id)) - Number(now.has(a.id)) || (late.get(b.id) ?? 0) - (late.get(a.id) ?? 0) || debt(b) - debt(a),
          )
      : [],
    others = all.filter(c => !today.includes(c) && !debtors.includes(c));
  return (
    <div>
      <Find value={q} onChange={setQ} placeholder="اسم العميل أو حيّه أو جواله" />
      {today.length > 0 && (
        <>
          <Group>زيارات اليوم</Group>
          <Block flush className="divide-y divide-line overflow-hidden">
            {today.map(customer)}
          </Block>
        </>
      )}
      {debtors.length > 0 && (
        <>
          <Group>عليهم مبالغ</Group>
          <Block flush className="divide-y divide-line overflow-hidden">
            {debtors.map(customer)}
          </Block>
        </>
      )}
      {others.length > 0 && (
        <>
          <Group>{debtors.length ? 'لا شيء عليهم' : today.length ? 'باقي عملائي' : 'عملائي'}</Group>
          <Block flush className="divide-y divide-line overflow-hidden">
            {others.map(customer)}
          </Block>
        </>
      )}
      {maybe.length > 0 && (
        <>
          <Group>محتملون</Group>
          <Block flush className="divide-y divide-line overflow-hidden">
            {maybe.map(l => (
              <Row
                key={l.id}
                title={l.name}
                sub={[placeText(l), l.contact].filter(Boolean).join(' · ')}
                end={<Badge tone={HEAT[l.heat].tone}>{HEAT[l.heat].label}</Badge>}
                onClick={() => onPick({ customerId: '', leadId: l.id })}
              />
            ))}
          </Block>
        </>
      )}
      {!all.length && !maybe.length && (
        <Empty title={q ? 'لا يوجد عميل بهذا الاسم' : 'لا يوجد عندك عملاء بعد'} sub={q ? undefined : 'أضف عميلاً جديداً من زر +'} />
      )}
    </div>
  );
}

/** The next working days, one press each, and any other day from the calendar. */
export function PickDay({
  value,
  onChange,
  from = 0,
  days = 6,
}: {
  value: string;
  onChange: (d: string) => void;
  /** The first day that is offered: 0 is today. */
  from?: number;
  days?: number;
}) {
  const offer: string[] = [];
  for (let n = from; offer.length < days; n++) {
    const d = addDays(TODAY, n);
    if (isWorkday(d)) offer.push(d);
  }
  const other = !!value && !offer.includes(value),
    name = (d: string) => {
      const n = diffDays(d, TODAY);
      return n === 0 ? 'اليوم' : n === 1 ? 'غداً' : `${dayName(d)} ${Number(d.slice(8))}`;
    };
  return (
    <ChipRow>
      {offer.map(d => (
        <Chip key={d} on={d === value} show={d === value} onClick={() => onChange(d)}>
          {name(d)}
        </Chip>
      ))}
      <label
        className={cn(
          'relative inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium',
          other ? 'bg-plum-800 text-white' : 'border border-line-2 bg-white text-ink-2',
        )}
      >
        <CalendarDays className="h-4 w-4" />
        {other ? `${dayName(value)} ${fmtDateShort(value)}` : 'يوم آخر'}
        <input
          type="date"
          aria-label="يوم آخر"
          min={addDays(TODAY, from)}
          value={value}
          onChange={e => e.target.value && onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full"
        />
      </label>
    </ChipRow>
  );
}
