import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Visit } from '../../data/types';
import { useAct } from '../../data/store';
import { hereNow } from '../../lib/here';

/** He is at the door. His place is asked for at this moment only, and without it the visit goes on all the same. */
export function useArrive() {
  const act = useAct(),
    nav = useNavigate(),
    [busy, setBusy] = useState(false);
  const arrive = async (v: Pick<Visit, 'id'>, replace = false) => {
    setBusy(true);
    const spot = await hereNow(),
      r = await act('visitArrive', { id: v.id, ...(spot && { spot }) });
    setBusy(false);
    if (r.ok) nav(`/my/visits/${v.id}`, { replace });
    return r.ok;
  };
  return { arrive, busy };
}
