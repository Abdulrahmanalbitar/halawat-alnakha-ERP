import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, Check, ChevronLeft, Clock3, MapPin, Phone, Route, Smartphone, Wallet, X } from 'lucide-react';
import { useAct, useDB, useMay } from '../../data/store';
import { ACC } from '../../data/engine';
import type { Rep, Visit } from '../../data/types';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  Empty,
  PageHeader,
  Progress,
  Stat,
  Tabs,
  PageLink,
} from '../../components/ui';
import { CityMap } from '../../components/map/CityMap';
import { ProductCell } from '../../components/common';
import { ModuleSuggestions } from '../../components/ai';
import { batchMap, customerMap, productMap, repCash } from '../../lib/selectors';
import { bestOrder, routeKm } from '../../lib/route';
import { dealOf } from '../../lib/salesOrders';
import { TODAY, daysFromToday, fmtDateShort } from '../../lib/dates';
import { compact, money, money0, num, pct } from '../../lib/format';
import { arDays, arInvoices, arVisits } from '../../lib/ar';
import { VISIT_GOAL } from '../../lib/plan';
import { Arrived, VisitBadge, partyInfo } from '../../components/visits';
import { SOURCE } from '../finance/shared';

export default function Reps() {
  const db = useDB(),
    may = useMay(),
    act = useAct(),
    nav = useNavigate(),
    cm = customerMap(db),
    pm = productMap(db),
    bm = batchMap(db),
    cash = repCash(db);
  const [params] = useSearchParams(),
    [sel, setSel] = useState<string>(params.get('rep') ?? ''),
    [tab, setTab] = useState<'route' | 'stock' | 'cash'>(params.get('tab') === 'cash' ? 'cash' : 'route');
  // Live positions come from the reps' app. Before it is connected the page shows the day's visits instead of a map
  const live = db.mode === 'demo';
  const m0 = `${TODAY.slice(0, 7)}-01`;
  const st = db.reps.map(r => {
    const vs = db.visits
      .filter(v => v.repId === r.id && v.date === TODAY && v.customerId)
      .sort((a, b) => a.plannedTime.localeCompare(b.plannedTime));
    const inv = db.invoices.filter(i => i.repId === r.id && i.status === 'posted');
    const day = inv.filter(i => i.date === TODAY),
      month = inv.filter(i => i.date >= m0).reduce((s, i) => s + i.net, 0);
    return {
      r,
      vs,
      done: vs.filter(v => v.status === 'done').length,
      today: day.reduce((s, i) => s + i.total, 0),
      n: day.length,
      month,
      cash: cash.get(r.id) ?? 0,
    };
  });
  const cur = st.find(x => x.r.id === sel),
    tot = (k: 'today' | 'month' | 'cash' | 'done') => st.reduce((s, x) => s + x[k], 0),
    visits = st.reduce((s, x) => s + x.vs.length, 0),
    target = db.reps.reduce((s, r) => s + r.target, 0),
    share = (v: number, of: number) => (of ? v / of : 0);
  const stops = cur
    ? cur.vs.map((v, i) => {
        const c = cm.get(v.customerId)!;
        return { id: c.id, lat: c.lat, lon: c.lon, n: i + 1, state: v.status, label: c.name };
      })
    : [];
  const open = cur ? cur.vs.filter(v => v.status === 'next' || v.status === 'planned').map(v => cm.get(v.customerId)!) : [],
    here = cur?.r;
  const vehicle = cur && db.vehicles.find(v => v.id === cur.r.vehicleId),
    kmNow = here ? routeKm(here, open) : 0,
    kmBest = here ? routeKm(here, bestOrder(here, open)) : 0;
  const van = cur
    ? db.vanStock
        .filter(v => v.repId === cur.r.id && v.qty > 0)
        .map(v => ({ ...v, b: bm.get(v.batchId)!, p: pm.get(v.productId)! }))
        .sort((a, b) => a.b.expiryDate.localeCompare(b.b.expiryDate))
    : [];
  const cashLines = cur
    ? db.journal
        .filter(j => j.date >= m0)
        .flatMap(j =>
          j.lines
            .filter(l => l.account === ACC.repCash && l.party === cur.r.id)
            .map(l => ({
              id: j.id,
              date: j.date,
              memo: j.memo || SOURCE[j.source.kind].label,
              v: l.debit - l.credit,
            })),
        )
        .reverse()
        .slice(0, 12)
    : [];
  return (
    <div>
      <PageHeader
        crumbs={['التوزيع', 'المناديب']}
        title={live ? 'المناديب مباشر' : 'المناديب'}
        sub={live ? 'المواقع والزيارات ومخزون السيارات والعهد النقدية' : 'زيارات اليوم والمبيعات والعهد النقدية لكل مندوب'}
        actions={
          <>
            {!live && <Button onClick={() => nav('/distribution/plan?tab=targets')}>الأهداف والبيانات</Button>}
            <Button onClick={() => nav('/distribution/fleet')}>الأسطول</Button>
            <Button op="distribution.create" icon={<Smartphone className="h-4 w-4" />} onClick={() => nav('/distribution/app')}>
              تطبيق المندوب
            </Button>
          </>
        }
      />
      {!db.reps.length && (
        <Card className="mb-4">
          <Empty
            title="لا يوجد مناديب بعد"
            sub="أضف المندوب مع هدفه الشهري وعدد زياراته ونسبة عمولته، أو استورد جدول المناديب من إكسل"
            action={
              <>
                <Button op="repSave" variant="primary" onClick={() => nav('/distribution/plan?tab=targets')}>
                  إضافة مندوب
                </Button>
                <Button op="admin" onClick={() => nav('/import')}>
                  استيراد من إكسل
                </Button>
              </>
            }
          />
        </Card>
      )}
      <Card className={cn('mb-4 grid grid-cols-2 gap-5 md:grid-cols-5', !db.reps.length && 'hidden')}>
        <Stat label="مبيعات اليوم" value={money0(tot('today'))} unit="ر.س" hint={arInvoices(st.reduce((s, x) => s + x.n, 0))} />
        <Stat label="الزيارات" value={`${tot('done')}/${visits}`} hint="منجزة اليوم" />
        <Stat
          label="مبيعات الشهر"
          value={compact(tot('month'))}
          unit="ر.س"
          hint={target ? `${pct(tot('month') / target, 0)} من الهدف` : 'لم يُحدد هدف'}
        />
        <Stat label="نقد مع المناديب" value={money0(tot('cash'))} unit="ر.س" />
        {live ? (
          <Stat label="متصلون الآن" value={`${db.reps.filter(r => r.online).length}/${db.reps.length}`} />
        ) : (
          <Stat label="عدد المناديب" value={db.reps.length} />
        )}
      </Card>
      <div
        className={cn(
          'grid items-start gap-4',
          !db.reps.length && 'hidden',
          cur ? 'xl:grid-cols-[250px_minmax(0,1fr)_340px]' : 'xl:grid-cols-[250px_minmax(0,1fr)]',
        )}
      >
        <div className="space-y-2 xl:max-h-[620px] xl:overflow-auto xl:pe-1">
          {st.map(x => (
            <button
              key={x.r.id}
              onClick={() => setSel(sel === x.r.id ? '' : x.r.id)}
              className={cn(
                'w-full rounded-2xl border bg-white p-3 text-right transition-shadow',
                sel === x.r.id ? 'border-plum-800 ring-1 ring-plum-800' : 'border-line hover:shadow-card',
              )}
            >
              <div className="flex items-center gap-2.5">
                <Avatar text={x.r.avatar} color={x.r.color} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    {x.r.name}
                    {live && <span className={cn('h-2 w-2 rounded-full', x.r.online ? 'bg-ok' : 'bg-ink-4')} />}
                  </div>
                  <div className="truncate text-2xs text-ink-3">{x.r.territory || x.r.sector}</div>
                </div>
                <ChevronLeft className="h-4 w-4 text-ink-4" />
              </div>
              <div className="mt-2.5 flex justify-between text-2xs text-ink-3">
                <span>
                  {x.done}/{arVisits(x.vs.length)}
                </span>
                <span className="font-semibold tabular-nums text-ink">{money0(x.today)} ر.س</span>
              </div>
              <Progress className="mt-1.5" height={4} value={x.vs.length ? x.done / x.vs.length : 0} />
            </button>
          ))}
        </div>
        <div className="min-w-0 space-y-4">
          {live ? (
            <CityMap
              height={560}
              selected={sel || undefined}
              onSelect={id => setSel(id === sel ? '' : id)}
              stops={stops}
              line={here ? [here, ...open] : []}
              vans={st
                // Sells outside Riyadh, so he appears on this map only when he is selected
                .filter(x => sel || x.r.id !== 'R-07')
                .map(x => ({
                  id: x.r.id,
                  lat: x.r.lat,
                  lon: x.r.lon,
                  color: x.r.color,
                  label: x.r.name,
                  sub: x.r.online ? `${x.done}/${x.vs.length} · ${money0(x.today)}` : 'غير متصل',
                  online: x.r.online,
                }))}
            >
              {cur && open.length > 1 && (
                <div
                  dir="rtl"
                  className="absolute inset-x-3 top-3 z-30 flex flex-wrap items-center gap-3 rounded-xl bg-white/95 px-4 py-2.5 text-xs shadow-card"
                >
                  <Route className="h-4 w-4 text-plum-700" />
                  <span>
                    باقي <b>{arVisits(open.length)}</b> بمسافة <b>{Math.round(kmNow)} كم</b>
                  </span>
                  {kmNow - kmBest > 1 ? (
                    <>
                      <Badge tone="ai">ترتيب أقصر: {Math.round(kmBest)} كم</Badge>
                      <Button
                        op="optimiseRoute"
                        size="sm"
                        variant="dark"
                        className="ms-auto"
                        onClick={() => act('optimiseRoute', { repId: cur.r.id })}
                      >
                        رتّب المسار
                      </Button>
                    </>
                  ) : (
                    <Badge tone="ok">
                      <Check className="h-3 w-3" />
                      أقصر ترتيب
                    </Badge>
                  )}
                </div>
              )}
            </CityMap>
          ) : (
            <Today reps={cur ? [cur.r] : db.reps} />
          )}
          {!cur && <ModuleSuggestions module="distribution" />}
        </div>
        {cur && (
          <Card className="xl:max-h-[620px] xl:overflow-auto">
            <div className="flex items-center gap-3">
              <Avatar text={cur.r.avatar} color={cur.r.color} size={44} />
              <div className="flex-1">
                <div className="font-semibold">{cur.r.name}</div>
                <div className="flex items-center gap-1 text-2xs text-ink-3">
                  <Phone className="h-3 w-3" />
                  <span className="num">{cur.r.phone || '—'}</span>
                  {vehicle && <>· {vehicle.plate}</>}
                </div>
              </div>
            </div>
            <div className="mt-3 rounded-xl bg-canvas p-3">
              <div className="flex justify-between text-xs">
                <span className="text-ink-3">هدف الشهر</span>
                <b className="tabular-nums">
                  {compact(cur.month)} / {compact(cur.r.target)}
                </b>
              </div>
              <Progress
                className="mt-2 !bg-white"
                value={share(cur.month, cur.r.target)}
                tone={share(cur.month, cur.r.target) >= 0.8 ? 'ok' : 'gold'}
              />
            </div>
            <Tabs
              className="my-3"
              value={tab}
              onChange={setTab}
              items={[
                { value: 'route', label: 'المسار' },
                { value: 'stock', label: 'السيارة', count: van.reduce((s, v) => s + v.qty, 0) },
                { value: 'cash', label: 'العهدة' },
              ]}
            />
            {tab === 'route' && (
              <div>
                {!cur.vs.length && <div className="py-4 text-center text-sm text-ink-3">لا توجد زيارات مجدولة لليوم</div>}
                {cur.vs.map((v, i) => {
                  const c = cm.get(v.customerId)!;
                  return (
                    <div key={c.id} className="relative flex gap-3 pb-4 last:pb-0">
                      {i < cur.vs.length - 1 && <span className="absolute start-[13px] top-7 h-full w-px bg-line-2" />}
                      <span
                        className={cn(
                          'z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                          v.status === 'done'
                            ? 'bg-ok text-white'
                            : v.status === 'next'
                              ? 'bg-plum-800 text-white ring-4 ring-plum-100'
                              : v.status === 'skipped'
                                ? 'bg-ink-4 text-white'
                                : 'border-2 border-line-2 bg-white text-ink-3',
                        )}
                      >
                        {v.status === 'done' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : v.status === 'skipped' ? (
                          <X className="h-3.5 w-3.5" />
                        ) : (
                          i + 1
                        )}
                      </span>
                      <PageLink to={dealOf(db, v)?.to ?? `/customers/${c.id}`} className="min-w-0 flex-1 text-right" look="">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">{c.name}</span>
                          {v.amount ? (
                            <b className="text-xs tabular-nums text-ok">{money0(v.amount)}</b>
                          ) : v.orderId ? (
                            <Badge tone="plum">طلب للتسليم</Badge>
                          ) : v.status === 'next' ? (
                            <Badge tone="plum">التالية</Badge>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 text-2xs text-ink-3">
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {c.district || c.city}
                          </span>
                          <span className="flex items-center gap-1">
                            <Clock3 className="h-3 w-3" />
                            <span className="num">{v.checkIn ?? v.plannedTime}</span>
                          </span>
                          {v.note && <span className="text-warn">{v.note}</span>}
                        </div>
                      </PageLink>
                    </div>
                  );
                })}
              </div>
            )}
            {tab === 'stock' && (
              <div className="space-y-2">
                {!van.length && <div className="py-2 text-center text-sm text-ink-3">لا توجد بضاعة محمّلة معه</div>}
                {van.map(v => {
                  const d = daysFromToday(v.b.expiryDate);
                  return (
                    <div key={v.batchId} className="flex items-center justify-between gap-2 border-b border-line/70 pb-2">
                      <ProductCell
                        p={v.p}
                        size={28}
                        sub={
                          <span className={d <= 60 ? 'text-warn' : ''}>
                            ينتهي {fmtDateShort(v.b.expiryDate)} {v.b.expiryDate.slice(0, 4)} ({arDays(d)})
                          </span>
                        }
                      />
                      <b className="text-sm tabular-nums">{num(v.qty)}</b>
                    </div>
                  );
                })}
                {may('cost') && (
                  <div className="flex justify-between rounded-xl bg-canvas p-3 text-sm">
                    <span>قيمة البضاعة بالتكلفة</span>
                    <b className="tabular-nums">{money0(van.reduce((s, v) => s + v.qty * v.b.unitCost, 0))}</b>
                  </div>
                )}
              </div>
            )}
            {tab === 'cash' && (
              <div>
                <div className="rounded-2xl bg-plum-800 p-4 text-white">
                  <div className="flex items-center gap-1.5 text-xs text-white/70">
                    <Wallet className="h-4 w-4" />
                    النقد في عهدته
                  </div>
                  <div className="mt-1 text-2xl font-bold tabular-nums">{money(cur.cash)}</div>
                  <Button
                    op="repSettle"
                    className="mt-3 w-full !bg-white !text-plum-800"
                    icon={<Banknote className="h-4 w-4" />}
                    disabled={cur.cash <= 0.01}
                    onClick={() => act('repSettle', { repId: cur.r.id })}
                  >
                    استلام العهدة بسند قبض
                  </Button>
                </div>
                <CardHeader className="mt-4" title="حركة العهدة" />
                {!cashLines.length && <div className="py-2 text-sm text-ink-3">لا توجد حركة هذا الشهر</div>}
                {cashLines.map((l, i) => (
                  <PageLink
                    key={l.id + i}
                    to={`/finance/journal?je=${l.id}`}
                    className="flex w-full items-center justify-between gap-2 border-b border-line/70 py-2 text-right text-xs"
                    look="hover:bg-canvas/60"
                  >
                    <span className="min-w-0 flex-1 truncate text-ink-2">{l.memo}</span>
                    <span className="text-2xs text-ink-4">{fmtDateShort(l.date)}</span>
                    <b className={cn('num', l.v < 0 ? '' : 'text-ok')}>{money0(l.v)}</b>
                  </PageLink>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}

/** Every visit of the day with its result: customers and leads, for one rep or for all. */
function Today({ reps }: { reps: Rep[] }) {
  const db = useDB(),
    nav = useNavigate(),
    rows = db.visits
      .filter(v => v.date === TODAY)
      .map(v => ({ v, r: reps.find(r => r.id === v.repId) }))
      .filter((x): x is { v: Visit; r: Rep } => !!x.r)
      .sort((a, b) => a.v.plannedTime.localeCompare(b.v.plannedTime));
  return (
    <Card>
      <CardHeader
        title="زيارات اليوم"
        sub="تظهر هنا لحظة تسجيلها من تطبيق المندوب"
        actions={
          <>
            <Button size="sm" onClick={() => nav('/distribution/visits')}>
              كل الزيارات
            </Button>
            <Button op="visitAdd" size="sm" variant="primary" onClick={() => nav('/distribution/visits?new=1')}>
              زيارة جديدة
            </Button>
          </>
        }
      />
      {!rows.length && <Empty title="لا توجد زيارات لليوم" sub="جدول زيارات المناديب لتتابع إنجازهم من هنا" />}
      <div className="divide-y divide-line">
        {rows.map(({ r, v }) => {
          const x = partyInfo(db, v);
          return (
            <PageLink
              key={v.id}
              to={x.link}
              className="flex w-full items-center gap-3 py-2.5 text-right"
              look="hover:bg-canvas/60"
            >
              <span className="num w-12 shrink-0 text-xs text-ink-3">{v.checkIn ?? v.plannedTime}</span>
              <Avatar text={r.avatar} color={r.color} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{x.name}</span>
                <span className="block truncate text-2xs text-ink-3">
                  {[r.name, VISIT_GOAL[v.goal], v.result ?? v.note].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <VisitBadge v={v} />
                <Arrived v={v} />
              </span>
            </PageLink>
          );
        })}
      </div>
    </Card>
  );
}
