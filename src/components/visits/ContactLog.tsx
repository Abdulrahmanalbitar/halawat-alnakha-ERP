import { Gift } from 'lucide-react';
import type { Visit } from '../../data/types';
import { useDB, useMay } from '../../data/store';
import { VISIT_GOAL, VISIT_KIND } from '../../lib/plan';
import { repMap } from '../../lib/selectors';
import { fmtDateShort } from '../../lib/dates';
import { money0 } from '../../lib/format';
import { PageLink } from '../ui';
import { KIND_ICON, VisitBadge } from '.';

/** The contacts with one customer, branch or lead as a timeline, the newest first. */
export function ContactLog({ visits, limit = 30, empty }: { visits: Visit[]; limit?: number; empty: string }) {
  const db = useDB(),
    may = useMay(),
    rm = repMap(db),
    list = [...visits].sort((a, b) => b.date.localeCompare(a.date) || b.plannedTime.localeCompare(a.plannedTime)).slice(0, limit);
  if (!list.length) return <div className="rounded-xl bg-canvas py-6 text-center text-xs text-ink-3">{empty}</div>;
  return (
    <ol className="space-y-3">
      {list.map(v => {
        const K = KIND_ICON[v.kind];
        return (
          <li key={v.id} className="flex gap-3">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-canvas text-ink-2">
              <K className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium">{VISIT_GOAL[v.goal]}</span>
                <VisitBadge v={v} />
                {v.samples && <Gift className="h-3.5 w-3.5 text-gold-600" aria-label="سلّم عينات" />}
                {v.invoiceId && (
                  <PageLink
                    to={`/sales/invoices/${v.invoiceId}`}
                    className="text-xs font-semibold text-ok"
                    look="hover:underline"
                  >
                    {may('money') ? `${money0(v.amount ?? 0)} ر.س` : 'طلبية جديدة'}
                  </PageLink>
                )}
              </div>
              <div className="text-2xs text-ink-3">
                {VISIT_KIND[v.kind]} · {fmtDateShort(v.date)} · {rm.get(v.repId)?.name ?? '—'}
              </div>
              {(v.result || v.note) && <div className="mt-0.5 text-xs leading-5 text-ink-2">{v.result ?? v.note}</div>}
              {v.action && (
                <div className="text-2xs text-ink-3">
                  القادم: {v.action}
                  {v.nextDate && ` (${fmtDateShort(v.nextDate)})`}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
