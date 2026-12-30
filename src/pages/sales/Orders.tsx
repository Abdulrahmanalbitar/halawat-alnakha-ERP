import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarDays, FileText, PackageCheck } from 'lucide-react';
import type { Quote, SalesOrder } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Card, DataTable, PageHeader, Tabs, type Column, type Tone, PageLink } from '../../components/ui';
import { ProductCell } from '../../components/common';
import { customerMap, productMap, repMap, stockByProduct } from '../../lib/selectors';
import { TODAY, fmtDate, fmtDateShort } from '../../lib/dates';
import { money, money0, num } from '../../lib/format';
import { hhmm } from './shared';

const COLS: { k: SalesOrder['status']; label: string; tone: Tone; next?: SalesOrder['status']; act?: string }[] = [
  { k: 'new', label: 'جديدة', tone: 'info', next: 'picking', act: 'بدء التجهيز' },
  { k: 'picking', label: 'قيد التجهيز', tone: 'gold', next: 'ready', act: 'جاهزة' },
  { k: 'ready', label: 'جاهزة للتسليم', tone: 'plum' },
  { k: 'delivered', label: 'مُسلّمة ومفوترة', tone: 'ok' },
];
const Q: Record<Quote['status'], { label: string; tone: Tone }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  sent: { label: 'مرسل', tone: 'info' },
  accepted: { label: 'مقبول', tone: 'ok' },
  expired: { label: 'منتهي', tone: 'bad' },
};
export default function Orders() {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    cm = customerMap(db),
    pm = productMap(db),
    rm = repMap(db),
    stock = stockByProduct(db);
  const [tab, setTab] = useState<'orders' | 'quotes'>('orders');
  const val = (l: { qty: number; price: number }[]) => l.reduce((s, x) => s + x.qty * x.price, 0) * 1.15;
  const cols: Column<Quote>[] = [
    { key: 'id', header: 'العرض', cell: q => <span className="num font-semibold">{q.id}</span> },
    { key: 'c', header: 'العميل', cell: q => cm.get(q.customerId)?.name },
    { key: 'd', header: 'التاريخ', cell: q => fmtDate(q.date), sort: q => q.date },
    {
      key: 'v',
      header: 'صالح حتى',
      cell: q => <span className={q.validTo < TODAY ? 'text-bad' : ''}>{fmtDate(q.validTo)}</span>,
    },
    { key: 'l', header: 'أصناف', align: 'center', cell: q => q.lines.length },
    { key: 't', header: 'الإجمالي', align: 'end', cell: q => <b>{money(val(q.lines))}</b>, sort: q => val(q.lines) },
    { key: 's', header: 'الحالة', cell: q => <Badge tone={Q[q.status].tone}>{Q[q.status].label}</Badge> },
    {
      key: 'a',
      header: '',
      cell: q =>
        q.status === 'sent' ? (
          <Button op="quoteToOrder" size="sm" variant="soft" onClick={() => act('quoteToOrder', { id: q.id })}>
            تحويل لطلب
          </Button>
        ) : null,
    },
  ];
  return (
    <div>
      <PageHeader crumbs={['المبيعات', 'الطلبات']} title="عروض الأسعار والطلبات" sub="من عرض السعر إلى التجهيز ثم الفاتورة" />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'orders', label: 'الطلبات', count: db.orders.filter(o => o.status !== 'delivered').length },
          { value: 'quotes', label: 'عروض الأسعار', count: db.quotes.length },
        ]}
      />
      {tab === 'quotes' ? (
        <DataTable
          empty="لا توجد عروض أسعار بعد"
          rows={db.quotes}
          columns={cols}
          rowKey={q => q.id}
          search={q => `${q.id} ${cm.get(q.customerId)?.name}`}
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLS.map(c => {
            const list = db.orders.filter(o => o.status === c.k);
            return (
              <div key={c.k} className="rounded-2xl bg-canvas p-2.5 ring-1 ring-line">
                <div className="mb-2 flex items-center justify-between px-1.5">
                  <Badge tone={c.tone} dot>
                    {c.label}
                  </Badge>
                  <span className="text-2xs text-ink-3">
                    {list.length} · {money0(list.reduce((s, o) => s + val(o.lines), 0))} ر.س
                  </span>
                </div>
                <div className="space-y-2">
                  {list.map(o => {
                    const short = o.lines.filter(l => stock.get(l.productId)!.sellable < l.qty);
                    return (
                      <Card key={o.id} className="!p-3">
                        <div className="flex items-center justify-between">
                          <span className="num text-xs font-semibold">{o.id}</span>
                          <span className="flex items-center gap-1 text-2xs text-ink-3">
                            <CalendarDays className="h-3 w-3" />
                            {fmtDateShort(o.deliveryDate)}
                          </span>
                        </div>
                        <PageLink
                          to={`/customers/${o.customerId}`}
                          className="mt-1 block text-sm font-semibold"
                          look="hover:underline"
                        >
                          {cm.get(o.customerId)?.name}
                        </PageLink>
                        <div className="text-2xs text-ink-3">{rm.get(o.repId)?.name}</div>
                        <div className="mt-2 space-y-1.5 border-t border-line pt-2">
                          {o.lines.map(l => (
                            <div key={l.productId} className="flex items-center justify-between gap-2 text-xs">
                              <ProductCell p={pm.get(l.productId)!} size={22} sub={<span>{num(l.qty)} كرتونة</span>} />
                              <span className="tabular-nums text-ink-3">{money0(l.qty * l.price)}</span>
                            </div>
                          ))}
                        </div>
                        {short.length > 0 && c.k !== 'delivered' && (
                          <div className="mt-2 rounded-lg bg-bad-bg px-2 py-1 text-2xs text-bad">
                            رصيد غير كافٍ: {short.map(l => pm.get(l.productId)!.name).join('، ')}
                          </div>
                        )}
                        <div className="mt-2.5 flex items-center justify-between">
                          <b className="text-sm tabular-nums">{money(val(o.lines))}</b>
                          {c.next ? (
                            <Button
                              op="orderStatus"
                              size="sm"
                              variant="soft"
                              icon={<ArrowLeft className="h-3.5 w-3.5" />}
                              onClick={() => act('orderStatus', { id: o.id, status: c.next })}
                            >
                              {c.act}
                            </Button>
                          ) : c.k === 'ready' ? (
                            <Button
                              op="orderInvoice"
                              size="sm"
                              variant="primary"
                              disabled={short.length > 0}
                              icon={<FileText className="h-3.5 w-3.5" />}
                              onClick={async () => {
                                const r = await act('orderInvoice', { id: o.id, time: hhmm() });
                                if (r.ok) nav(`/sales/invoices/${r.ref}`);
                              }}
                            >
                              إصدار فاتورة
                            </Button>
                          ) : (
                            <PackageCheck className="h-4 w-4 text-ok" />
                          )}
                        </div>
                      </Card>
                    );
                  })}
                  {!list.length && <div className="py-6 text-center text-2xs text-ink-4">لا توجد طلبات</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
