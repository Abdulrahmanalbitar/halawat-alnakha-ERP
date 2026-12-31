import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAct, useDB } from '../../data/store';
import { Empty } from '../../components/ui';
import { MISSED, partyInfo } from '../../components/visits';
import { Sheet, useRep } from '../../components/my/Frame';
import { Act, Chip } from '../../components/my/parts';
import { TODAY, dayName, fmtDateShort } from '../../lib/dates';
import { missedOf, timesFor } from '../../lib/day';
import { VISIT_GOAL } from '../../lib/plan';

/** Visits of earlier days that nobody closed. Each one is either still to be made or was not made, and that has to be said. */
export function Missed({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    rep = useRep(),
    list = missedOf(db, rep.id),
    [why, setWhy] = useState<string>();
  return (
    <Sheet title="زيارات بلا نتيجة" sub="انقلها إلى اليوم، أو سجّل لماذا لم تتم" onClose={onClose}>
      {!list.length && <Empty title="كل الأيام السابقة مكتملة" />}
      <div className="space-y-2.5">
        {list.map(v => {
          const p = partyInfo(db, v);
          return (
            <div key={v.id} className="rounded-2xl border border-line p-3.5">
              <button className="block w-full text-right" onClick={() => nav(`/my/visits/${v.id}`, { replace: true })}>
                <span className="block truncate text-[15px] font-medium leading-6">{p.name}</span>
                <span className="block text-[12.5px] text-ink-3">
                  {dayName(v.date)} {fmtDateShort(v.date)} · {VISIT_GOAL[v.goal]}
                </span>
              </button>
              {why === v.id ? (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {MISSED.map(note => (
                    <Chip
                      key={note}
                      onClick={async () => {
                        await act('visitClose', { id: v.id, patch: { status: 'skipped', note } });
                        setWhy(undefined);
                      }}
                    >
                      {note}
                    </Chip>
                  ))}
                </div>
              ) : (
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <Act
                    op="visitMove"
                    look="soft"
                    className="!h-11 !text-sm"
                    onClick={() => act('visitMove', { id: v.id, date: TODAY, plannedTime: timesFor(db, rep.id, TODAY, 1)[0] })}
                  >
                    انقلها إلى اليوم
                  </Act>
                  <Act op="visitClose" look="plain" className="!h-11 !text-sm" onClick={() => setWhy(v.id)}>
                    لم تتم
                  </Act>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}
