import { useNavigate } from 'react-router-dom';
import { Target } from 'lucide-react';
import { useDB } from '../../data/store';
import { Avatar, Badge, Button, Card, CardHeader, Progress, PageLink } from '../../components/ui';
import { RATING, followUps, monthPlan } from '../../lib/plan';
import { paceTone } from '../distribution/plan/Overview';
import { TODAY, fmtDateShort, fmtMonth, monthKey } from '../../lib/dates';
import { money0, num, pct } from '../../lib/format';

/** How the month stands against the sales plan, for the team and for each rep. */
export function PlanCard({ className }: { className?: string }) {
  const db = useDB(),
    nav = useNavigate(),
    p = monthPlan(db, monthKey(TODAY)),
    goal = Math.max(db.plan.goal, 0) || p.target,
    done = goal ? p.sales / goal : 0,
    visits = db.visits.filter(v => v.date === TODAY),
    follow = followUps(db).filter(v => v.nextDate! <= TODAY).length;
  if (!db.reps.length) return null;
  return (
    <Card className={className}>
      <CardHeader
        icon={<Target className="h-4 w-4" />}
        title={`خطة المبيعات · ${fmtMonth(p.month)}`}
        sub={
          p.begin > p.from ? `بدأ العمل على النظام في ${fmtDateShort(p.begin)}` : `مضى ${num(p.gone)} من ${num(p.days)} يوم عمل`
        }
        actions={
          <Button op="distribution.view" size="sm" variant="soft" onClick={() => nav('/distribution/plan')}>
            خطة المبيعات
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tabular-nums">{money0(p.sales)}</span>
            <span className="text-xs text-ink-3">من هدف {money0(goal)} ر.س</span>
          </div>
          <div className="relative mt-2.5">
            <Progress height={9} value={done} tone={paceTone(done, p.pace)} />
            {p.pace < 1 && (
              <span
                className="absolute -inset-y-1 w-0.5 rounded bg-ink"
                style={{ insetInlineStart: `${p.pace * 100}%` }}
                title={`المفترض اليوم ${pct(p.pace, 0)}`}
              />
            )}
          </div>
          <div className="mt-1.5 flex justify-between text-2xs text-ink-3">
            <span>المحقق {pct(done, 0)}</span>
            <span>المفترض اليوم {pct(p.pace, 0)}</span>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[
              ['توقع نهاية الشهر', money0(p.forecast)],
              ['حسابات جديدة', `${num(p.newCustomers)} من ${num(p.newTarget)}`],
              [
                'زيارات اليوم',
                visits.length ? `${num(visits.filter(v => v.status === 'done').length)} من ${num(visits.length)}` : 'لا يوجد',
              ],
              ['متابعات موعدها حلّ', num(follow)],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="text-2xs text-ink-3">{k}</div>
                <div className="mt-0.5 font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="divide-y divide-line">
          {[...p.rows]
            .sort((a, b) => b.pct - a.pct)
            .slice(0, 5)
            .map(x => (
              <PageLink
                key={x.r.id}
                to="/distribution/plan"
                className="flex w-full items-center gap-2.5 py-2 text-right first:pt-0 last:pb-0"
                look="hover:bg-canvas/60"
              >
                <Avatar text={x.r.avatar} color={x.r.color} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium">{x.r.name}</span>
                    <span className="shrink-0 text-xs text-ink-3 tabular-nums">
                      <b className="font-semibold text-ink">{money0(x.sales)}</b> / {money0(x.target)}
                    </span>
                  </div>
                  <Progress className="mt-1.5" height={5} value={x.pct} tone={paceTone(x.pct, p.pace)} />
                </div>
                <Badge tone={RATING[x.rating].tone} className="w-[76px] justify-center">
                  {RATING[x.rating].label}
                </Badge>
              </PageLink>
            ))}
        </div>
      </div>
    </Card>
  );
}
