import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flag, TrendingUp } from 'lucide-react';
import { useDB } from '../../../data/store';
import { Avatar, Badge, Card, CardHeader, Empty, Progress, Select, Stat, cn, type Tone } from '../../../components/ui';
import { AreaChart, CAT, Legend, SERIES } from '../../../components/charts';
import { CsvButton } from '../../../components/common';
import { RATING, monthCurve, monthPlan, type RepMonth } from '../../../lib/plan';
import { TODAY, fmtDate, fmtDateShort, monthKey } from '../../../lib/dates';
import { compact, money0, num, pct } from '../../../lib/format';
import { arDays } from '../../../lib/ar';

/** Colour of a progress bar: how the figure stands against where it should be by today. */
export const paceTone = (done: number, pace: number): Tone => (done >= pace ? 'ok' : done >= pace * 0.75 ? 'gold' : 'bad');

export function Overview({ month }: { month: string }) {
  const db = useDB(),
    nav = useNavigate(),
    p = monthPlan(db, month),
    running = month === monthKey(TODAY),
    left = p.left;
  const [rep, setRep] = useState('');
  const curve = monthCurve(db, month, rep || undefined),
    shown = running ? curve.filter(x => x.date <= TODAY) : curve,
    goal = Math.max(db.plan.goal, 0) || p.target;
  if (!db.reps.length)
    return (
      <Card>
        <Empty title="لا يوجد مناديب بعد" sub="أضف المناديب وأهدافهم من تبويب توزيع الأهداف" />
      </Card>
    );
  return (
    <div className="space-y-4">
      <Card className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="الهدف العام" value={compact(goal)} unit="ر.س" hint={`أهداف المناديب ${compact(p.target)}`} />
        <Stat label="المبيعات" value={compact(p.sales)} unit="ر.س" hint={`${pct(goal ? p.sales / goal : 0, 0)} من الهدف العام`} />
        <Stat label="المحصّل" value={compact(p.collected)} unit="ر.س" hint="نقد ومدى وسندات قبض" />
        <Stat
          label="المتابعات"
          value={num(p.contacts)}
          hint={`من ${num(p.visitTarget)} مستهدفة (${pct(p.visitTarget ? p.contacts / p.visitTarget : 0, 0)})`}
        />
        <Stat label="حسابات جديدة" value={num(p.newCustomers)} hint={`من ${num(p.newTarget)} مستهدفة`} />
        <Stat label="العمولات" value={money0(p.commission)} unit="ر.س" hint={running ? 'حتى اليوم' : 'عن الشهر كاملاً'} />
      </Card>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader
            title="المبيعات المتراكمة مقابل الهدف"
            sub={`المبيعات بعد الخصم وبدون الضريبة · ${fmtDateShort(p.from)} - ${fmtDateShort(running ? TODAY : p.to)}`}
            actions={
              <Select className="no-print !h-8 !w-40" aria-label="المندوب" value={rep} onChange={e => setRep(e.target.value)}>
                <option value="">كل المناديب</option>
                {db.reps.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            }
          />
          <AreaChart
            height={230}
            labels={shown.map(x => fmtDateShort(x.date))}
            series={[
              { name: 'المبيعات', values: shown.map(x => x.actual) },
              { name: 'المطلوب حتى التاريخ', values: shown.map(x => x.pace), dashed: true },
            ]}
            tip={i => (
              <>
                <b>{fmtDate(shown[i].date)}</b>
                <div>المبيعات: {money0(shown[i].actual)}</div>
                <div>المطلوب: {money0(shown[i].pace)}</div>
              </>
            )}
          />
          <Legend
            className="mt-2"
            items={[
              { label: 'المبيعات', color: SERIES, value: money0(shown[shown.length - 1]?.actual ?? 0) },
              { label: 'المطلوب حتى التاريخ', color: CAT[1], value: money0(shown[shown.length - 1]?.pace ?? 0) },
            ]}
          />
        </Card>
        <Card>
          <CardHeader icon={<TrendingUp className="h-4 w-4" />} title={running ? 'توقع نهاية الشهر' : 'نتيجة الشهر'} />
          <div className="text-[28px] font-semibold leading-none tabular-nums">{money0(running ? p.forecast : p.sales)}</div>
          <div className="mt-1.5 text-xs text-ink-3">
            {running
              ? `بمتوسط ${money0(p.gone ? p.sales / p.gone : 0)} ر.س في يوم العمل`
              : `${pct(goal ? p.sales / goal : 0, 0)} من الهدف العام`}
          </div>
          <Progress
            className="mt-4"
            height={8}
            value={goal ? p.sales / goal : 0}
            tone={paceTone(goal ? p.sales / goal : 0, p.pace)}
          />
          <div className="mt-1.5 flex justify-between text-2xs text-ink-3">
            <span>المحقق {pct(goal ? p.sales / goal : 0, 0)}</span>
            <span>المفترض اليوم {pct(p.pace, 0)}</span>
          </div>
          <div className="mt-4 space-y-2 text-sm">
            <Line k="أيام العمل" v={running ? `مضى ${num(p.gone)} من ${num(p.gone + left)}` : arDays(p.days)} />
            {p.begin > p.from && <Line k="بدأ العمل على النظام" v={fmtDate(p.begin)} />}
            <Line k="المتبقي للهدف" v={`${money0(Math.max(0, goal - p.sales))} ر.س`} />
            {running && left > 0 && <Line k="المطلوب يومياً" v={`${money0(Math.max(0, goal - p.sales) / left)} ر.س`} />}
          </div>
        </Card>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between print:break-after-avoid">
          <div className="text-sm font-semibold">أداء المناديب</div>
          <CsvButton
            name={`انجاز-${month}`}
            header={[
              'المندوب',
              'القطاع',
              'الهدف',
              'المبيعات',
              'النسبة',
              'المحصل',
              'المتابعات',
              'حسابات جديدة',
              'العمولة',
              'التقييم',
            ]}
            rows={() =>
              p.rows.map(x => [
                x.r.name,
                x.r.sector,
                x.target,
                x.sales,
                `${Math.round(x.pct * 100)}%`,
                x.collected,
                x.contacts,
                x.newCustomers,
                x.commission,
                RATING[x.rating].label,
              ])
            }
          />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[...p.rows]
            .sort((a, b) => b.pct - a.pct)
            .map((x, i) => (
              <RepCard
                key={x.r.id}
                x={x}
                place={i + 1}
                pace={p.pace}
                left={running ? left : 0}
                onOpen={() => nav('/distribution')}
              />
            ))}
        </div>
      </div>
    </div>
  );
}
const Line = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between border-t border-line pt-2">
    <span className="text-ink-3">{k}</span>
    <b className="font-medium tabular-nums">{v}</b>
  </div>
);
function RepCard({
  x,
  place,
  pace,
  left,
  onOpen,
}: {
  x: RepMonth;
  place: number;
  pace: number;
  left: number;
  onOpen: () => void;
}) {
  const bars = [
    ['المتابعات', x.contacts, x.visitTarget],
    ['حسابات جديدة', x.newCustomers, x.r.newAccounts],
  ] as const;
  return (
    <Card>
      <div className="flex items-center gap-2.5">
        <Avatar text={x.r.avatar} color={x.r.color} size={38} />
        <button className="min-w-0 flex-1 text-right" onClick={onOpen}>
          <div className="truncate text-sm font-semibold">{x.r.name}</div>
          <div className="truncate text-2xs text-ink-3">{x.r.sector}</div>
        </button>
        <Badge tone={RATING[x.rating].tone}>{RATING[x.rating].label}</Badge>
      </div>
      <div className="mt-3 flex items-baseline justify-between">
        <span className="text-lg font-semibold tabular-nums">{money0(x.sales)}</span>
        <span className="text-xs text-ink-3">من {money0(x.target)} ر.س</span>
      </div>
      <div className="relative mt-2">
        <Progress height={8} value={x.pct} tone={paceTone(x.pct, pace)} />
        {pace < 1 && (
          <span
            className="absolute -inset-y-1 w-0.5 rounded bg-ink"
            style={{ insetInlineStart: `${pace * 100}%` }}
            title={`المفترض اليوم ${pct(pace, 0)}`}
          />
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-2xs text-ink-3">
        <span>
          {pct(x.pct, 0)} · المركز {place}
        </span>
        <span>
          {x.left > 0 && left > 0 ? (
            `يحتاج ${money0(x.left / left)} ر.س يومياً`
          ) : x.left > 0 ? (
            `ناقص ${money0(x.left)} ر.س`
          ) : (
            <span className="flex items-center gap-1 text-ok">
              <Flag className="h-3 w-3" />
              حقق هدفه
            </span>
          )}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3">
        {bars.map(([l, v, t]) => (
          <div key={l}>
            <div className={cn('text-sm font-semibold tabular-nums')}>
              {num(v)}
              <span className="text-xs font-normal text-ink-3">/{num(t)}</span>
            </div>
            <div className="text-2xs text-ink-3">{l}</div>
          </div>
        ))}
        <div>
          <div className="text-sm font-semibold tabular-nums">{money0(x.commission)}</div>
          <div className="text-2xs text-ink-3">عمولة {x.r.commissionPct}%</div>
        </div>
      </div>
    </Card>
  );
}
