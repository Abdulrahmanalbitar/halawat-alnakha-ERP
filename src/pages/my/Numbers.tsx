import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, CalendarClock, ListTodo } from 'lucide-react';
import type { DB, Rep } from '../../data/types';
import { ACC } from '../../data/engine';
import { useDB, useOpens } from '../../data/store';
import { AreaChart, CAT, Legend, SERIES } from '../../components/charts';
import { Badge, Progress, cn } from '../../components/ui';
import { useRep } from '../../components/my/Frame';
import { Block, Chip, ChipRow, Fact, Head, MoreButton, Ring, Row, RowIcon } from '../../components/my/parts';
import { arVisits } from '../../lib/ar';
import { TODAY, addDays, addMonths, dayName, fmtDate, fmtDateShort, fmtMonth, monthKey } from '../../lib/dates';
import { custody } from '../../lib/day';
import { money, money0, num, pct } from '../../lib/format';
import {
  RATING,
  TASK_STATE,
  commissionBase,
  isWorkday,
  monthCurve,
  monthPlan,
  taskState,
  weekRows,
  weeksOf,
  type PlanWeek,
} from '../../lib/plan';
import { customerMap, firstDay, partyLedger } from '../../lib/selectors';

/** How he stands: against his target, in his visits, and with the money that is his and the money that is not. */
export default function Numbers() {
  const db = useDB(),
    rep = useRep(),
    [params, setParams] = useSearchParams(),
    now = monthKey(TODAY),
    since = monthKey(db.started ?? firstDay(db)),
    months: string[] = [];
  for (let m = now; m >= since && months.length < 12; m = addMonths(m, -1)) months.push(m);
  const month = months.find(m => m === params.get('month')) ?? now,
    running = month === now,
    p = monthPlan(db, month),
    x = p.rows.find(r => r.r.id === rep.id)!,
    weeks = weeksOf(month).filter(w => w.from <= TODAY),
    // On a Friday, the week that has just ended
    week = running ? weeks.at(-1) : undefined,
    curve = monthCurve(db, month, rep.id).filter(d => d.date <= TODAY),
    tasks = db.tasks
      .filter(t => t.status !== 'done' && t.from <= addDays(TODAY, 14))
      .sort((a, b) => a.to.localeCompare(b.to))
      .slice(0, 6);
  return (
    <div>
      <Head className="pb-5">
        <div className="flex items-center justify-between">
          <h1 className="text-[21px] font-semibold">أرقامي</h1>
          <MoreButton />
        </div>
        {months.length > 1 && (
          <ChipRow className="mt-2.5">
            {months.map(m => (
              <Chip
                key={m}
                dark
                on={m === month}
                show={m === month}
                onClick={() => setParams(m === now ? {} : { month: m }, { replace: true })}
              >
                {m === now ? 'هذا الشهر' : fmtMonth(m).replace(` ${now.slice(0, 4)}`, '')}
              </Chip>
            ))}
          </ChipRow>
        )}
        <div className="mt-4 flex items-center gap-5">
          <Ring value={x.pct} size={112} width={10} dark>
            <span className="text-[26px] font-semibold tabular-nums leading-7">{pct(x.pct, 0)}</span>
            <span className="text-[11px] text-white/65">من هدفك</span>
          </Ring>
          <div className="min-w-0">
            <div className="text-xs text-white/65">مبيعاتك في {fmtMonth(month)}</div>
            <div className="text-[27px] font-semibold tabular-nums leading-9">{money0(x.sales)}</div>
            <div className="text-[13px] text-white/75">من {money0(x.target)} ر.س قبل الضريبة</div>
            <Badge tone={RATING[x.rating].tone} className="mt-2 !text-xs">
              {RATING[x.rating].label}
            </Badge>
          </div>
        </div>
        {x.target > 0 && (
          <p className="mt-4 rounded-2xl bg-white/10 px-4 py-2.5 text-sm leading-6">
            {x.left <= 0
              ? `حققت هدفك وزدت عليه ${money0(x.sales - x.target)} ر.س`
              : !running
                ? `نقص عن الهدف ${money0(x.left)} ر.س`
                : p.left > 0
                  ? `باقي ${money0(x.left)} ر.س، يعني ${money0(x.left / p.left)} ر.س في كل يوم عمل`
                  : `باقي ${money0(x.left)} ر.س، وهذا آخر يوم عمل في الشهر`}
          </p>
        )}
      </Head>
      <div className="animate-fadeUp px-4 pb-8 pt-4">
        {week && <ThisWeek week={week} />}
        <div className={cn('grid grid-cols-2 gap-3', week && 'mt-3')}>
          <Tile label="زيارات واتصالات" done={x.contacts} of={x.visitTarget} />
          <Tile label="حسابات جديدة" done={x.newCustomers} of={rep.newAccounts} />
        </div>
        <Commission month={month} />
        {running && <Custody rep={rep} />}
        <Block className="mt-3" title="المبيعات يوماً بيوم">
          <AreaChart
            height={170}
            labels={curve.map(d => fmtDateShort(d.date))}
            series={[
              { name: 'مبيعاتي', values: curve.map(d => d.actual) },
              { name: 'المطلوب', values: curve.map(d => d.pace), dashed: true },
            ]}
            tip={i => (
              <>
                <b>{fmtDate(curve[i].date)}</b>
                <div>مبيعاتي: {money0(curve[i].actual)}</div>
                <div>المطلوب: {money0(curve[i].pace)}</div>
              </>
            )}
          />
          <Legend
            className="mt-2"
            items={[
              { label: 'مبيعاتي', color: SERIES },
              { label: 'المطلوب حتى التاريخ', color: CAT[1] },
            ]}
          />
        </Block>
        <Weeks weeks={weeks.filter(w => w !== week)} running={running} />
        {running && tasks.length > 0 && (
          <Block flush className="mt-3 overflow-hidden" title="مهام خطة المبيعات">
            <div className="divide-y divide-line">
              {tasks.map(t => {
                const s = TASK_STATE[taskState(t)];
                return (
                  <div key={t.id} className="flex items-start gap-3 px-4 py-3">
                    <ListTodo className="mt-0.5 h-5 w-5 shrink-0 text-ink-4" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium leading-6">{t.title}</div>
                      <div className="text-[12.5px] leading-5 text-ink-3">
                        {[t.repeat, `حتى ${fmtDateShort(t.to)}`].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                );
              })}
            </div>
          </Block>
        )}
      </div>
    </div>
  );
}

const Tile = ({ label, done, of }: { label: string; done: number; of: number }) => (
  <Block>
    <div className="text-xs text-ink-3">{label}</div>
    <div className="mt-1 text-[22px] font-semibold tabular-nums leading-7">
      {num(done)}
      {of > 0 && <span className="text-sm font-normal text-ink-3"> من {num(of)}</span>}
    </div>
    {of > 0 && <Progress className="mt-2" value={done / of} tone={done >= of ? 'ok' : 'plum'} />}
  </Block>
);

/** The days of a week, each with the visits that were made out of those that were on its list. */
function ThisWeek({ week }: { week: PlanWeek }) {
  const db = useDB(),
    rep = useRep(),
    nav = useNavigate(),
    x = weekRows(db, week).find(r => r.r.id === rep.id)!,
    days: { date: string; done: number; all: number }[] = [];
  for (let d = week.from; d <= week.to; d = addDays(d, 1)) {
    if (!isWorkday(d)) continue;
    const list = db.visits.filter(v => v.repId === rep.id && v.date === d && v.status !== 'skipped');
    days.push({ date: d, done: list.filter(v => v.status === 'done').length, all: list.length });
  }
  const most = Math.max(1, ...days.map(d => d.all));
  return (
    <Block
      title={week.to < TODAY ? 'الأسبوع الماضي' : 'هذا الأسبوع'}
      action={<Badge tone={RATING[x.rating].tone}>{RATING[x.rating].label}</Badge>}
    >
      <div className="grid grid-cols-2 gap-3">
        <Fact label="المبيعات">
          {money0(x.sales)}
          <span className="text-[13px] font-normal text-ink-3"> من {money0(x.target)}</span>
        </Fact>
        <Fact label="زيارات واتصالات">
          {num(x.contacts)}
          <span className="text-[13px] font-normal text-ink-3"> من {num(x.visitTarget)}</span>
        </Fact>
      </div>
      <div className="mt-4 flex items-end gap-2">
        {days.map(({ date, done, all }) => (
          <button
            key={date}
            aria-label={`${dayName(date)}: ${arVisits(done)} من ${all}`}
            onClick={() => nav(date === TODAY ? '/my' : `/my?day=${date}`)}
            className="flex min-w-0 flex-1 flex-col items-center"
          >
            <span className="text-xs font-semibold tabular-nums text-ink-2">
              {done}
              {all > done && <span className="font-normal text-ink-4">/{all}</span>}
            </span>
            <span className="mt-1 flex h-[72px] w-full max-w-[34px] items-end">
              <span
                className="relative w-full overflow-hidden rounded-t-[5px] bg-plum-100"
                style={{ height: `${all ? Math.max(8, (all / most) * 100) : 3}%` }}
              >
                <span
                  className="absolute inset-x-0 bottom-0 bg-plum-700"
                  style={{ height: `${all ? (done / all) * 100 : 0}%` }}
                />
              </span>
            </span>
            <span
              className={cn(
                'mt-1.5 truncate rounded-full px-1.5 text-[11px] leading-5',
                date === TODAY ? 'bg-plum-800 text-white' : 'text-ink-3',
              )}
            >
              {dayName(date).replace(/^ال/, '')}
            </span>
          </button>
        ))}
      </div>
    </Block>
  );
}

/** How the weekly review saw the other weeks of the month. */
function Weeks({ weeks, running }: { weeks: PlanWeek[]; running: boolean }) {
  const db = useDB(),
    rep = useRep();
  if (!weeks.length) return null;
  return (
    <Block flush className="mt-3 overflow-hidden" title={running ? 'الأسابيع السابقة' : 'أسابيع الشهر'}>
      <div className="divide-y divide-line">
        {[...weeks].reverse().map(w => {
          const x = weekRows(db, w).find(r => r.r.id === rep.id)!;
          return (
            <Row
              key={w.key}
              title={`${fmtDateShort(w.from)} - ${fmtDateShort(w.to)}`}
              sub={`${num(x.contacts)} من ${num(x.visitTarget)} زيارة واتصالاً`}
              end={money0(x.sales)}
              endSub={<Badge tone={RATING[x.rating].tone}>{RATING[x.rating].label}</Badge>}
            />
          );
        })}
      </div>
    </Block>
  );
}

/** What he earns on the month. Once the office has approved it, the figure of the approval stands. */
function Commission({ month }: { month: string }) {
  const db = useDB(),
    rep = useRep(),
    x = monthPlan(db, month).rows.find(r => r.r.id === rep.id)!,
    run = db.commissions.find(c => c.month === month),
    line = run?.lines.find(l => l.repId === rep.id),
    share = line?.pct ?? rep.commissionPct,
    amount = line?.commission ?? (run ? 0 : x.commission);
  if (!share && !amount) return null;
  return (
    <Block className="mt-3">
      <div className="flex items-start justify-between gap-3">
        <Fact label="عمولتي">
          <span className="text-[22px]">{money(amount)}</span> <span className="text-sm font-normal text-ink-3">ر.س</span>
        </Fact>
        <Badge tone={run ? (run.status === 'paid' ? 'ok' : 'info') : 'gold'}>
          {run
            ? run.status === 'paid'
              ? 'صُرفت'
              : 'معتمدة، بانتظار الصرف'
            : month === monthKey(TODAY)
              ? 'حتى اليوم'
              : 'بانتظار الاعتماد'}
        </Badge>
      </div>
      <p className="mt-1 text-[13px] leading-5 text-ink-3">
        {share}% من {(run?.base ?? db.plan.commissionBase) === 'sales' ? 'مبيعاتك قبل الضريبة' : 'ما حصّلته بدون الضريبة'} (
        {money0(line?.amount ?? commissionBase(db, x))} ر.س)
      </p>
    </Block>
  );
}

/** Whom a paper of his cash is from. */
function payer(db: DB, ref = '') {
  const v = db.vouchers.find(x => x.id === ref),
    i = db.invoices.find(x => x.id === ref);
  return v?.partyType === 'customer' ? v.partyName : i ? customerMap(db).get(i.customerId)?.name : undefined;
}
/** Money of the company that he carries, back to the last time his hands were empty. */
function Custody({ rep }: { rep: Rep }) {
  const db = useDB(),
    nav = useNavigate(),
    opens = useOpens(),
    { sum, since } = custody(db, rep.id);
  if (!since) return null;
  const all = partyLedger(db, rep.id, [ACC.repCash]),
    rows = all.slice(all.findLastIndex(r => r.balance < 0.01) + 1).reverse();
  return (
    <Block
      flush
      className="mt-3 overflow-hidden"
      title="نقد معي للشركة"
      action={<span className="text-[17px] font-semibold tabular-nums">{money(sum)} ر.س</span>}
    >
      <p className="px-4 pb-2 text-[13px] leading-5 text-ink-3">
        منذ {fmtDateShort(since)}. عند تسليمه للمكتب يصدر لك سند، ويرجع الرصيد إلى صفر.
      </p>
      <div className="divide-y divide-line border-t border-line">
        {rows.slice(0, 8).map(({ ref = '', ...r }) => {
          const who = payer(db, ref),
            to = ref.startsWith('RV-') ? `/my/receipts/${ref}` : `/sales/invoices/${ref}`;
          return (
            <Row
              key={r.jeId}
              icon={<RowIcon tone={r.debit ? 'ok' : 'neutral'}>{r.debit ? <Banknote /> : <CalendarClock />}</RowIcon>}
              title={who ?? (r.credit ? 'سلّمت للمكتب' : 'نقد')}
              sub={[fmtDateShort(r.date), ref].filter(Boolean).join(' · ')}
              end={r.debit ? money(r.debit) : <span className="text-ink-3">-{money(r.credit)}</span>}
              onClick={who && opens(to) ? () => nav(to) : undefined}
            />
          );
        })}
      </div>
    </Block>
  );
}
