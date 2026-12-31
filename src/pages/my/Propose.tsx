import { useState } from 'react';
import { Check } from 'lucide-react';
import type { Stop } from '../../data/fieldOps';
import { useAct, useDB } from '../../data/store';
import { Badge, Empty, cn } from '../../components/ui';
import { partyInfo } from '../../components/visits';
import { Sheet, useRep } from '../../components/my/Frame';
import { Act } from '../../components/my/parts';
import { arVisits } from '../../lib/ar';
import { TODAY, dayName } from '../../lib/dates';
import { dayLoad, dayOf, ideasFor, inOrder, timesFor } from '../../lib/day';

/** Whom he should see on a day, and why. He takes out whom he does not want, and the rest is put in the order of the road. */
export function Propose({ date, onClose }: { date: string; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    rep = useRep(),
    // The list stays as it was when it opened, also while his choice is written down
    [ideas] = useState(() => ideasFor(db, rep.id, date)),
    [room] = useState(() => Math.max(3, dayLoad(rep) - dayOf(db, rep, date).open.length)),
    [on, setOn] = useState(() => new Set(ideas.slice(0, room).map(x => x.id))),
    [busy, setBusy] = useState(false),
    [all, setAll] = useState(false),
    n = on.size;
  const add = async () => {
    setBusy(true);
    const chosen = inOrder(
        db,
        rep,
        date,
        ideas.filter(x => on.has(x.id)),
      ),
      times = timesFor(db, rep.id, date, n),
      visits = chosen.map(({ customerId, leadId, branchId, goal }, i): Stop => ({
        customerId,
        ...(leadId ? { leadId } : {}),
        ...(branchId ? { branchId } : {}),
        kind: 'visit',
        goal,
        plannedTime: times[i],
      })),
      r = await act('visitPlan', { repId: rep.id, date, visits });
    setBusy(false);
    if (r.ok) onClose();
  };
  return (
    <Sheet
      title={`زيارات مقترحة ${date === TODAY ? 'لليوم' : `ليوم ${dayName(date)}`}`}
      sub={ideas.length ? 'اخترت لك الأهم أولاً. ألغِ من لا يناسبك، وتترتب الباقية حسب الطريق' : undefined}
      onClose={onClose}
      footer={
        ideas.length > 0 && (
          <Act className="w-full" disabled={!n} busy={busy} onClick={add}>
            {n ? `أضف ${arVisits(n, 'of')}` : 'اختر من القائمة'}
          </Act>
        )
      }
    >
      {!ideas.length && <Empty title="كل عملائك عندهم زيارة قريبة" sub="من صفحة العميل تستطيع جدولة زيارة له في أي يوم" />}
      <div className="-mx-5 divide-y divide-line border-y border-line">
        {ideas.slice(0, all ? undefined : room + 6).map(x => {
          const p = partyInfo(db, x),
            yes = on.has(x.id);
          return (
            <button
              key={x.id}
              aria-pressed={yes}
              onClick={() => {
                const next = new Set(on);
                if (yes) next.delete(x.id);
                else next.add(x.id);
                setOn(next);
              }}
              className="flex w-full items-start gap-3 px-5 py-3 text-right active:bg-canvas"
            >
              <span
                className={cn(
                  'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2',
                  yes ? 'border-plum-800 bg-plum-800 text-white' : 'border-line-2',
                )}
              >
                {yes && <Check className="h-4 w-4" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium leading-6">{p.name}</span>
                <span className="block truncate text-[12.5px] leading-5 text-ink-3">{p.place}</span>
                <span className="mt-1 flex flex-wrap gap-1.5">
                  {x.why.slice(0, 3).map(w => (
                    <Badge key={w.text} tone={w.tone} className="max-w-full !whitespace-normal !text-xs">
                      {w.text}
                    </Badge>
                  ))}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {!all && ideas.length > room + 6 && (
        <button className="h-12 w-full text-sm font-medium text-plum-700" onClick={() => setAll(true)}>
          أظهر الباقي ({ideas.length - room - 6})
        </button>
      )}
    </Sheet>
  );
}
