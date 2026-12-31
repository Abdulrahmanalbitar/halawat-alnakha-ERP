import { useState } from 'react';
import { useAct, useDB } from '../../data/store';
import { useRep } from '../../components/my/Frame';
import { Page } from '../../components/my/parts';
import { PickParty, type Chosen } from '../../components/my/pick';
import { useArrive } from '../../components/my/useArrive';
import { TODAY, timeNow } from '../../lib/dates';

/** He stands in a shop that was not on his list, or not yet: it goes into his day, and he has arrived. */
export default function VisitNow() {
  const db = useDB(),
    act = useAct(),
    rep = useRep(),
    { arrive } = useArrive(),
    [busy, setBusy] = useState(false);
  const pick = async ({ customerId, leadId }: Chosen) => {
    if (busy) return;
    setBusy(true);
    const there = db.visits.find(
      v =>
        v.repId === rep.id &&
        v.date === TODAY &&
        (v.status === 'planned' || v.status === 'next') &&
        (leadId ? v.leadId === leadId : v.customerId === customerId && !v.leadId),
    );
    const visit = { customerId, ...(leadId && { leadId }), repId: rep.id, date: TODAY, plannedTime: timeNow() },
      id =
        there?.id ??
        (await act('visitAdd', { visit: { ...visit, kind: 'visit', goal: leadId ? 'open' : 'order', status: 'planned' } }).then(
          r => (r.ok ? r.ref : undefined),
        ));
    if (id) await arrive({ id }, true);
    setBusy(false);
  };
  return (
    <Page title="زيارة الآن" sub={busy ? 'لحظة...' : 'عند من أنت؟'} parent="/my">
      <div className={busy ? 'pointer-events-none opacity-50' : undefined}>
        <PickParty leads onPick={pick} />
      </div>
    </Page>
  );
}
