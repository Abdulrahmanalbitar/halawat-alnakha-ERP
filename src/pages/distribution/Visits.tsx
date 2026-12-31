import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BellRing,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  ClipboardPen,
  FileText,
  Gift,
  MapPin,
  PackagePlus,
  Phone,
  Receipt,
} from 'lucide-react';
import type { DB, Visit } from '../../data/types';
import { useDB, useMay, useOpens } from '../../data/store';
import { OrderEditor, type OrderInput } from '../../components/orders/OrderEditor';
import {
  Avatar,
  Badge,
  Button,
  Card,
  DataTable,
  Empty,
  IconButton,
  PageHeader,
  Progress,
  Select,
  Stat,
  Tabs,
  cn,
  PageLink,
} from '../../components/ui';
import { CsvButton, PrintButton } from '../../components/common';
import { PrintSheet } from '../../components/print/PrintSheet';
import { Arrived, ContactModal, KIND_ICON, VisitBadge, VisitDeal, partyInfo, type ContactInput } from '../../components/visits';
import { InvoiceEditor } from '../sales/InvoiceEditor';
import {
  PARTY_CLASS,
  VISIT_GOAL,
  VISIT_KIND,
  VISIT_STATE,
  classOf,
  followUps,
  tookOrder,
  visitState,
  weekStart,
  type VisitState,
} from '../../lib/plan';
import { dealOf } from '../../lib/salesOrders';
import { repMap } from '../../lib/selectors';
import { TODAY, addDays, dayName, daysFromToday, fmtDate, fmtDateShort, monthKey, relDays } from '../../lib/dates';
import { money0, num, pct } from '../../lib/format';
import { arVisits } from '../../lib/ar';

type Tab = 'day' | 'follow' | 'log';
const PAPER: Record<Tab, string> = { day: 'جدول الزيارات', follow: 'متابعات تنتظر الرد', log: 'سجل الزيارات' };

export default function Visits() {
  const db = useDB(),
    writes = useMay()('visitAdd'),
    rm = repMap(db),
    [params, setParams] = useSearchParams(),
    tab = (params.get('tab') as Tab) || 'day';
  const [day, setDay] = useState(TODAY),
    [rep, setRep] = useState(params.get('rep') ?? ''),
    [form, setForm] = useState<ContactInput | null>(null),
    [sale, setSale] = useState<Visit | null>(null),
    [order, setOrder] = useState<OrderInput | null>(null);
  useEffect(() => {
    if (!params.get('new')) return;
    if (writes) setForm({ mode: 'log' });
    setParams({}, { replace: true });
  }, [params, setParams, writes]);
  const mine = (v: Visit) => !rep || v.repId === rep;
  const open = followUps(db).filter(mine),
    late = open.filter(v => v.nextDate! < TODAY).length,
    due = open.filter(v => v.nextDate === TODAY).length;
  const week = weekStart(TODAY),
    month = monthKey(TODAY),
    done = db.visits.filter(v => mine(v) && v.status === 'done'),
    thisWeek = done.filter(v => v.date >= week && v.date <= TODAY),
    thisMonth = done.filter(v => monthKey(v.date) === month),
    target = db.reps.filter(r => !rep || r.id === rep).reduce((s, r) => s + r.weeklyVisits, 0),
    today = db.visits.filter(v => mine(v) && v.date === TODAY);
  const actions = { setForm, setSale, setOrder };
  return (
    <div>
      <PageHeader
        crumbs={['التوزيع', 'الزيارات']}
        title="الزيارات والمتابعة"
        sub="جدول كل مندوب، ونتيجة كل زيارة، ومن ينتظر رداً"
        actions={
          <>
            <Select className="!h-8 !w-40" aria-label="المندوب" value={rep} onChange={e => setRep(e.target.value)}>
              <option value="">كل المناديب</option>
              {db.reps.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
            <PrintButton />
            <Button
              op="visitAdd"
              icon={<CalendarPlus className="h-4 w-4" />}
              disabled={!db.reps.length}
              onClick={() => setForm({ mode: 'plan' })}
            >
              جدولة
            </Button>
            <Button
              op="visitAdd"
              variant="primary"
              icon={<ClipboardPen className="h-4 w-4" />}
              disabled={!db.reps.length}
              onClick={() => setForm({ mode: 'log' })}
            >
              تسجيل متابعة
            </Button>
          </>
        }
      />
      <PrintSheet
        title={PAPER[tab]}
        sub={[rep ? rm.get(rep)?.name : 'كل المناديب', `بتاريخ ${fmtDate(tab === 'day' ? day : TODAY)}`].join(' · ')}
      >
        <Card className="mb-4 grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-5">
          <Stat
            label="زيارات اليوم"
            value={`${num(today.filter(v => v.status === 'done').length)}/${num(today.length)}`}
            hint="منجزة من المخطط"
          />
          <Stat
            label="هذا الأسبوع"
            value={num(thisWeek.length)}
            hint={target ? `${pct(thisWeek.length / target, 0)} من هدف ${num(target)}` : undefined}
          />
          <Stat
            label="متابعات متأخرة"
            value={<span className={late ? 'text-bad' : ''}>{num(late)}</span>}
            hint={due ? `و ${num(due)} موعدها اليوم` : 'لا مواعيد لليوم'}
          />
          <Stat
            label="زيارات انتهت بطلبية"
            value={thisMonth.length ? pct(thisMonth.filter(tookOrder).length / thisMonth.length, 0) : '—'}
            hint="هذا الشهر"
          />
          <Stat label="عينات سُلّمت" value={num(thisMonth.filter(v => v.samples).length)} hint="هذا الشهر" />
        </Card>
        <Tabs
          className="no-print mb-4"
          value={tab}
          onChange={t => setParams({ tab: t })}
          items={[
            { value: 'day', label: 'الجدول اليومي' },
            { value: 'follow', label: 'تنتظر متابعة', count: open.length },
            { value: 'log', label: 'سجل الزيارات' },
          ]}
        />
        {tab === 'day' && <Day db={db} day={day} setDay={setDay} rep={rep} {...actions} />}
        {tab === 'follow' &&
          (open.length ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {open.map(v => (
                <FollowCard key={v.id} db={db} v={v} repName={rm.get(v.repId)?.name ?? ''} setForm={setForm} />
              ))}
            </div>
          ) : (
            <Card>
              <Empty title="لا توجد متابعات مفتوحة" sub="كل من طلب رداً أو موعداً تم التواصل معه" />
            </Card>
          ))}
        {tab === 'log' && <Log db={db} rep={rep} />}
      </PrintSheet>
      {form && <ContactModal {...form} onClose={() => setForm(null)} />}
      {sale && <InvoiceEditor customerId={sale.customerId} visitId={sale.id} onClose={() => setSale(null)} />}
      {order && <OrderEditor {...order} onClose={() => setOrder(null)} />}
    </div>
  );
}

function Day({
  db,
  day,
  setDay,
  rep,
  setForm,
  setSale,
  setOrder,
}: {
  db: DB;
  day: string;
  setDay: (d: string) => void;
  rep: string;
  setForm: (x: ContactInput) => void;
  setSale: (v: Visit) => void;
  setOrder: (x: OrderInput) => void;
}) {
  const reps = db.reps.filter(r => !rep || r.id === rep),
    list = db.visits.filter(v => v.date === day).sort((a, b) => a.plannedTime.localeCompare(b.plannedTime));
  const shown = reps.map(r => ({ r, vs: list.filter(v => v.repId === r.id) })).filter(x => rep || x.vs.length);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <IconButton
          label="اليوم السابق"
          className="no-print border border-line-2 bg-white"
          onClick={() => setDay(addDays(day, -1))}
        >
          <ChevronRight className="h-4 w-4" />
        </IconButton>
        <div className="min-w-44 text-center text-sm font-semibold">
          {dayName(day)} {fmtDate(day)}
        </div>
        <IconButton
          label="اليوم التالي"
          className="no-print border border-line-2 bg-white"
          onClick={() => setDay(addDays(day, 1))}
        >
          <ChevronLeft className="h-4 w-4" />
        </IconButton>
        {day !== TODAY && (
          <Button size="sm" className="no-print" onClick={() => setDay(TODAY)}>
            اليوم
          </Button>
        )}
        <span className="text-xs text-ink-3">{day === TODAY ? 'اليوم' : relDays(daysFromToday(day))}</span>
      </div>
      {!shown.length && (
        <Card>
          <Empty title="لا توجد زيارات في هذا اليوم" sub="جدول زيارة أو اختر يوماً آخر" />
        </Card>
      )}
      <div className={cn('grid gap-4', !rep && 'xl:grid-cols-2')}>
        {shown.map(({ r, vs }) => {
          const done = vs.filter(v => v.status === 'done').length;
          return (
            <Card key={r.id} pad={false}>
              <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
                <Avatar text={r.avatar} color={r.color} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{r.name}</div>
                  <div className="truncate text-2xs text-ink-3">{r.sector}</div>
                </div>
                <div className="w-24 text-left">
                  <div className="text-xs font-semibold tabular-nums">
                    {num(done)}/{arVisits(vs.length)}
                  </div>
                  <Progress className="mt-1" height={4} value={vs.length ? done / vs.length : 0} tone="ok" />
                </div>
              </div>
              {!vs.length && <Empty title="لا زيارات لهذا المندوب" />}
              <div className="divide-y divide-line">
                {vs.map(v => {
                  const p = partyInfo(db, v),
                    K = KIND_ICON[v.kind],
                    todo = v.status === 'planned' || v.status === 'next',
                    cls = PARTY_CLASS[classOf(db, p.lead ? undefined : p.customer)];
                  return (
                    <div key={v.id} className={cn('flex gap-3 px-4 py-2.5', v.status === 'next' && 'bg-plum-50/50')}>
                      <div className="w-11 shrink-0 pt-0.5 text-xs font-semibold tabular-nums text-ink-2">
                        {v.checkIn ?? v.plannedTime}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <PageLink to={p.link} className="truncate text-sm font-medium" look="hover:text-plum-700">
                            {p.name}
                          </PageLink>
                          {cls !== PARTY_CLASS.current && <Badge tone={cls.tone}>{cls.label}</Badge>}
                          {v.samples && <Gift className="h-3.5 w-3.5 text-gold-600" aria-label="سلّم عينات" />}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-2xs text-ink-3">
                          <span className="flex items-center gap-1">
                            <K className="h-3 w-3" />
                            {VISIT_KIND[v.kind]} · {VISIT_GOAL[v.goal]}
                          </span>
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {p.place}
                          </span>
                        </div>
                        {v.arrived && (
                          <div className="mt-1">
                            <Arrived v={v} />
                          </div>
                        )}
                        {(v.result || v.note) && <div className="mt-1 text-xs leading-5 text-ink-2">{v.result ?? v.note}</div>}
                        {v.action && v.nextDate && (
                          <div className="mt-0.5 text-2xs text-ink-3">
                            القادم: {v.action} ({fmtDateShort(v.nextDate)})
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        {dealOf(db, v) ? <VisitDeal v={v} /> : <VisitBadge v={v} />}
                        {todo && day <= TODAY && (
                          <div className="no-print flex gap-1">
                            {v.leadId ? (
                              <IconButton
                                op="quoteSave"
                                label="عرض سعر"
                                className="!h-7 !w-7 border border-line-2"
                                onClick={() => setOrder({ kind: 'quote', leadId: v.leadId })}
                              >
                                <FileText className="h-3.5 w-3.5" />
                              </IconButton>
                            ) : (
                              <>
                                <IconButton
                                  op="orderSave"
                                  label="طلب من الزيارة، يُسلّم لاحقاً"
                                  className="!h-7 !w-7 border border-line-2"
                                  onClick={() => setOrder({ kind: 'order', customerId: v.customerId, visitId: v.id })}
                                >
                                  <PackagePlus className="h-3.5 w-3.5" />
                                </IconButton>
                                <IconButton
                                  op="sales.create"
                                  label="فاتورة من الزيارة، والبضاعة تُسلّم الآن"
                                  className="!h-7 !w-7 border border-line-2"
                                  onClick={() => setSale(v)}
                                >
                                  <Receipt className="h-3.5 w-3.5" />
                                </IconButton>
                              </>
                            )}
                            <Button op="visitClose" size="sm" onClick={() => setForm({ mode: 'log', visit: v })}>
                              النتيجة
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function FollowCard({ db, v, repName, setForm }: { db: DB; v: Visit; repName: string; setForm: (x: ContactInput) => void }) {
  const p = partyInfo(db, v),
    d = daysFromToday(v.nextDate!),
    who = { customerId: v.customerId || undefined, leadId: v.leadId, branchId: v.branchId };
  return (
    <Card className={cn('flex flex-col', d < 0 && '!border-bad/30')}>
      <div className="flex items-start justify-between gap-2">
        <PageLink to={p.link} className="min-w-0 text-right" look="hover:text-plum-700">
          <div className="truncate text-sm font-semibold">{p.name}</div>
          <div className="truncate text-2xs text-ink-3">
            {p.lead ? 'عميل محتمل · ' : ''}
            {p.place}
          </div>
        </PageLink>
        <Badge tone={d < 0 ? 'bad' : d === 0 ? 'gold' : 'info'}>{relDays(d)}</Badge>
      </div>
      <div className="mt-3 flex items-start gap-2 text-sm">
        <BellRing className={cn('mt-0.5 h-4 w-4 shrink-0', d < 0 ? 'text-bad' : 'text-plum-700')} />
        <span className="font-medium">{v.action || 'متابعة'}</span>
      </div>
      <div className="mt-1 text-xs leading-5 text-ink-3">
        آخر تواصل {fmtDateShort(v.date)} ({VISIT_KIND[v.kind]}): {v.result ?? v.note}
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-2xs text-ink-3">
        <span className="flex min-w-0 flex-col">
          <span className="truncate">{repName}</span>
          <span className="flex items-center gap-1">
            <Phone className="h-3 w-3" />
            <span className="num">{p.phone}</span>
          </span>
        </span>
        <span className="no-print flex gap-1.5">
          <Button op="visitAdd" size="sm" onClick={() => setForm({ mode: 'plan', ...who, goal: v.goal })}>
            جدولة
          </Button>
          <Button
            op="visitAdd"
            size="sm"
            variant="primary"
            onClick={() => setForm({ mode: 'log', ...who, goal: v.goal, kind: 'call' })}
          >
            سجل المتابعة
          </Button>
        </span>
      </div>
    </Card>
  );
}

const PERIODS = [
  ['7', 'آخر أسبوع'],
  ['30', 'آخر 30 يوماً'],
  ['90', 'آخر 90 يوماً'],
  ['plan', 'المجدولة'],
] as const;
function Log({ db, rep }: { db: DB; rep: string }) {
  const rm = repMap(db),
    opens = useOpens();
  const [period, setPeriod] = useState<string>('30'),
    [state, setState] = useState<VisitState | ''>(''),
    [goal, setGoal] = useState('');
  const rows = useMemo(() => {
    const from = period === 'plan' ? TODAY : addDays(TODAY, -Number(period));
    return db.visits
      .filter(
        v =>
          (!rep || v.repId === rep) &&
          (period === 'plan'
            ? v.date >= from && v.status !== 'done' && v.status !== 'skipped'
            : v.date >= from && v.date <= TODAY) &&
          (!goal || v.goal === goal) &&
          (!state || visitState(db, v) === state),
      )
      .map(v => ({ v, p: partyInfo(db, v), rep: rm.get(v.repId)?.name ?? '', deal: dealOf(db, v) }))
      .reverse();
  }, [db, rep, period, state, goal, rm]);
  return (
    <DataTable
      rows={rows}
      rowKey={x => x.v.id}
      pageSize={20}
      dense
      search={x => `${x.p.name} ${x.rep} ${x.v.result ?? ''} ${x.v.action ?? ''}`}
      searchPlaceholder="ابحث باسم العميل أو النتيجة..."
      rowTo={x => (x.deal && opens(x.deal.to) ? x.deal.to : x.p.link)}
      toolbar={
        <>
          <Select className="!h-8 !w-36" aria-label="الفترة" value={period} onChange={e => setPeriod(e.target.value)}>
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Select className="!h-8 !w-36" aria-label="الهدف" value={goal} onChange={e => setGoal(e.target.value)}>
            <option value="">كل الأهداف</option>
            {Object.entries(VISIT_GOAL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Select
            className="!h-8 !w-36"
            aria-label="الحالة"
            value={state}
            onChange={e => setState(e.target.value as VisitState | '')}
          >
            <option value="">كل الحالات</option>
            {(Object.keys(VISIT_STATE) as VisitState[]).map(k => (
              <option key={k} value={k}>
                {VISIT_STATE[k].label}
              </option>
            ))}
          </Select>
          <CsvButton
            name="سجل-الزيارات"
            header={[
              'التاريخ',
              'المندوب',
              'العميل',
              'المكان',
              'النوع',
              'الهدف',
              'الحالة',
              'النتيجة',
              'الخطوة القادمة',
              'موعدها',
              'مبلغ الطلبية',
            ]}
            rows={() =>
              rows.map(({ v, p, rep: r, deal }) => [
                v.date,
                r,
                p.name,
                p.place,
                VISIT_KIND[v.kind],
                VISIT_GOAL[v.goal],
                VISIT_STATE[visitState(db, v)].label,
                v.result ?? v.note,
                v.action,
                v.nextDate,
                deal?.total,
              ])
            }
          />
        </>
      }
      empty={<Empty title="لا توجد زيارات بهذه الشروط" />}
      columns={[
        {
          key: 'd',
          header: 'التاريخ',
          cell: x => (
            <div>
              <div className="font-medium">{fmtDateShort(x.v.date)}</div>
              <div className="num text-2xs text-ink-3">{x.v.checkIn ?? x.v.plannedTime}</div>
            </div>
          ),
          sort: x => x.v.date + x.v.plannedTime,
        },
        {
          key: 'c',
          header: 'العميل',
          cell: x => (
            <div>
              <div className="font-medium">{x.p.name}</div>
              <div className="text-2xs text-ink-3">{x.p.place}</div>
            </div>
          ),
        },
        { key: 'r', header: 'المندوب', cell: x => x.rep, sort: x => x.rep },
        { key: 'g', header: 'الهدف', cell: x => `${VISIT_KIND[x.v.kind]} · ${VISIT_GOAL[x.v.goal]}` },
        { key: 's', header: 'الحالة', cell: x => <VisitBadge v={x.v} /> },
        {
          key: 'o',
          header: 'النتيجة',
          className: '!whitespace-normal min-w-52 text-xs leading-5',
          cell: x => (
            <>
              {x.v.result ?? x.v.note ?? (x.deal ? (x.deal.order ? 'طلب ينتظر التسليم' : 'طلبية جديدة') : '')}
              {x.v.action && <div className="text-2xs text-ink-3">القادم: {x.v.action}</div>}
            </>
          ),
        },
        {
          key: 'a',
          op: 'money',
          header: 'الطلبية',
          align: 'end',
          cell: x => (x.deal ? money0(x.deal.total) : '—'),
          sort: x => x.deal?.total ?? 0,
        },
      ]}
    />
  );
}
