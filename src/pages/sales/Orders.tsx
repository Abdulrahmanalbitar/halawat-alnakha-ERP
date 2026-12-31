import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, PackageCheck, PackageOpen, Plus } from 'lucide-react';
import type { DB, OrderStatus, Quote, SalesOrder } from '../../data/types';
import { useDB, useMay, useOpens } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Empty,
  PageHeader,
  PageLink,
  Segmented,
  Stat,
  Tabs,
  cn,
  type Column,
} from '../../components/ui';
import { CsvButton } from '../../components/common';
import { OrderEditor, type OrderInput } from '../../components/orders/OrderEditor';
import { DueDate, FillBadge, OrderBadge } from '../../components/orders/parts';
import { PostOrder } from '../../components/orders/dialogs';
import { arCartons, arItems, arOrders } from '../../lib/ar';
import { TODAY, addDays, daysFromToday, fmtDateShort, relDays } from '../../lib/dates';
import { money, money0, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import {
  ORDER_STATE,
  QUOTE_STATE,
  cartonsIn,
  fillOf,
  isOpen,
  orderBrief,
  partyOf,
  quoteState,
  totalsOf,
  type QuoteState,
} from '../../lib/salesOrders';
import { customerMap, productMap, repMap } from '../../lib/selectors';

type Tab = 'board' | 'list' | 'quotes';
const TABS: Tab[] = ['board', 'list', 'quotes'];
const COLUMNS = ['new', 'picking', 'ready', 'delivered'] as const satisfies OrderStatus[];
/** How long a delivered order stays on the board. */
const RECENT = 7;
const total = (o: Pick<SalesOrder, 'lines'>) => totalsOf(o.lines).total;

export default function Orders() {
  const db = useDB(),
    may = useMay(),
    [sp, setSp] = useSearchParams(),
    [post, setPost] = useState<SalesOrder>();
  const asked = sp.get('tab') as Tab,
    tab: Tab = TABS.includes(asked) ? asked : 'board',
    form = sp.get('new'),
    // The form can be opened from a customer, a lead, a quote or a visit, so what it starts from stands in the address
    input: OrderInput | undefined =
      form && may('orderSave')
        ? {
            kind: form === 'quote' ? 'quote' : 'order',
            quote: db.quotes.find(q => q.id === sp.get('quote')),
            customerId: sp.get('customer') ?? undefined,
            leadId: sp.get('lead') ?? undefined,
            visitId: sp.get('visit') ?? undefined,
          }
        : undefined,
    show = (to: Tab) => setSp(to === 'board' ? {} : { tab: to }, { replace: true }),
    start = (what: 'order' | 'quote') => setSp(x => ({ ...Object.fromEntries(x), new: what }));
  const open = db.orders.filter(isOpen),
    due = open.filter(o => o.deliveryDate <= TODAY),
    late = due.filter(o => o.deliveryDate < TODAY).length,
    ready = open.filter(o => o.status === 'ready'),
    short = open.map(o => fillOf(db, o)).filter(f => f?.state === 'short'),
    states = useMemo(() => new Map(db.quotes.map(q => [q.id, quoteState(db, q)])), [db]),
    asks = db.quotes.filter(q => states.get(q.id) === 'sent'),
    live = db.quotes.filter(q => ['draft', 'approval', 'sent'].includes(states.get(q.id)!)),
    buttons = (
      <>
        <Button op="quoteSave" icon={<FileText className="h-4 w-4" />} onClick={() => start('quote')}>
          عرض سعر
        </Button>
        <Button op="orderSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => start('order')}>
          طلب جديد
        </Button>
      </>
    );
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات']}
        title="عروض الأسعار والطلبات"
        sub="من عرض السعر إلى الطلب، ثم التجهيز، ثم الفاتورة مع البضاعة"
        actions={buttons}
      />
      <Card className="mb-4 grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="طلبات مفتوحة" value={num(open.length)} hint={`بقيمة ${money0(sumBy(open, total))} ر.س`} />
        <Stat
          label="تسليمها اليوم أو قبله"
          value={<span className={late ? 'text-bad' : ''}>{num(due.length)}</span>}
          hint={late ? `متأخر منها ${num(late)}` : 'لا شيء متأخر'}
        />
        <Stat
          label="مجهزة ومحجوزة"
          value={num(sumBy(ready, o => cartonsIn(o.picks ?? [])))}
          unit="كرتونة"
          hint={ready.length ? `في ${arOrders(ready.length, 'of')}` : 'لا طلبات جاهزة'}
        />
        <Stat
          label="تنقصها بضاعة"
          value={<span className={short.length ? 'text-bad' : ''}>{num(short.length)}</span>}
          hint={short.length ? `ينقص ${arCartons(sumBy(short, f => f!.missing))}` : 'كل الطلبات مغطاة'}
        />
        <Stat label="عروض تنتظر الرد" value={num(asks.length)} hint={`بقيمة ${money0(sumBy(asks, total))} ر.س`} />
      </Card>
      <Tabs
        className="no-print mb-4"
        value={tab}
        onChange={show}
        items={[
          { value: 'board', label: 'سير الطلبات', count: open.length },
          { value: 'list', label: 'كل الطلبات' },
          { value: 'quotes', label: 'عروض الأسعار', count: live.length },
        ]}
      />
      {tab === 'board' ? (
        open.length || db.orders.some(o => o.status === 'delivered' && isRecent(o)) ? (
          <Board onPost={setPost} />
        ) : (
          <Card>
            <Empty
              icon={<PackageOpen className="h-8 w-8" />}
              title={db.orders.length ? 'لا توجد طلبات مفتوحة' : 'لا توجد طلبات بعد'}
              sub="سجّل طلب العميل عندما يتصل أو عند الزيارة. يصل لأمين المستودع ليجهّزه، ثم تصدر فاتورته بنفس الكراتين."
              action={buttons}
            />
          </Card>
        )
      ) : tab === 'list' ? (
        <OrderList />
      ) : (
        <QuoteList states={states} empty={buttons} />
      )}
      {input && <OrderEditor {...input} onClose={() => show(tab)} />}
      {post && <PostOrder o={post} onClose={() => setPost(undefined)} />}
    </div>
  );
}

/** The day an order left: its last step. Orders that came with older books have only the day they were promised for. */
const leftOn = (o: SalesOrder) => o.steps?.findLast(s => s.what === 'delivered')?.at.slice(0, 10) ?? o.deliveryDate;
const isRecent = (o: SalesOrder) => leftOn(o) > addDays(TODAY, -RECENT);

function Board({ onPost }: { onPost: (o: SalesOrder) => void }) {
  const db = useDB(),
    [at, setAt] = useState<(typeof COLUMNS)[number]>('new');
  const of = (k: OrderStatus) =>
    db.orders
      .filter(o => o.status === k && (k !== 'delivered' || isRecent(o)))
      .sort((a, b) =>
        k === 'delivered'
          ? leftOn(b).localeCompare(leftOn(a))
          : a.deliveryDate.localeCompare(b.deliveryDate) || a.id.localeCompare(b.id),
      );
  const lists = COLUMNS.map(k => ({ k, list: of(k) }));
  return (
    <>
      <div className="mb-3 md:hidden">
        <Segmented
          size="sm"
          value={at}
          onChange={setAt}
          items={lists.map(({ k, list }) => ({
            value: k,
            label: `${k === 'delivered' ? 'سُلّمت' : ORDER_STATE[k].label} ${num(list.length)}`,
          }))}
        />
      </div>
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
        {lists.map(({ k, list }) => (
          <div key={k} className={cn('rounded-2xl bg-white/60 p-2 ring-1 ring-line', k !== at && 'max-md:hidden')}>
            <div className="flex items-center justify-between px-1.5 py-1.5">
              <span className="flex items-center gap-2">
                <OrderBadge o={{ status: k }} />
                <span className="text-xs text-ink-3">{num(list.length)}</span>
              </span>
              <span className="text-2xs tabular-nums text-ink-3">
                {k === 'delivered' && 'آخر 7 أيام · '}
                {money0(sumBy(list, total))} ر.س
              </span>
            </div>
            <div className="space-y-2">
              {list.map(o => (
                <OrderCard key={o.id} db={db} o={o} onPost={() => onPost(o)} />
              ))}
              {!list.length && <div className="px-2 py-8 text-center text-2xs text-ink-4">{NOTHING[k]}</div>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
const NOTHING: Record<(typeof COLUMNS)[number], string> = {
  new: 'لا طلبات بانتظار التجهيز',
  picking: 'المستودع لا يجهّز شيئاً الآن',
  ready: 'لا طلبات جاهزة',
  delivered: 'لم يُسلّم شيء هذا الأسبوع',
};

function OrderCard({ db, o, onPost }: { db: DB; o: SalesOrder; onPost: () => void }) {
  const nav = useNavigate(),
    opens = useOpens(),
    pm = productMap(db),
    fill = fillOf(db, o),
    rep = repMap(db).get(o.repId)?.name,
    first = o.lines.slice(0, 2),
    more = o.lines.length - first.length;
  return (
    <div
      onClick={() => nav(`/sales/orders/${o.id}`)}
      className="cursor-pointer rounded-xl border border-line bg-white p-3 shadow-card transition-shadow hover:shadow-pop"
    >
      <div className="flex items-center justify-between gap-2 text-2xs">
        {/* The card opens with the mouse, its number with the keyboard */}
        <PageLink to={`/sales/orders/${o.id}`} className="num font-semibold text-ink-2" look="hover:underline">
          {o.id}
        </PageLink>
        {o.status === 'delivered' ? <span className="text-ink-3">{fmtDateShort(leftOn(o))}</span> : <DueDate o={o} />}
      </div>
      <div className="mt-1 truncate text-sm font-semibold">{customerMap(db).get(o.customerId)?.name}</div>
      <div className="truncate text-2xs text-ink-3">
        {[customerMap(db).get(o.customerId)?.district, rep].filter(Boolean).join(' · ')}
      </div>
      <div className="mt-2 space-y-0.5 border-t border-line pt-2 text-xs text-ink-2">
        {first.map(l => (
          <div key={l.productId} className="flex justify-between gap-2">
            <span className="truncate">{pm.get(l.productId)?.name}</span>
            <span className="shrink-0 tabular-nums text-ink-3">{num(l.qty)}</span>
          </div>
        ))}
        {more > 0 && <div className="text-2xs text-ink-3">{more === 1 ? 'وصنف آخر' : `و${arItems(more)} غيرها`}</div>}
      </div>
      {fill && fill.state !== 'held' && (
        <div className="mt-2">
          <FillBadge o={o} />
        </div>
      )}
      <div className="mt-2.5 flex min-h-7 items-center justify-between gap-2" onClick={e => e.stopPropagation()}>
        <b className="text-sm tabular-nums">{money0(total(o))} ر.س</b>
        {(o.status === 'new' || o.status === 'picking') && opens('/inventory/picking') && (
          <Button
            op="orderPick"
            size="sm"
            variant={fill?.state === 'here' ? 'soft' : 'outline'}
            icon={<PackageOpen className="h-3.5 w-3.5" />}
            onClick={() => nav(`/inventory/picking/${o.id}`)}
          >
            {o.status === 'new' ? 'تجهيز' : 'متابعة'}
          </Button>
        )}
        {o.status === 'ready' && fill?.state === 'held' && (
          <Button op="orderPost" size="sm" variant="primary" icon={<FileText className="h-3.5 w-3.5" />} onClick={onPost}>
            إصدار الفاتورة
          </Button>
        )}
        {o.status === 'delivered' && o.invoiceId && (
          <PageLink to={`/sales/invoices/${o.invoiceId}`} className="flex items-center gap-1 text-2xs font-medium text-ok">
            <PackageCheck className="h-3.5 w-3.5" />
            <span className="num">{o.invoiceId}</span>
          </PageLink>
        )}
      </div>
    </div>
  );
}

function OrderList() {
  const db = useDB(),
    cm = customerMap(db),
    rm = repMap(db),
    [show, setShow] = useState<'open' | 'all' | 'delivered' | 'cancelled'>('open');
  const rows = db.orders.filter(o => show === 'all' || (show === 'open' ? isOpen(o) : o.status === show)),
    columns: Column<SalesOrder>[] = [
      { key: 'id', header: 'الطلب', cell: o => <span className="num font-semibold">{o.id}</span>, sort: o => o.id },
      { key: 'd', header: 'سُجّل', hideSm: true, cell: o => fmtDateShort(o.date), sort: o => o.date },
      {
        key: 'c',
        header: 'العميل',
        cell: o => (
          <div>
            <div className="font-medium">{cm.get(o.customerId)?.name}</div>
            <div className="text-2xs text-ink-3">{orderBrief(o)}</div>
          </div>
        ),
        sort: o => cm.get(o.customerId)?.name ?? '',
      },
      { key: 'r', header: 'المندوب', hideSm: true, cell: o => rm.get(o.repId)?.name ?? '—', sort: o => o.repId },
      { key: 'w', header: 'التسليم', cell: o => <DueDate o={o} className="text-xs" />, sort: o => o.deliveryDate },
      { key: 's', header: 'الحالة', cell: o => <OrderBadge o={o} />, sort: o => o.status },
      { key: 'g', header: 'البضاعة', hideSm: true, cell: o => (isOpen(o) ? <FillBadge o={o} /> : '—') },
      { key: 't', header: 'الإجمالي', align: 'end', cell: o => <b>{money(total(o))}</b>, sort: total },
    ];
  return (
    <DataTable
      rows={rows}
      rowKey={o => o.id}
      rowTo={o => `/sales/orders/${o.id}`}
      columns={columns}
      initialSort={{ key: 'w', dir: show === 'open' ? 1 : -1 }}
      search={o => `${o.id} ${cm.get(o.customerId)?.name} ${rm.get(o.repId)?.name ?? ''} ${o.invoiceId ?? ''}`}
      searchPlaceholder="رقم الطلب أو العميل أو المندوب..."
      empty={show === 'open' ? 'لا توجد طلبات مفتوحة' : 'لا توجد طلبات هنا'}
      toolbar={
        <>
          <Segmented
            size="sm"
            value={show}
            onChange={setShow}
            items={[
              { value: 'open', label: 'مفتوحة' },
              { value: 'delivered', label: 'مُسلّمة' },
              { value: 'cancelled', label: 'ملغاة' },
              { value: 'all', label: 'الكل' },
            ]}
          />
          <CsvButton
            name={`الطلبات-${TODAY}`}
            header={['الطلب', 'سُجّل', 'العميل', 'المندوب', 'التسليم', 'الحالة', 'الأصناف', 'الكراتين', 'الإجمالي', 'الفاتورة']}
            rows={() =>
              rows.map(o => [
                o.id,
                o.date,
                cm.get(o.customerId)?.name,
                rm.get(o.repId)?.name,
                o.deliveryDate,
                ORDER_STATE[o.status].label,
                o.lines.length,
                cartonsIn(o.lines),
                total(o),
                o.invoiceId,
              ])
            }
          />
        </>
      }
    />
  );
}

function QuoteList({ states, empty }: { states: Map<string, QuoteState>; empty: React.ReactNode }) {
  const db = useDB(),
    rm = repMap(db),
    [show, setShow] = useState<'live' | 'closed' | 'all'>('live');
  const is = (q: Quote) => states.get(q.id)!,
    isLive = (q: Quote) => ['draft', 'approval', 'sent', 'expired'].includes(is(q)),
    rows = db.quotes.filter(q => show === 'all' || isLive(q) === (show === 'live')),
    done = db.quotes.filter(q => is(q) === 'accepted').length,
    lost = db.quotes.filter(q => is(q) === 'refused' || is(q) === 'expired').length;
  const columns: Column<Quote>[] = [
    { key: 'id', header: 'العرض', cell: q => <span className="num font-semibold">{q.id}</span>, sort: q => q.id },
    { key: 'd', header: 'التاريخ', hideSm: true, cell: q => fmtDateShort(q.date), sort: q => q.date },
    {
      key: 'c',
      header: 'لمن',
      cell: q => {
        const p = partyOf(db, q);
        return (
          <div>
            <div className="flex items-center gap-1.5 font-medium">
              {p?.name ?? '—'}
              {p?.lead && <Badge tone="gold">عميل محتمل</Badge>}
            </div>
            <div className="text-2xs text-ink-3">{orderBrief(q)}</div>
          </div>
        );
      },
      sort: q => partyOf(db, q)?.name ?? '',
    },
    { key: 'r', header: 'المندوب', hideSm: true, cell: q => rm.get(q.repId ?? '')?.name ?? '—' },
    {
      key: 'v',
      header: 'صالح حتى',
      cell: q => {
        const n = daysFromToday(q.validTo);
        return (
          <span className={cn(is(q) === 'sent' && n <= 2 && 'font-semibold text-warn')}>
            {fmtDateShort(q.validTo)}
            {is(q) === 'sent' && <span className="text-2xs text-ink-3"> ({relDays(n)})</span>}
          </span>
        );
      },
      sort: q => q.validTo,
    },
    {
      key: 's',
      header: 'الحالة',
      cell: q => <Badge tone={QUOTE_STATE[is(q)].tone}>{QUOTE_STATE[is(q)].label}</Badge>,
      sort: q => is(q),
    },
    { key: 't', header: 'الإجمالي', align: 'end', cell: q => <b>{money(total(q))}</b>, sort: total },
  ];
  return (
    <DataTable
      rows={rows}
      rowKey={q => q.id}
      rowTo={q => `/sales/quotes/${q.id}`}
      columns={columns}
      initialSort={{ key: 'id', dir: -1 }}
      search={q => `${q.id} ${partyOf(db, q)?.name ?? ''} ${rm.get(q.repId ?? '')?.name ?? ''} ${q.orderId ?? ''}`}
      searchPlaceholder="رقم العرض أو العميل أو المندوب..."
      empty={
        db.quotes.length ? (
          <Empty title="لا توجد عروض هنا" />
        ) : (
          <Empty
            icon={<FileText className="h-8 w-8" />}
            title="لا توجد عروض أسعار بعد"
            sub="اكتب عرض سعر لعميل أو لمحل لم يشترِ منكم بعد. يُطبع بشعار الشركة أو يُرسل واتساب، ويتحول لطلب بضغطة."
            action={empty}
          />
        )
      }
      toolbar={
        <>
          {done + lost > 0 && (
            <span className="text-xs text-ink-3">
              قبل العملاء {num(done)} من {num(done + lost)}
            </span>
          )}
          <Segmented
            size="sm"
            value={show}
            onChange={setShow}
            items={[
              { value: 'live', label: 'مفتوحة' },
              { value: 'closed', label: 'مغلقة' },
              { value: 'all', label: 'الكل' },
            ]}
          />
          <CsvButton
            name={`عروض-الأسعار-${TODAY}`}
            header={['العرض', 'التاريخ', 'العميل', 'المندوب', 'صالح حتى', 'الحالة', 'الأصناف', 'الإجمالي', 'الطلب', 'السبب']}
            rows={() =>
              rows.map(q => [
                q.id,
                q.date,
                partyOf(db, q)?.name,
                rm.get(q.repId ?? '')?.name,
                q.validTo,
                QUOTE_STATE[is(q)].label,
                q.lines.length,
                total(q),
                q.orderId,
                q.reason,
              ])
            }
          />
        </>
      }
    />
  );
}
