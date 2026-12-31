import { useNavigate } from 'react-router-dom';
import { Page } from '../../components/my/parts';
import { PickParty } from '../../components/my/pick';
import { useArrive } from '../../components/my/useArrive';

/** He stands in a shop that was not on his list, or not yet: it goes into his day, and he has arrived. */
export default function VisitNow() {
  const nav = useNavigate(),
    { arriveAt, busy } = useArrive();
  return (
    <Page title="زيارة الآن" sub={busy ? 'لحظة...' : 'عند من أنت؟'} parent="/my">
      <div className={busy ? 'pointer-events-none opacity-50' : undefined}>
        <PickParty
          leads
          onPick={async who => {
            const id = await arriveAt(who);
            if (id) nav(`/my/visits/${id}`, { replace: true });
          }}
        />
      </div>
    </Page>
  );
}
