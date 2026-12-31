import { useState } from 'react';
import type { Visit } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { TODAY, timeNow } from '../../lib/dates';
import { hereNow } from '../../lib/here';
import { useRep } from './Frame';

type Where = Pick<Visit, 'customerId' | 'leadId' | 'branchId'>;
/** He is at the door. His place is asked for at this moment only, and without it the visit goes on all the same. */
export function useArrive() {
  const db = useDB(),
    act = useAct(),
    rep = useRep(),
    [busy, setBusy] = useState(false);
  const enter = async (id: string) => {
      const spot = await hereNow();
      return (await act('visitArrive', { id, ...(spot && { spot }) })).ok;
    },
    during = async <T>(work: () => Promise<T>) => {
      setBusy(true);
      const r = await work();
      setBusy(false);
      return r;
    };
  /** At one of the visits of his day. */
  const arrive = (v: Pick<Visit, 'id'>) => during(() => enter(v.id));
  /** In a shop, planned or not: a visit that was not on the list goes into his day first. Answers with the visit. */
  const arriveAt = ({ customerId, leadId, branchId }: Where) =>
    during(async () => {
      const there = db.visits.find(
        v =>
          v.repId === rep.id &&
          v.date === TODAY &&
          (v.status === 'planned' || v.status === 'next') &&
          (leadId ? v.leadId === leadId : v.customerId === customerId && !v.leadId) &&
          (!branchId || v.branchId === branchId),
      );
      if (there) return (await enter(there.id)) ? there.id : undefined;
      const r = await act('visitAdd', {
        visit: {
          ...{ customerId, ...(leadId && { leadId }), ...(branchId && { branchId }) },
          ...{ repId: rep.id, date: TODAY, plannedTime: timeNow(), kind: 'visit', status: 'planned' },
          goal: leadId ? 'open' : branchId ? 'display' : 'order',
        },
      });
      return r.ok && r.ref && (await enter(r.ref)) ? r.ref : undefined;
    });
  return { arrive, arriveAt, busy };
}
