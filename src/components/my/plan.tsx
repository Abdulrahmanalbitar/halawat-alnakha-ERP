import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import type { VisitGoal, VisitKind } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { nextWorkday, partyInfo } from '../visits';
import { TODAY, dayName, fmtDateShort } from '../../lib/dates';
import { timesFor } from '../../lib/day';
import { VISIT_GOAL } from '../../lib/plan';
import { Sheet, sheetGone, useRep } from './Frame';
import { Act, Chip, ChipWrap, Group } from './parts';
import { PickDay } from './pick';
import { useArrive } from './useArrive';

const KINDS: Partial<Record<VisitKind, string>> = { visit: 'زيارة', call: 'اتصال', meeting: 'اجتماع' };
/** Starts a visit here and now, or puts a visit or a call into one of the next days. */
export function PlanVisit({
  who,
  goal: first,
  onClose,
}: {
  who: { customerId: string; leadId?: string; branchId?: string };
  goal?: VisitGoal;
  onClose: () => void;
}) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    rep = useRep(),
    now = useArrive(),
    p = partyInfo(db, who),
    [date, setDate] = useState(nextWorkday(1)),
    [kind, setKind] = useState<VisitKind>('visit'),
    [goal, setGoal] = useState<VisitGoal>(first ?? (who.leadId ? 'open' : who.branchId ? 'display' : 'order')),
    [clock, setClock] = useState(''),
    [busy, setBusy] = useState(false),
    // After the visits that this day has already, until he picks an hour himself
    time = clock || timesFor(db, rep.id, date, 1)[0],
    there = db.visits.filter(v => v.repId === rep.id && v.date === date && v.status !== 'skipped').length;
  const save = async () => {
    setBusy(true);
    const r = await act('visitAdd', {
      visit: {
        customerId: who.customerId,
        ...(who.leadId && { leadId: who.leadId }),
        ...(who.branchId && { branchId: who.branchId }),
        repId: rep.id,
        date,
        plannedTime: time,
        kind,
        goal,
        status: 'planned',
      },
    });
    setBusy(false);
    if (r.ok) onClose();
  };
  return (
    <Sheet
      title="زيارة أو اتصال"
      sub={p.branch ? `${p.name} · ${p.branch.name}` : p.name}
      onClose={onClose}
      footer={
        <Act className="w-full" busy={busy} onClick={save}>
          أضفها إلى {date === TODAY ? 'اليوم' : `${dayName(date)} ${fmtDateShort(date)}`}
        </Act>
      }
    >
      {may('visitArrive') && (
        <Act
          look="soft"
          className="mb-4 w-full"
          icon={<MapPin className="h-5 w-5" />}
          busy={now.busy}
          onClick={async () => {
            const id = await now.arriveAt(who);
            if (!id) return;
            await sheetGone();
            nav(`/my/visits/${id}`);
          }}
        >
          أنا عنده الآن، ابدأ الزيارة
        </Act>
      )}
      <PickDay value={date} onChange={setDate} />
      <div className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[13px] text-ink-3">
          {there ? `في هذا اليوم ${there} ${there > 10 ? 'زيارة' : 'زيارات'}` : 'اليوم فارغ'}
        </span>
        <input
          type="time"
          aria-label="الساعة"
          value={time}
          onChange={e => setClock(e.target.value)}
          className="h-11 rounded-2xl border border-line-2 bg-white px-4 outline-none focus:border-plum-400"
        />
      </div>
      <Group className="!px-0">كيف؟</Group>
      <ChipWrap>
        {(Object.keys(KINDS) as VisitKind[]).map(k => (
          <Chip key={k} on={kind === k} onClick={() => setKind(k)}>
            {KINDS[k]}
          </Chip>
        ))}
      </ChipWrap>
      <Group className="!px-0">لماذا؟</Group>
      <ChipWrap>
        {(Object.keys(VISIT_GOAL) as VisitGoal[])
          .filter(k => (who.leadId ? !['collect', 'display', 'activate'].includes(k) : k !== 'open'))
          .map(k => (
            <Chip key={k} on={goal === k} onClick={() => setGoal(k)}>
              {VISIT_GOAL[k]}
            </Chip>
          ))}
      </ChipWrap>
    </Sheet>
  );
}
