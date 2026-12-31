import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Gift,
  HandCoins,
  History,
  LocateFixed,
  MapPin,
  MapPinOff,
  Pencil,
  ShoppingCart,
  UserRound,
  XCircle,
} from 'lucide-react';
import type { LeadHeat, LeadStage, ShelfState, Visit as V } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Badge, NotThere, cn } from '../../components/ui';
import { MISSED, QUICK, nextWorkday, partyInfo } from '../../components/visits';
import { Sheet, sheetGone, useBack } from '../../components/my/Frame';
import { Act, Block, Chip, ChipWrap, Group, Page, Reach, Row, RowIcon } from '../../components/my/parts';
import { PickDay } from '../../components/my/pick';
import { useArrive } from '../../components/my/useArrive';
import { PartyFacts } from './Day';
import { arMinutes } from '../../lib/ar';
import { TODAY, dayName, diffDays, fmtDateShort, relDays, timeNow } from '../../lib/dates';
import { doneAt, pointOf } from '../../lib/day';
import { money, money0, num1 } from '../../lib/format';
import { placeLeave, type Leave } from '../../lib/here';
import { sumBy } from '../../lib/num';
import {
  HEAT,
  OPEN_STAGES,
  SHELF,
  STAGE,
  VISIT_GOAL,
  VISIT_KIND,
  dueRows,
  isOpenLead,
  lastContacts,
  partyOf,
  tookOrder,
} from '../../lib/plan';
import { km } from '../../lib/route';
import { QUOTE_STATE, orderBrief, quoteState, totalsOf } from '../../lib/salesOrders';

const isOpen = (v: V) => v.status === 'planned' || v.status === 'next';
const onFoot = (v: V) => v.kind === 'visit' || v.kind === 'meeting';
const mins = (a: string, b: string) =>
  (Number(b.slice(0, 2)) - Number(a.slice(0, 2))) * 60 + Number(b.slice(3, 5)) - Number(a.slice(3, 5));
/** Kilometres between where he pressed "arrived" and the door that was saved, when that is more than the phone can be wrong. */
export function offBy(db: Parameters<typeof pointOf>[0], v: V) {
  const c = db.customers.find(x => x.id === v.customerId);
  if (!v.spot || !c?.pinned || v.branchId) return;
  const way = km(v.spot, c) / 1.32; // as the crow flies
  return way > 0.3 + v.spot.m / 1000 ? way : undefined;
}

/** One visit, from the way there to what came out of it. */
export default function Visit() {
  const db = useDB(),
    { id } = useParams(),
    v = db.visits.find(x => x.id === id);
  if (!v)
    return (
      <Page title="الزيارة" parent="/my">
        <NotThere title="هذه الزيارة غير موجودة" list="رجوع إلى يومي" to="/my" />
      </Page>
    );
  const inside = v.date === TODAY && (isOpen(v) ? !!v.arrived || !onFoot(v) : tookOrder(v) && !v.result);
  return inside ? <Inside v={v} /> : isOpen(v) ? <Before v={v} /> : <After v={v} />;
}

const FileLink = ({ v }: { v: V }) => {
  const nav = useNavigate();
  return (
    <button
      aria-label="ملف العميل"
      onClick={() => nav(v.leadId ? `/my/leads/${v.leadId}` : `/my/customers/${v.customerId}`)}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-plum-800 shadow-card active:bg-plum-50"
    >
      <UserRound className="h-5 w-5" />
    </button>
  );
};

/** What was said the last time, because the customer remembers it. */
function LastTime({ v }: { v: V }) {
  const db = useDB(),
    x = lastContacts(db).get(partyOf(v));
  if (!x || x.id === v.id) return null;
  return (
    <Block
      className="mt-3"
      title={
        <span className="flex items-center gap-2">
          <History className="h-4 w-4 text-ink-3" />
          آخر مرة
        </span>
      }
      action={<span className="text-[13px] text-ink-3">{relDays(diffDays(x.date, TODAY))}</span>}
    >
      <div className="text-[15px] leading-6">{x.result || VISIT_GOAL[x.goal]}</div>
      {x.action && (
        <div className="mt-2 rounded-2xl bg-gold-50 px-3.5 py-2.5 text-sm leading-6 text-gold-700">
          المطلوب بعدها: {x.action}
          {x.nextDate && ` (${fmtDateShort(x.nextDate)})`}
        </div>
      )}
    </Block>
  );
}

// ---------- on the way ----------
function Before({ v }: { v: V }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    p = partyInfo(db, v),
    { arrive, busy } = useArrive(),
    [sheet, setSheet] = useState<'move' | 'off'>(),
    later = v.date > TODAY,
    [leave, setLeave] = useState<Leave>();
  useEffect(() => void placeLeave().then(setLeave), []);
  return (
    <Page
      title={p.name}
      sub={p.place}
      parent="/my"
      action={<FileLink v={v} />}
      footer={
        <>
          {may('visitArrive') && leave === 'ask' && (
            <p className="mb-2 text-center text-xs leading-5 text-ink-3">
              يُحفظ موقعك مرة واحدة عند الضغط على «وصلت»، ولا يتتبعك النظام.
            </p>
          )}
          <Act
            op="visitArrive"
            className="w-full"
            busy={busy}
            icon={<MapPin className="h-5 w-5" />}
            onClick={async () => {
              if (later && !(await act('visitMove', { id: v.id, date: TODAY, plannedTime: timeNow() })).ok) return;
              await arrive(v, true);
            }}
          >
            {busy ? 'لحظة...' : later ? 'أنا عنده الآن' : 'وصلت'}
          </Act>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Act
              op="visitMove"
              look="plain"
              icon={<CalendarClock className="h-5 w-5 text-ink-3" />}
              onClick={() => setSheet('move')}
            >
              انقل الموعد
            </Act>
            <Act op="visitClose" look="plain" icon={<XCircle className="h-5 w-5 text-ink-3" />} onClick={() => setSheet('off')}>
              لم تتم
            </Act>
          </div>
        </>
      }
    >
      <Block>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[15px] font-medium">
            <Clock className="h-4 w-4 text-ink-3" />
            {v.date === TODAY ? 'اليوم' : `${dayName(v.date)} ${fmtDateShort(v.date)}`}
            <span className="num">{v.plannedTime}</span>
          </span>
          <Badge tone={v.goal === 'collect' ? 'gold' : 'plum'} className="!text-xs">
            {VISIT_GOAL[v.goal]}
          </Badge>
        </div>
        <PartyFacts v={v} className="mt-3 rounded-2xl bg-canvas p-3" />
        <div className="mt-3">
          <Reach v={v} />
        </div>
        {p.contact && <div className="mt-3 text-sm text-ink-2">المسؤول: {p.contact}</div>}
        {v.action && <div className="mt-1 text-sm text-ink-2">المطلوب: {v.action}</div>}
      </Block>
      <LastTime v={v} />
      <Dues v={v} />
      {sheet === 'move' && <Move v={v} onClose={() => setSheet(undefined)} />}
      {sheet === 'off' && <NotDone v={v} onClose={() => setSheet(undefined)} />}
    </Page>
  );
}
/** What he owes that is late or due in the next days. */
function Dues({ v, collect }: { v: V; collect?: () => void }) {
  const db = useDB(),
    { late, soon } = dueRows(db),
    rows = [...late, ...soon].filter(x => x.c.id === v.customerId).flatMap(x => x.invoices);
  if (!rows.length) return null;
  return (
    <Block
      flush
      className="mt-3 overflow-hidden"
      title="مستحق عليه"
      action={
        collect && (
          <button onClick={collect} className="h-9 rounded-full bg-ok-bg px-3.5 text-sm font-semibold text-ok">
            حصّل
          </button>
        )
      }
    >
      <div className="divide-y divide-line">
        {rows.slice(0, 5).map(i => {
          const n = diffDays(i.dueDate, TODAY);
          return (
            <Row
              key={i.id}
              title={<span className="num">{i.id}</span>}
              sub={
                <span className={cn(n < 0 && 'text-bad')}>
                  {n < 0 ? `متأخرة ${relDays(n).replace('منذ ', '')}` : `تستحق ${relDays(n)}`}
                </span>
              }
              end={money(i.left)}
            />
          );
        })}
      </div>
    </Block>
  );
}

// ---------- at the customer's ----------
const Tile = ({ icon, label, onClick, look }: { icon: ReactNode; label: string; onClick: () => void; look: string }) => (
  <button
    onClick={onClick}
    className="flex flex-1 flex-col items-center gap-2 rounded-[20px] border border-line bg-white py-3.5 text-sm font-semibold shadow-card active:bg-canvas"
  >
    <span className={cn('flex h-12 w-12 items-center justify-center rounded-2xl [&>svg]:h-6 [&>svg]:w-6', look)}>{icon}</span>
    {label}
  </button>
);
function Inside({ v }: { v: V }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    p = partyInfo(db, v),
    [finish, setFinish] = useState(false),
    // An order takes the customer's name, so a lead gets a quote first
    who = v.leadId ? `lead=${v.leadId}` : `customer=${v.customerId}`,
    away = offBy(db, v),
    since = v.arrived ? Math.max(0, mins(v.arrived, timeNow())) : undefined,
    collect = () => nav(`/my/collect?${who}`);
  return (
    <Page
      title={p.name}
      sub={p.place}
      parent="/my"
      action={<FileLink v={v} />}
      footer={
        <Act
          op="visitClose"
          look="ok"
          className="w-full"
          icon={<CheckCircle2 className="h-5 w-5" />}
          onClick={() => setFinish(true)}
        >
          {onFoot(v) ? 'إنهاء الزيارة' : 'سجّل النتيجة'}
        </Act>
      }
    >
      <div className="flex items-center gap-2.5 rounded-[20px] bg-ok-bg px-4 py-3 text-sm font-medium text-ok">
        <MapPin className="h-5 w-5 shrink-0" />
        {v.arrived ? (
          <span>
            وصلت <span className="num">{v.arrived}</span>
            {since !== undefined && since > 1 && `، قبل ${arMinutes(since)}`}
          </span>
        ) : (
          VISIT_KIND[v.kind]
        )}
        <Badge tone={v.goal === 'collect' ? 'gold' : 'plum'} className="ms-auto !text-xs">
          {VISIT_GOAL[v.goal]}
        </Badge>
      </div>
      {away && (
        <div className="mt-2 flex items-start gap-2.5 rounded-[20px] bg-warn-bg px-4 py-3 text-sm leading-6 text-warn">
          <MapPinOff className="mt-0.5 h-5 w-5 shrink-0" />
          أنت على بعد {num1(away)} كم من موقع المحل المحفوظ. إذا انتقل المحل، احفظ موقعه الجديد من الأسفل.
        </div>
      )}
      <div className="mt-3 flex gap-3">
        {!v.leadId && may('orderSave') && (
          <Tile
            icon={<ShoppingCart />}
            label="طلب"
            look="bg-plum-100 text-plum-800"
            onClick={() => nav(`/my/order?${who}&visit=${v.id}`)}
          />
        )}
        {!v.leadId && may('repCollect') && <Tile icon={<HandCoins />} label="تحصيل" look="bg-ok-bg text-ok" onClick={collect} />}
        {may('quoteSave') && (
          <Tile icon={<FileText />} label="عرض سعر" look="bg-ai-bg text-ai" onClick={() => nav(`/my/order?kind=quote&${who}`)} />
        )}
      </div>
      <Made v={v} />
      {!v.leadId && (
        <Block className="mt-3">
          <PartyFacts v={v} />
        </Block>
      )}
      <Dues v={v} collect={may('repCollect') ? collect : undefined} />
      <LastTime v={v} />
      {v.leadId && <PartyFacts v={v} className="mt-3 rounded-[20px] border border-line bg-white p-4 shadow-card" />}
      {onFoot(v) && p.customer && !v.branchId && v.spot && (away || !p.customer.pinned) && may('customerSave') && (
        <button
          onClick={() => act('customerSave', { id: v.customerId, patch: { lat: v.spot!.lat, lon: v.spot!.lon, pinned: true } })}
          className="mt-3 flex w-full items-center gap-3 rounded-[20px] border border-dashed border-plum-300 px-4 py-3.5 text-right active:bg-plum-50"
        >
          <LocateFixed className="h-6 w-6 shrink-0 text-plum-700" />
          <span>
            <span className="block text-[15px] font-semibold text-plum-800">احفظ موقع المحل هنا</span>
            <span className="block text-[13px] leading-5 text-ink-3">المرة القادمة تفتح لك الخريطة الطريق إلى الباب</span>
          </span>
        </button>
      )}
      {finish && <Finish v={v} onClose={() => setFinish(false)} />}
    </Page>
  );
}
/** What he has written down here so far. */
function Made({ v }: { v: V }) {
  const db = useDB(),
    nav = useNavigate(),
    { orders, quotes, receipts } = doneAt(db, v);
  if (!orders.length && !quotes.length && !receipts.length) return null;
  return (
    <>
      <Group className="!mt-4">في هذه الزيارة</Group>
      <Block flush className="divide-y divide-line overflow-hidden">
        {orders.map(o => (
          <Row
            key={o.id}
            icon={
              <RowIcon>
                <ShoppingCart />
              </RowIcon>
            }
            title={
              <>
                طلب <span className="num">{o.id}</span>
              </>
            }
            sub={orderBrief(o)}
            end={money0(totalsOf(o.lines).total)}
            onClick={() => nav(`/my/orders/${o.id}`)}
          />
        ))}
        {receipts.map(x => (
          <Row
            key={x.id}
            icon={
              <RowIcon tone="ok">
                <HandCoins />
              </RowIcon>
            }
            title={
              <>
                تحصيل <span className="num">{x.id}</span>
              </>
            }
            sub={x.method === 'cash' ? 'نقداً' : x.method === 'mada' ? 'مدى' : 'شيك'}
            end={money0(x.amountSar)}
            onClick={() => nav(`/my/receipts/${x.id}`)}
          />
        ))}
        {quotes.map(q => (
          <Row
            key={q.id}
            icon={
              <RowIcon tone="ai">
                <FileText />
              </RowIcon>
            }
            title={
              <>
                عرض سعر <span className="num">{q.id}</span>
              </>
            }
            sub={QUOTE_STATE[quoteState(db, q)].label}
            end={money0(totalsOf(q.lines).total)}
            onClick={() => nav(`/my/orders/${q.id}`)}
          />
        ))}
      </Block>
    </>
  );
}

// ---------- afterwards ----------
function After({ v }: { v: V }) {
  const db = useDB(),
    p = partyInfo(db, v),
    done = v.status === 'done',
    [more, setMore] = useState(false),
    stay = v.arrived && v.checkIn ? mins(v.arrived, v.checkIn) : 0;
  return (
    <Page title={p.name} sub={p.place} parent="/my" action={<FileLink v={v} />}>
      <Block>
        <div className="flex items-center gap-3">
          <RowIcon tone={done ? 'ok' : 'neutral'}>{done ? <CheckCircle2 /> : <XCircle />}</RowIcon>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold">{done ? VISIT_KIND[v.kind] : 'لم تتم الزيارة'}</div>
            <div className="text-[13px] text-ink-3">
              {dayName(v.date)} {fmtDateShort(v.date)}
              {v.checkIn && (
                <>
                  {' '}
                  · <span className="num">{v.checkIn}</span>
                </>
              )}
              {stay > 1 && ` · بقيت ${arMinutes(stay)}`}
            </div>
          </div>
          <Badge tone="plum" className="!text-xs">
            {VISIT_GOAL[v.goal]}
          </Badge>
        </div>
        {(v.result || v.note) && <p className="mt-3 text-[15px] leading-7">{v.result ?? v.note}</p>}
        {v.samples && (
          <div className="mt-2 flex items-center gap-2 text-sm text-gold-700">
            <Gift className="h-4 w-4" />
            أعطيته عينات
          </div>
        )}
        {v.action && (
          <div className="mt-3 rounded-2xl bg-gold-50 px-3.5 py-2.5 text-sm leading-6 text-gold-700">
            الخطوة القادمة: {v.action}
            {v.nextDate && ` (${dayName(v.nextDate)} ${fmtDateShort(v.nextDate)})`}
          </div>
        )}
        {done && !v.result && v.date === TODAY && tookOrder(v) && (
          <Act
            op="visitClose"
            look="soft"
            className="mt-3 w-full"
            icon={<Pencil className="h-4 w-4" />}
            onClick={() => setMore(true)}
          >
            أضف ما حدث
          </Act>
        )}
      </Block>
      <Made v={v} />
      <Block className="mt-3">
        <Reach v={v} />
      </Block>
      {more && <Finish v={v} onClose={() => setMore(false)} />}
    </Page>
  );
}

// ---------- the forms ----------
const NEXT = ['أتصل به', 'أزوره مرة أخرى', 'أرسل عرض سعر', 'أحصّل الباقي', 'أوصّل عينات', 'أستلم أوراق الحساب'];
const add = (text: string, x: string) => (text.includes(x) ? text : text ? `${text}، ${x}` : x);
/** How it went, in a few presses: the words are ready, and only what is unusual has to be typed. */
function Finish({ v, onClose }: { v: V; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    back = useBack(),
    { orders, receipts } = doneAt(db, v),
    p = partyInfo(db, v),
    lead = p.lead && isOpenLead(p.lead) ? p.lead : undefined;
  const [result, setResult] = useState(() =>
      [
        orders.length && `طلبية بقيمة ${money0(sumBy(orders, o => totalsOf(o.lines).total))} ر.س`,
        receipts.length && `تحصيل ${money0(sumBy(receipts, x => x.amountSar))} ر.س`,
      ]
        .filter(Boolean)
        .join('، '),
    ),
    [samples, setSamples] = useState(false),
    [shelf, setShelf] = useState<ShelfState>(),
    [stage, setStage] = useState<LeadStage>(lead?.stage ?? 'contact'),
    [heat, setHeat] = useState<LeadHeat>(lead?.heat ?? 'warm'),
    [action, setAction] = useState(''),
    [date, setDate] = useState(nextWorkday(7)),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await act('visitClose', {
      id: v.id,
      patch: {
        status: 'done',
        kind: v.kind,
        goal: v.goal,
        result: result.trim(),
        samples: samples || undefined,
        ...(action.trim() && { action: action.trim(), nextDate: date }),
      },
      ...(shelf && p.branch && { shelf }),
      ...(lead && { lead: { stage, heat } }),
    });
    setBusy(false);
    if (!r.ok) return;
    await sheetGone();
    back('/my');
  };
  return (
    <Sheet
      title={onFoot(v) ? 'كيف كانت الزيارة؟' : 'ماذا حدث؟'}
      sub={p.name}
      onClose={onClose}
      footer={
        <Act look="ok" className="w-full" disabled={!result.trim()} busy={busy} onClick={save}>
          {result.trim() ? 'حفظ' : 'اختر النتيجة أو اكتبها'}
        </Act>
      }
    >
      <ChipWrap>
        {QUICK[v.goal].map(x => (
          <Chip key={x} on={result.includes(x)} onClick={() => setResult(add(result, x))}>
            {x}
          </Chip>
        ))}
        <Chip on={samples} onClick={() => setSamples(!samples)}>
          <Gift className="h-4 w-4" />
          أعطيته عينات
        </Chip>
      </ChipWrap>
      <textarea
        rows={2}
        aria-label="ماذا حدث"
        placeholder="اكتب ما حدث إذا لم تجده فوق"
        value={result}
        onChange={e => setResult(e.target.value)}
        className="mt-3 w-full resize-none rounded-2xl border border-line-2 px-4 py-3 leading-7 outline-none placeholder:text-ink-4 focus:border-plum-400"
      />
      {p.branch && (
        <>
          <Group className="!px-0">كيف وجدت الرف؟</Group>
          <ChipWrap>
            {(Object.keys(SHELF) as ShelfState[]).map(k => (
              <Chip key={k} on={shelf === k} onClick={() => setShelf(shelf === k ? undefined : k)}>
                {SHELF[k].label}
              </Chip>
            ))}
          </ChipWrap>
        </>
      )}
      {lead && (
        <>
          <Group className="!px-0">أين وصلتم؟</Group>
          <ChipWrap>
            {OPEN_STAGES.map(k => (
              <Chip key={k} on={stage === k} onClick={() => setStage(k)}>
                {STAGE[k]}
              </Chip>
            ))}
          </ChipWrap>
          <Group className="!px-0">اهتمامه</Group>
          <ChipWrap>
            {(Object.keys(HEAT) as LeadHeat[]).map(k => (
              <Chip key={k} on={heat === k} onClick={() => setHeat(k)}>
                {HEAT[k].label}
              </Chip>
            ))}
          </ChipWrap>
        </>
      )}
      <Group className="!px-0">الخطوة القادمة</Group>
      <ChipWrap>
        <Chip on={!action} onClick={() => setAction('')}>
          لا شيء
        </Chip>
        {NEXT.map(x => (
          <Chip key={x} on={action === x} onClick={() => setAction(x)}>
            {x}
          </Chip>
        ))}
      </ChipWrap>
      {action && (
        <div className="mt-3 rounded-2xl bg-canvas p-4">
          <input
            aria-label="الخطوة القادمة"
            value={action}
            onChange={e => setAction(e.target.value)}
            className="mb-3 h-11 w-full rounded-xl border border-line-2 bg-white px-3 outline-none focus:border-plum-400"
          />
          <PickDay value={date} onChange={setDate} from={1} />
        </div>
      )}
    </Sheet>
  );
}
function Move({ v, onClose }: { v: V; onClose: () => void }) {
  const act = useAct(),
    [date, setDate] = useState(v.date > TODAY ? v.date : nextWorkday(1)),
    [time, setTime] = useState(v.plannedTime),
    [busy, setBusy] = useState(false);
  return (
    <Sheet
      title="متى تزوره؟"
      onClose={onClose}
      footer={
        <Act
          className="w-full"
          busy={busy}
          disabled={date === v.date && time === v.plannedTime}
          onClick={async () => {
            setBusy(true);
            const r = await act('visitMove', { id: v.id, date, plannedTime: time });
            setBusy(false);
            if (r.ok) onClose();
          }}
        >
          انقلها إلى {date === TODAY ? 'اليوم' : `${dayName(date)} ${fmtDateShort(date)}`}
        </Act>
      }
    >
      <PickDay value={date} onChange={setDate} />
      <label className="mt-4 flex items-center justify-between gap-3">
        <span className="text-[15px] font-medium">الساعة</span>
        <input
          type="time"
          value={time}
          onChange={e => e.target.value && setTime(e.target.value)}
          className="h-12 rounded-2xl border border-line-2 bg-white px-4 outline-none focus:border-plum-400"
        />
      </label>
    </Sheet>
  );
}
function NotDone({ v, onClose }: { v: V; onClose: () => void }) {
  const act = useAct(),
    back = useBack(),
    [note, setNote] = useState(''),
    [again, setAgain] = useState(''),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await act('visitClose', { id: v.id, patch: { status: 'skipped', note: note.trim() } });
    if (r.ok && again)
      await act('visitAdd', {
        visit: {
          customerId: v.customerId,
          ...(v.leadId && { leadId: v.leadId }),
          ...(v.branchId && { branchId: v.branchId }),
          repId: v.repId,
          date: again,
          plannedTime: v.plannedTime,
          kind: v.kind,
          goal: v.goal,
          status: 'planned',
        },
      });
    setBusy(false);
    if (!r.ok) return;
    await sheetGone();
    back('/my');
  };
  return (
    <Sheet
      title="لماذا لم تتم؟"
      onClose={onClose}
      footer={
        <Act className="w-full" disabled={!note.trim()} busy={busy} onClick={save}>
          حفظ
        </Act>
      }
    >
      <ChipWrap>
        {MISSED.map(x => (
          <Chip key={x} on={note === x} onClick={() => setNote(x)}>
            {x}
          </Chip>
        ))}
      </ChipWrap>
      <input
        aria-label="سبب آخر"
        placeholder="سبب آخر"
        value={MISSED.includes(note) ? '' : note}
        onChange={e => setNote(e.target.value)}
        className="mt-3 h-12 w-full rounded-2xl border border-line-2 px-4 outline-none placeholder:text-ink-4 focus:border-plum-400"
      />
      <Group className="!px-0" action={again && <Chip onClick={() => setAgain('')}>بلا موعد</Chip>}>
        موعد آخر
      </Group>
      <PickDay value={again} onChange={setAgain} from={1} />
    </Sheet>
  );
}
