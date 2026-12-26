import { Check, History, X } from 'lucide-react';
import { useDB } from '../../data/store';
import { Card, CardHeader, cn } from '../../components/ui';

/** Every suggestion that was approved or dismissed, with who decided and when. */
export function DecisionLog() {
  const db = useDB(),
    done = db.suggestions.filter(s => s.status !== 'pending');
  return (
    <Card>
      <CardHeader title="كل قرار ومن اتخذه" icon={<History className="h-4 w-4" />} />
      {!done.length && (
        <div className="py-10 text-center text-sm text-ink-3">لم يُتخذ قرار بعد. اعتمد أو تجاهل اقتراحاً ليظهر هنا.</div>
      )}
      <div className="divide-y divide-line">
        {done.map(s => {
          const entry = db.audit.find(x => x.ref === s.id),
            ok = s.status === 'approved';
          return (
            <div key={s.id} className="flex items-start gap-3 py-3">
              <span
                className={cn(
                  'mt-0.5 flex h-7 w-7 items-center justify-center rounded-full',
                  ok ? 'bg-ok-bg text-ok' : 'bg-canvas text-ink-3',
                )}
              >
                {ok ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{s.title}</div>
                <div className="text-xs text-ink-3">{s.impact}</div>
              </div>
              <div className="text-left text-2xs text-ink-3">
                {entry?.user}
                <div className="num">{entry?.time.replace('T', ' ').slice(0, 16)}</div>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
