import { useMemo } from 'react';
import type { Batch, Lead } from '../../data/types';
import { useDB, useOpens } from '../../data/store';
import { Badge, Card, CardHeader, DataTable, PageLink } from '../ui';
import { arCartons } from '../../lib/ar';
import { fmtDate, fmtDateShort } from '../../lib/dates';
import { money, money0, num } from '../../lib/format';
import { QUOTE_STATE, isOpen, orderBrief, partyOf, promised, quoteState, shortages, totalsOf } from '../../lib/salesOrders';
import { customerMap, stockByProduct } from '../../lib/selectors';
import { DueDate, OrderBadge } from './parts';

/** The page of an order for whoever asks: the seller's, or the warehouse's without prices. */
export function useOrderPage() {
  const opens = useOpens();
  return (id: string) => (opens('/sales/orders') ? `/sales/orders/${id}` : `/inventory/picking/${id}`);
}
/** Open orders that hold an item or wait for it, the one that is due first in front. Nothing is shown when nobody asks for it. */
export function ItemOrders({ productId }: { productId: string }) {
  const db = useDB(),
    page = useOrderPage(),
    list = db.orders
      .filter(o => isOpen(o) && o.lines.some(l => l.productId === productId))
      .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate) || a.id.localeCompare(b.id));
  if (!list.length) return null;
  const waits = promised(db).get(productId) ?? 0,
    held = stockByProduct(db).get(productId)?.held ?? 0,
    short = shortages(db).get(productId) ?? 0;
  return (
    <Card>
      <CardHeader
        title="طلبات العملاء على هذا الصنف"
        sub={[
          held && `${arCartons(held)} مجهّزة ومحجوزة`,
          waits && `${arCartons(waits)} تنتظر التجهيز`,
          short && `ينقصها ${arCartons(short)}`,
        ]
          .filter(Boolean)
          .join('، ')}
      />
      <DataTable
        rows={list}
        rowKey={o => o.id}
        rowTo={o => page(o.id)}
        pageSize={6}
        dense
        columns={[
          { key: 'i', header: 'الطلب', cell: o => <span className="num font-medium">{o.id}</span> },
          { key: 'c', header: 'العميل', cell: o => customerMap(db).get(o.customerId)?.name ?? '—' },
          { key: 'd', header: 'التسليم', cell: o => <DueDate o={o} className="text-xs" /> },
          { key: 's', header: 'الحالة', cell: o => <OrderBadge o={o} /> },
          {
            key: 'q',
            header: 'كرتونة',
            align: 'end',
            cell: o => <b className="tabular-nums">{num(o.lines.find(l => l.productId === productId)!.qty)}</b>,
          },
        ]}
      />
    </Card>
  );
}
/** The orders for which cartons of a batch stand aside. */
export function BatchHolds({ b }: { b: Batch }) {
  const db = useDB(),
    page = useOrderPage(),
    list = db.orders.flatMap(o =>
      o.status === 'ready' ? (o.picks ?? []).filter(x => x.batchId === b.id).map(x => ({ o, qty: x.qty })) : [],
    );
  if (!b.held || !list.length) return null;
  return (
    <div className="rounded-xl border border-line">
      <div className="flex items-center justify-between border-b border-line px-3 py-2 text-xs">
        <span className="font-semibold">محجوز لطلبات جاهزة</span>
        <b className="tabular-nums">{arCartons(b.held)}</b>
      </div>
      <div className="divide-y divide-line px-3">
        {list.map(({ o, qty }) => (
          <PageLink
            key={o.id}
            to={page(o.id)}
            className="flex w-full items-center justify-between gap-3 py-2 text-right text-xs"
            look="hover:bg-canvas/60"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{customerMap(db).get(o.customerId)?.name}</span>
              <span className="num text-2xs text-ink-3">{o.id}</span>
            </span>
            <DueDate o={o} className="text-2xs" />
            <b className="tabular-nums">{num(qty)}</b>
          </PageLink>
        ))}
      </div>
    </div>
  );
}

/** The quotes and orders of one customer, the newest first. What he was offered as a lead belongs to him too. */
export function CustomerDeals({ id }: { id: string }) {
  const db = useDB(),
    rows = useMemo(
      () =>
        [
          ...db.orders.filter(o => o.customerId === id).map(o => ({ id: o.id, date: o.date, order: o, lines: o.lines })),
          ...db.quotes
            .filter(q => partyOf(db, q)?.customer?.id === id)
            .map(q => ({ id: q.id, date: q.date, quote: q, order: undefined, lines: q.lines })),
        ].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
      [db, id],
    );
  return (
    <DataTable
      rows={rows}
      rowKey={x => x.id}
      rowTo={x => (x.order ? `/sales/orders/${x.id}` : `/sales/quotes/${x.id}`)}
      pageSize={14}
      dense
      empty="لا توجد عروض أسعار ولا طلبات لهذا العميل بعد"
      columns={[
        {
          key: 'i',
          header: 'المستند',
          cell: x => (
            <div>
              <div className="num font-medium">{x.id}</div>
              <div className="text-2xs text-ink-3">{x.order ? 'طلب' : 'عرض سعر'}</div>
            </div>
          ),
        },
        { key: 'd', header: 'التاريخ', cell: x => fmtDate(x.date), sort: x => x.date },
        { key: 'l', header: 'ما فيه', hideSm: true, cell: x => <span className="text-xs text-ink-2">{orderBrief(x)}</span> },
        {
          key: 's',
          header: 'الحالة',
          cell: x => {
            if (x.order) return <OrderBadge o={x.order} />;
            const s = QUOTE_STATE[quoteState(db, x.quote)];
            return <Badge tone={s.tone}>{s.label}</Badge>;
          },
        },
        {
          key: 't',
          header: 'الإجمالي',
          align: 'end',
          cell: x => money(totalsOf(x.lines).total),
          sort: x => totalsOf(x.lines).total,
        },
      ]}
    />
  );
}

/** What a lead was offered so far, on a few lines. */
export function LeadQuotes({ lead }: { lead: Lead }) {
  const db = useDB(),
    list = db.quotes.filter(q => q.leadId === lead.id);
  if (!list.length) return <div className="rounded-xl bg-canvas py-4 text-center text-xs text-ink-3">لم يُرسل له عرض سعر بعد</div>;
  return (
    <div className="divide-y divide-line rounded-xl border border-line">
      {list.map(q => {
        const s = QUOTE_STATE[quoteState(db, q)];
        return (
          <PageLink
            key={q.id}
            to={`/sales/quotes/${q.id}`}
            className="flex w-full items-center gap-3 px-3 py-2 text-right"
            look="hover:bg-canvas"
          >
            <span className="min-w-0 flex-1">
              <span className="num block text-sm font-medium">{q.id}</span>
              <span className="block text-2xs text-ink-3">
                {fmtDateShort(q.date)} · {orderBrief(q)}
              </span>
            </span>
            <Badge tone={s.tone}>{s.label}</Badge>
            <b className="text-sm tabular-nums">{money0(totalsOf(q.lines).total)}</b>
          </PageLink>
        );
      })}
    </div>
  );
}
