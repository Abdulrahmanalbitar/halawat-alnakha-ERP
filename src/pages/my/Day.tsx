import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  MapPin,
  PackageCheck,
  PhoneCall,
  Route,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { Visit } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Avatar, Badge, cn } from '../../components/ui';
import { KIND_ICON, partyInfo } from '../../components/visits';
import { useRep } from '../../components/my/Frame';
import { InstallOnce } from '../../components/my/Install';
import { Act, BellButton, Block, Fact, Group, Head, MoreButton, Reach, Ring, Row, RowIcon } from '../../components/my/parts';
import { useArrive } from '../../components/my/useArrive';
import { Missed } from './Missed';
import { Propose } from './Propose';
import { arCartons, arDays, arVisits } from '../../lib/ar';
import { TODAY, addDays, dayName, diffDays, fmtDateShort, fmtHijri, timeNow, weekday } from '../../lib/dates';
import { custody, dayFigures, dayOf, nudgesFor, whereIs, type Leg } from '../../lib/day';
import { money0, num, num1 } from '../../lib/format';
import { VISIT_GOAL, VISIT_KIND, dueRows, lastPurchase } from '../../lib/plan';
import { cartonsIn, dealOf, totalsOf } from '../../lib/salesOrders';
import { custBalances, customerMap } from '../../lib/selectors';

const DAYS = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const far = (km?: number) =>
  km === undefined ? '' : km < 0.95 ? `${Math.max(50, Math.round(km * 20) * 50)} م` : `${num1(km)} كم`;

/** His day: where to go now, whom he has seen, and what waits for him. */
export default function Day() {
  const db = useDB(),
    rep = useRep(),
    [params, setParams] = useSearchParams(),
    date = params.get('day') ?? TODAY,
    today = date === TODAY,
    day = dayOf(db, rep, date),
    fig = dayFigures(db, rep.id, date),
    cash = custody(db, rep.id).sum,
    seen = day.over.filter(v => v.status === 'done').length,
    ready = db.orders.filter(o => o.status === 'ready' && o.repId === rep.id),
    nudges = today ? nudgesFor(db, rep) : [],
    [propose, setPropose] = useState(false),
    show = (d: string) => setParams(d === TODAY ? {} : { day: d }, { replace: true }),
    first = day.here ? undefined : day.open[0],
    rest = day.here || !today ? day.open : day.open.slice(1);
  const hello = timeNow() < '12:00' ? 'صباح الخير' : 'مساء الخير';
  return (
    <div>
      <Head className="pb-[74px]">
        <div className="flex items-center gap-3">
          <Avatar text={rep.avatar} color={rep.color} size={44} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-semibold leading-6">
              {hello}، {rep.name.split(' ')[0]}
            </div>
            <div className="truncate text-xs text-white/65">
              {dayName(TODAY)} {fmtDateShort(TODAY)} · {fmtHijri(TODAY)}
            </div>
          </div>
          <BellButton />
          <MoreButton />
        </div>
        <div className="mt-4 flex items-center gap-5">
          <Ring value={day.all ? day.over.length / day.all : 0} size={92} dark>
            <span className="text-[22px] font-semibold tabular-nums leading-6">
              {num(seen)}
              <span className="text-sm font-normal text-white/60">/{num(day.all)}</span>
            </span>
            <span className="text-[11px] text-white/65">زيارات</span>
          </Ring>
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-3 gap-y-2.5">
            <Fact dark label={today ? 'طلبات اليوم' : 'الطلبات'}>
              {fig.orders ? money0(fig.ordered) : '0'}
            </Fact>
            <Fact dark label={today ? 'فواتير اليوم' : 'الفواتير'}>
              {money0(fig.sales)}
            </Fact>
            <Fact dark label={today ? 'حصّلت اليوم' : 'التحصيل'}>
              {money0(fig.collected)}
            </Fact>
            <Fact dark label="نقد معك">
              {money0(cash)}
            </Fact>
          </div>
        </div>
      </Head>
      <div className="relative -mt-[58px] animate-fadeUp px-4 pb-8">
        <Week date={date} onPick={show} />
        {today && day.here && <Here v={day.here} />}
        {today && first && <Next leg={first} />}
        {!day.all && <NoVisits date={date} onPropose={() => setPropose(true)} />}
        {nudges.length > 0 && (
          <Block flush className="mt-3 divide-y divide-line overflow-hidden">
            {nudges.slice(0, 4).map(({ key, ...n }) => (
              <Nudge key={key} {...n} />
            ))}
          </Block>
        )}
        <InstallOnce />
        {today && ready.length > 0 && (
          <>
            <Group>جاهز للتسليم</Group>
            <Block flush className="divide-y divide-line overflow-hidden">
              {ready.map(o => (
                <Ready key={o.id} id={o.id} />
              ))}
            </Block>
          </>
        )}
        {day.all > 0 && (
          <>
            {rest.length > 0 && (
              <>
                <Group action={today && day.open.length > 2 && <Arrange />}>{today ? 'بعدها' : arVisits(rest.length)}</Group>
                <Block flush className="overflow-hidden py-1">
                  {rest.map(l => (
                    <Line key={l.v.id} {...l} />
                  ))}
                </Block>
              </>
            )}
            {day.over.length > 0 && (
              <>
                <Group>{today ? 'انتهت' : `انتهت ${arVisits(day.over.length)}`}</Group>
                <Block flush className="overflow-hidden py-1">
                  {day.over.map(v => (
                    <Line key={v.id} v={v} />
                  ))}
                </Block>
              </>
            )}
            {date >= TODAY && (
              <Act
                op="visitPlan"
                look="plain"
                className="mt-4 w-full"
                icon={<Sparkles className="h-5 w-5 text-ai" />}
                onClick={() => setPropose(true)}
              >
                {today && !day.open.length ? 'أكملت زياراتك، اقترح لي غيرها' : 'اقترح لي زيارات أخرى'}
              </Act>
            )}
          </>
        )}
      </div>
      {propose && <Propose date={date < TODAY ? TODAY : date} onClose={() => setPropose(false)} />}
      {params.has('missed') && <Missed onClose={() => setParams({}, { replace: true })} />}
    </div>
  );
}

/** Yesterday, today and the days to come, each with the number of its visits. */
function Week({ date, onPick }: { date: string; onPick: (d: string) => void }) {
  const db = useDB(),
    rep = useRep();
  return (
    <div className="grid grid-cols-7 rounded-[20px] bg-white p-1.5 shadow-pop">
      {[-1, 0, 1, 2, 3, 4, 5].map(n => {
        const d = addDays(TODAY, n),
          on = d === date,
          many = dayOf(db, rep, d).all;
        return (
          <button
            key={d}
            aria-pressed={on}
            aria-label={`${dayName(d)} ${fmtDateShort(d)}`}
            onClick={() => onPick(d)}
            className={cn(
              'flex flex-col items-center rounded-2xl py-1.5 transition-colors',
              on ? 'bg-plum-800 text-white' : 'active:bg-canvas',
              !on && weekday(d) === 5 && 'opacity-45',
            )}
          >
            <span className={cn('text-[10.5px]', on ? 'text-white/75' : 'text-ink-3')}>{n ? DAYS[weekday(d)] : 'اليوم'}</span>
            <span className="text-[17px] font-semibold tabular-nums leading-6">{Number(d.slice(8))}</span>
            <span
              className={cn(
                'mt-0.5 rounded-full px-1.5 text-[10px] tabular-nums leading-4',
                many ? (on ? 'bg-white/20' : 'bg-plum-50 text-plum-700') : 'invisible',
              )}
            >
              {many}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** What he should know of a customer before he goes in. */
export function PartyFacts({ v, className }: { v: Visit; className?: string }) {
  const db = useDB(),
    c = customerMap(db).get(v.customerId),
    lead = db.leads.find(l => l.id === v.leadId);
  if (lead)
    return (
      <div className={cn('grid grid-cols-2 gap-3', className)}>
        <Fact label="متوقع شهرياً">{lead.monthly ? `${money0(lead.monthly)} ر.س` : 'غير محدد'}</Fact>
        <Fact label="الخطوة القادمة">{lead.action || 'غير محددة'}</Fact>
      </div>
    );
  if (!c) return null;
  const late = dueRows(db).late.find(x => x.c.id === c.id),
    bought = lastPurchase(db).get(c.id);
  return (
    <div className={cn('grid grid-cols-3 gap-3', className)}>
      <Fact label="عليه الآن">{money0(custBalances(db).get(c.id) ?? 0)}</Fact>
      <Fact label="منها متأخر" tone={late ? 'bad' : undefined}>
        {money0(late?.total ?? 0)}
      </Fact>
      <Fact label="آخر شراء">
        {bought ? (diffDays(TODAY, bought) ? `قبل ${arDays(diffDays(TODAY, bought))}` : 'اليوم') : 'لم يشترِ'}
      </Fact>
    </div>
  );
}

const FIELD = (v: Visit) => v.kind === 'visit' || v.kind === 'meeting';
/** The next stop, with everything that takes him there. */
function Next({ leg: { v, km } }: { leg: Leg }) {
  const db = useDB(),
    nav = useNavigate(),
    p = partyInfo(db, v),
    { arrive, busy } = useArrive(),
    Icon = KIND_ICON[v.kind];
  return (
    <Block className="mt-3 border-plum-200">
      <button className="block w-full text-right" onClick={() => nav(`/my/visits/${v.id}`)}>
        <span className="flex items-center justify-between gap-2 text-xs font-medium text-plum-600">
          <span className="flex items-center gap-1.5">
            <Icon className="h-4 w-4" />
            {FIELD(v) ? 'محطتك القادمة' : VISIT_KIND[v.kind]}
          </span>
          <span className="num rounded-full bg-plum-50 px-2.5 py-0.5 text-[13px] font-semibold text-plum-800">
            {v.plannedTime}
          </span>
        </span>
        <span className="mt-1.5 flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-[19px] font-semibold leading-7">{p.name}</span>
            <span className="block text-[13px] leading-5 text-ink-3">{[p.place, far(km)].filter(Boolean).join(' · ')}</span>
          </span>
          <Badge tone={v.goal === 'collect' ? 'gold' : 'plum'} className="mt-1.5 !text-xs">
            {VISIT_GOAL[v.goal]}
          </Badge>
        </span>
      </button>
      <PartyFacts v={v} className="mt-3 rounded-2xl bg-canvas p-3" />
      <div className="mt-3">
        <Reach v={v} />
      </div>
      {FIELD(v) ? (
        <>
          <Act
            op="visitArrive"
            className="mt-2.5 w-full"
            busy={busy}
            icon={<MapPin className="h-5 w-5" />}
            onClick={async () => (await arrive(v)) && nav(`/my/visits/${v.id}`)}
          >
            {busy ? 'لحظة...' : 'وصلت'}
          </Act>
        </>
      ) : (
        <Act className="mt-2.5 w-full" icon={<PhoneCall className="h-5 w-5" />} onClick={() => nav(`/my/visits/${v.id}`)}>
          سجّل ما حدث
        </Act>
      )}
    </Block>
  );
}
/** He is inside: the way back to what he was doing there. */
function Here({ v }: { v: Visit }) {
  const db = useDB(),
    nav = useNavigate(),
    p = partyInfo(db, v);
  return (
    <button
      onClick={() => nav(`/my/visits/${v.id}`)}
      className="mt-3 flex w-full items-center gap-3 rounded-[20px] bg-ok p-4 text-right text-white shadow-pop active:opacity-95"
    >
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15">
        <MapPin className="h-[22px] w-[22px]" />
        <span className="absolute -end-0.5 -top-0.5 h-3 w-3 rounded-full bg-gold-400 ring-2 ring-ok" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-white/80">
          أنت الآن عند العميل، منذ <span className="num">{v.arrived}</span>
        </span>
        <span className="block truncate text-[17px] font-semibold leading-6">{p.name}</span>
      </span>
      <span className="flex items-center gap-0.5 text-sm font-semibold">
        أكمل
        <ChevronLeft className="h-4 w-4" />
      </span>
    </button>
  );
}
function Line({ v, km }: Leg) {
  const db = useDB(),
    nav = useNavigate(),
    p = partyInfo(db, v),
    done = v.status === 'done',
    off = v.status === 'skipped',
    deal = done ? dealOf(db, v) : undefined,
    Icon = KIND_ICON[v.kind];
  return (
    <button
      onClick={() => nav(`/my/visits/${v.id}`)}
      className="group flex w-full items-center gap-3 px-4 text-right active:bg-canvas"
    >
      <span className="num w-10 shrink-0 text-[13px] text-ink-3">{(done && v.checkIn) || v.plannedTime}</span>
      <span className="relative flex w-7 shrink-0 self-stretch">
        <span className="absolute inset-y-0 start-1/2 w-px bg-line-2 group-first:top-1/2 group-last:bottom-1/2" />
        <span
          className={cn(
            'relative m-auto flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-white',
            done ? 'bg-ok text-white' : off ? 'bg-line-2 text-ink-3' : 'bg-plum-100 text-plum-800',
          )}
        >
          {done ? <CheckCircle2 className="h-4 w-4" /> : off ? <XCircle className="h-4 w-4" /> : <Icon className="h-3.5 w-3.5" />}
        </span>
      </span>
      <span className="min-w-0 flex-1 py-3">
        <span className={cn('block truncate text-[15px] font-medium leading-6', off && 'text-ink-3')}>{p.name}</span>
        <span className="block truncate text-[12.5px] leading-5 text-ink-3">
          {done
            ? v.result || VISIT_GOAL[v.goal]
            : off
              ? v.note || 'لم تتم'
              : [VISIT_GOAL[v.goal], far(km), p.place].filter(Boolean).join(' · ')}
        </span>
      </span>
      {deal && (
        <span className="shrink-0 text-left">
          <span className={cn('block text-sm font-semibold tabular-nums', deal.order ? 'text-plum-700' : 'text-ok')}>
            {money0(deal.total)}
          </span>
          <span className="block text-[11px] text-ink-3">{deal.order ? 'طلب' : 'فاتورة'}</span>
        </span>
      )}
      {!done && !off && v.arrived && <Badge tone="warn">بلا نتيجة</Badge>}
      <ChevronLeft className="h-4 w-4 shrink-0 text-ink-4" />
    </button>
  );
}
function Arrange() {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    rep = useRep(),
    [busy, setBusy] = useState(false);
  if (!may('optimiseRoute')) return null;
  return (
    <button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const { hereNow } = await import('../../lib/here'),
          spot = await hereNow(),
          from = spot ? { lat: spot.lat, lon: spot.lon } : whereIs(db, rep);
        await act('optimiseRoute', { repId: rep.id, ...(from && { from }) });
        setBusy(false);
      }}
      className="flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-plum-700 active:bg-plum-50 disabled:opacity-50"
    >
      <Route className="h-4 w-4" />
      {busy ? 'يرتّب...' : 'رتّبها حسب الطريق'}
    </button>
  );
}
function Nudge({ tone, text, sub, to }: { tone: 'bad' | 'warn' | 'info' | 'ok'; text: string; sub?: string; to: string }) {
  const nav = useNavigate();
  return (
    <Row
      icon={
        <RowIcon tone={tone}>
          <AlertTriangle />
        </RowIcon>
      }
      title={text}
      sub={sub}
      onClick={() => nav(to)}
    />
  );
}
function Ready({ id }: { id: string }) {
  const db = useDB(),
    nav = useNavigate(),
    o = db.orders.find(x => x.id === id)!,
    late = diffDays(TODAY, o.deliveryDate);
  return (
    <Row
      icon={
        <RowIcon tone="ok">
          <PackageCheck />
        </RowIcon>
      }
      title={customerMap(db).get(o.customerId)?.name}
      sub={
        <span className={cn(late > 0 && 'text-bad')}>
          {arCartons(cartonsIn(o.lines))} ·{' '}
          {late > 0 ? `متأخر ${arDays(late)}` : late ? fmtDateShort(o.deliveryDate) : 'موعده اليوم'}
        </span>
      }
      end={money0(totalsOf(o.lines).total)}
      onClick={() => nav(`/my/orders/${o.id}`)}
    />
  );
}
function NoVisits({ date, onPropose }: { date: string; onPropose: () => void }) {
  const may = useMay(),
    past = date < TODAY,
    friday = weekday(date) === 5;
  return (
    <Block className="mt-3 text-center">
      <span className="mx-auto mt-2 flex h-14 w-14 items-center justify-center rounded-3xl bg-ai-bg text-ai">
        <Sparkles className="h-6 w-6" />
      </span>
      <div className="mt-3 text-[17px] font-semibold">
        {past
          ? 'لا توجد زيارات مسجلة'
          : friday
            ? 'الجمعة يوم إجازة'
            : `لا توجد زيارات ${date === TODAY ? 'لليوم' : `يوم ${dayName(date)}`}`}
      </div>
      {!past && may('visitPlan') && (
        <>
          <p className="mx-auto mt-1 max-w-[290px] text-sm leading-6 text-ink-3">
            أقترح لك من يحتاج زيارتك: وعود حان موعدها، ومبالغ متأخرة، وعملاء لم تزرهم من مدة.
          </p>
          <Act className="mt-3.5 w-full" onClick={onPropose}>
            اقترح لي زيارات {date === TODAY ? 'اليوم' : dayName(date)}
          </Act>
        </>
      )}
    </Block>
  );
}
