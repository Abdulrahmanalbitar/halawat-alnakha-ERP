import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, NotebookPen, PackageCheck, PackageOpen, Receipt } from 'lucide-react';
import type { Quote, SalesOrder } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, Empty } from '../../components/ui';
import { useRep } from '../../components/my/Frame';
import { Block, Chip, ChipRow, Find, Group, RootPage, Row, RowIcon } from '../../components/my/parts';
import { arCartons } from '../../lib/ar';
import { draftsOf } from '../../lib/basket';
import { TODAY, addDays, diffDays, fmtDateShort, relDays } from '../../lib/dates';
import { money0 } from '../../lib/format';
import { sumBy } from '../../lib/num';
import {
  QUOTE_STATE,
  cartonsIn,
  fillText,
  isOpen,
  leftOn,
  orderBrief,
  partyOf,
  quoteState,
  totalsOf,
} from '../../lib/salesOrders';
import { customerMap } from '../../lib/selectors';
import { finds } from '../../lib/words';

const TABS = { open: 'مفتوحة', quotes: 'عروض الأسعار', done: 'انتهت' };
type Tab = keyof typeof TABS;
/** How long an order that is over stays on this page. The customer's own page has all of them. */
const RECENT = 60;
const total = (x: Pick<SalesOrder, 'lines'>) => totalsOf(x.lines).total;

/** His orders and quotes: what can be delivered, what the warehouse prepares, and what a customer still thinks about. */
export default function Orders() {
  const db = useDB(),
    rep = useRep(),
    nav = useNavigate(),
    cm = customerMap(db),
    [params, setParams] = useSearchParams(),
    [q, setQ] = useState(''),
    asked = params.get('tab') as Tab,
    tab: Tab = asked in TABS ? asked : 'open',
    has = finds(q),
    name = (x: { customerId?: string; leadId?: string }) => partyOf(db, x)?.name ?? '—',
    hit = (x: { id: string; customerId?: string; leadId?: string }) => has(`${x.id} ${name(x)}`),
    orders = db.orders.filter(hit),
    open = orders.filter(isOpen).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate) || a.id.localeCompare(b.id)),
    ready = open.filter(o => o.status === 'ready'),
    back = open.filter(o => o.status === 'new' && o.steps?.at(-1)?.what === 'back'),
    going = open.filter(o => o.status !== 'ready' && !back.includes(o)),
    quotes = db.quotes.filter(hit).map(x => ({ x, state: quoteState(db, x) })),
    live = quotes.filter(y => ['draft', 'approval', 'sent', 'expired'].includes(y.state)),
    over = [...orders.filter(o => !isOpen(o)).map(o => ({ o, on: leftOn(o) }))]
      .filter(x => q || x.on >= addDays(TODAY, -RECENT))
      .sort((a, b) => b.on.localeCompare(a.on) || b.o.id.localeCompare(a.o.id)),
    drafts = draftsOf(db, rep.id);
  const due = (o: SalesOrder) => {
    const n = diffDays(o.deliveryDate, TODAY);
    return n < 0 ? (
      <span className="font-medium text-bad">موعده {relDays(n)}</span>
    ) : (
      <>تسليم {n < 2 ? relDays(n) : fmtDateShort(o.deliveryDate)}</>
    );
  };
  const order = (o: SalesOrder) => {
    const f = fillText(db, o);
    return (
      <Row
        key={o.id}
        icon={
          <RowIcon tone={o.status === 'ready' ? (f?.tone === 'bad' ? 'bad' : 'ok') : back.includes(o) ? 'warn' : 'plum'}>
            {o.status === 'ready' ? <PackageCheck /> : <PackageOpen />}
          </RowIcon>
        }
        title={cm.get(o.customerId)?.name ?? '—'}
        sub={
          <>
            {due(o)} · {arCartons(cartonsIn(o.lines))}
            {f && f.tone !== 'ok' && <span className={f.tone === 'bad' ? 'text-bad' : 'text-ink-3'}> · {f.text}</span>}
          </>
        }
        end={money0(total(o))}
        onClick={() => nav(`/my/orders/${o.id}`)}
      />
    );
  };
  const quote = ({ x, state }: { x: Quote; state: (typeof live)[number]['state'] }) => (
    <Row
      key={x.id}
      icon={
        <RowIcon tone={state === 'sent' ? 'info' : state === 'approval' ? 'gold' : 'neutral'}>
          <FileText />
        </RowIcon>
      }
      title={name(x)}
      sub={
        <>
          {QUOTE_STATE[state].label}
          {state === 'sent' && ` · ينتهي ${relDays(diffDays(x.validTo, TODAY))}`}
        </>
      }
      end={money0(total(x))}
      onClick={() => nav(`/my/orders/${x.id}`)}
    />
  );
  const group = (title: string, rows: SalesOrder[]) =>
    rows.length > 0 && (
      <>
        <Group action={<span className="text-[13px] tabular-nums text-ink-3">{money0(sumBy(rows, total))} ر.س</span>}>
          {title}
        </Group>
        <Block flush className="divide-y divide-line overflow-hidden">
          {rows.map(order)}
        </Block>
      </>
    );
  return (
    <RootPage
      title="الطلبات"
      top={
        <div className="space-y-2.5">
          <Find dark value={q} onChange={setQ} placeholder="اسم العميل أو رقم الطلب" />
          <ChipRow>
            {(Object.keys(TABS) as Tab[]).map(k => (
              <Chip
                key={k}
                dark
                on={tab === k}
                count={k === 'open' ? open.length : k === 'quotes' ? live.length : undefined}
                onClick={() => setParams(k === 'open' ? {} : { tab: k }, { replace: true })}
              >
                {TABS[k]}
              </Chip>
            ))}
          </ChipRow>
        </div>
      }
    >
      {tab === 'open' && (
        <>
          {!q && drafts.length > 0 && (
            <>
              <Group className="!mt-0">لم تكتمل</Group>
              <Block flush className="mb-5 divide-y divide-line overflow-hidden">
                {drafts.map(d => (
                  <Row
                    key={`${d.kind}-${d.customerId ?? d.leadId}`}
                    icon={
                      <RowIcon tone="gold">
                        <NotebookPen />
                      </RowIcon>
                    }
                    title={name(d)}
                    sub={`${d.kind === 'quote' ? 'عرض سعر' : 'طلب'} · ${arCartons(sumBy(d.wants, w => w.qty))} · كتبته ${d.at.slice(0, 10) === TODAY ? d.at.slice(11) : 'أمس'}`}
                    onClick={() =>
                      nav(
                        `/my/order?${d.kind === 'quote' ? 'kind=quote&' : ''}${d.customerId ? `customer=${d.customerId}` : `lead=${d.leadId}`}`,
                      )
                    }
                  />
                ))}
              </Block>
            </>
          )}
          <div className="[&>*:first-child]:!mt-0">
            {group('أرجعها المستودع', back)}
            {group('جاهزة للتسليم', ready)}
            {group('عند المستودع', going)}
          </div>
          {!open.length && (
            <Empty
              icon={<PackageOpen className="h-8 w-8" />}
              title={q ? 'لا يوجد طلب بهذا الاسم أو الرقم' : 'لا توجد طلبات مفتوحة'}
              sub={q ? undefined : 'سجّل طلب العميل من زر +، ويصل المستودع في لحظته'}
            />
          )}
        </>
      )}
      {tab === 'quotes' &&
        (live.length ? (
          <Block flush className="divide-y divide-line overflow-hidden">
            {live.map(quote)}
          </Block>
        ) : (
          <Empty
            icon={<FileText className="h-8 w-8" />}
            title={q ? 'لا يوجد عرض بهذا الاسم أو الرقم' : 'لا توجد عروض أسعار تنتظر'}
            sub={q ? undefined : 'اكتب عرض سعر من زر +، وأرسله للعميل بالواتساب'}
          />
        ))}
      {tab === 'done' &&
        (over.length ? (
          <Block flush className="divide-y divide-line overflow-hidden">
            {over.map(({ o, on }) => (
              <Row
                key={o.id}
                icon={
                  <RowIcon tone={o.status === 'delivered' ? 'ok' : 'neutral'}>
                    <Receipt />
                  </RowIcon>
                }
                title={cm.get(o.customerId)?.name ?? '—'}
                sub={`${fmtDateShort(on)} · ${orderBrief(o)}`}
                end={money0(total(o))}
                endSub={o.status === 'cancelled' ? <Badge tone="neutral">ملغى</Badge> : undefined}
                onClick={() => nav(`/my/orders/${o.id}`)}
              />
            ))}
          </Block>
        ) : (
          <Empty icon={<Receipt className="h-8 w-8" />} title="لا توجد طلبات انتهت في آخر شهرين" />
        ))}
    </RootPage>
  );
}
