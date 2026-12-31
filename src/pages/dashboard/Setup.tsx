import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Check, Flag } from 'lucide-react';
import { useSession } from '../../data/remote';
import { useDB } from '../../data/store';
import { Button, Card, Progress, cn } from '../../components/ui';
import { setupSteps } from '../../lib/setup';

/** First steps of a new company. It leaves the dashboard once everything is filled in. */
export function Setup({ className }: { className?: string }) {
  useSession(s => s.people);
  const db = useDB(),
    nav = useNavigate(),
    steps = setupSteps(db),
    done = steps.filter(s => s.done).length,
    next = steps.find(s => !s.done);
  if (!next) return null;
  return (
    <Card className={className}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-plum-50 text-plum-700">
          <Flag className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold">تجهيز النظام</div>
          <div className="text-xs text-ink-3">
            المكتمل {done} من {steps.length}
          </div>
        </div>
        <div className="w-40 max-sm:w-full">
          <Progress value={done / steps.length} height={6} tone="ok" />
        </div>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {steps.map(s => (
          <div
            key={s.key}
            className={cn(
              'flex items-center gap-3 rounded-xl border px-3 py-2.5',
              s === next ? 'border-plum-200 bg-plum-50/60' : 'border-line',
            )}
          >
            <span
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-2xs font-semibold',
                s.done ? 'border-ok bg-ok text-white' : 'border-line-2 bg-white text-ink-3',
              )}
            >
              {s.done ? <Check className="h-3.5 w-3.5" /> : steps.indexOf(s) + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{s.title}</div>
              <div className="text-2xs leading-4 text-ink-3">{s.sub}</div>
            </div>
            {!s.done && (
              <Button size="sm" variant={s === next ? 'primary' : 'outline'} onClick={() => nav(s.to)}>
                {s.cta}
              </Button>
            )}
            {s.done && (
              <button aria-label={`فتح ${s.title}`} className="text-ink-4 hover:text-ink" onClick={() => nav(s.to)}>
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
