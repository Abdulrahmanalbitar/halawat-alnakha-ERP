import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, PackageOpen } from 'lucide-react';
import type { SalesOrder } from '../../data/types';
import { useDB, useMay } from '../../data/store';
import { Button, Card, Empty, PageHeader, PageLink, Stat, Tabs } from '../../components/ui';
import { DueDate, FillBadge, OrderBadge } from '../../components/orders/parts';
import { arCartons } from '../../lib/ar';
import { TODAY } from '../../lib/dates';
import { num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { cartonsIn, fillOf, orderBrief, partyOf, waiting } from '../../lib/salesOrders';

/** The orders that the warehouse has to prepare, in the order in which they are due. It names no prices. */
export default function Picking() {
  const db = useDB(),
    [tab, setTab] = useState<'waiting' | 'ready'>('waiting');
  const todo = waiting(db),
    ready = db.orders.filter(o => o.status === 'ready').sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate)),
    now = todo.filter(o => o.deliveryDate <= TODAY).length,
    can = todo.filter(o => fillOf(db, o)?.state === 'here').length,
    list = tab === 'waiting' ? todo : ready;
  return (
    <div>
      <PageHeader
        crumbs={['المخزون']}
        title="تجهيز الطلبات"
        sub="من أي رف ومن أي دفعة، والأقرب انتهاءً أولاً. الكراتين المجهزة تُحجز لصاحبها ولا تُباع لغيره"
      />
      <Card className="mb-4 grid grid-cols-2 gap-5 md:grid-cols-4">
        <Stat label="بانتظار التجهيز" value={num(todo.length)} hint={arCartons(sumBy(todo, o => cartonsIn(o.lines)))} />
        <Stat label="تسليمها اليوم أو قبله" value={<span className={now ? 'text-bad' : ''}>{num(now)}</span>} />
        <Stat label="بضاعتها موجودة" value={num(can)} hint="تُجهّز كاملة الآن" />
        <Stat
          label="جاهزة للتسليم"
          value={num(ready.length)}
          hint={`${arCartons(sumBy(ready, o => cartonsIn(o.lines)))} محجوزة`}
        />
      </Card>
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'waiting', label: 'بانتظار التجهيز', count: todo.length },
          { value: 'ready', label: 'جاهزة', count: ready.length },
        ]}
      />
      {list.length ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map(o => (
            <Job key={o.id} o={o} />
          ))}
        </div>
      ) : (
        <Card>
          <Empty
            icon={<ClipboardCheck className="h-8 w-8" />}
            title={tab === 'waiting' ? 'لا توجد طلبات تنتظر التجهيز' : 'لا توجد طلبات جاهزة'}
            sub={
              tab === 'waiting'
                ? 'عندما يُسجّل طلب من المبيعات يظهر هنا مع المواقع والدفعات التي يُجهّز منها'
                : 'الطلب الذي يُجهّز يبقى هنا إلى أن تخرج بضاعته مع الفاتورة'
            }
          />
        </Card>
      )}
    </div>
  );
}

function Job({ o }: { o: SalesOrder }) {
  const db = useDB(),
    may = useMay(),
    nav = useNavigate(),
    p = partyOf(db, o),
    to = `/inventory/picking/${o.id}`,
    whole = fillOf(db, o)?.state === 'here';
  return (
    <Card className="flex flex-col">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs">
          <PageLink to={to} className="num font-semibold" look="hover:underline">
            {o.id}
          </PageLink>
          <OrderBadge o={o} />
        </span>
        <DueDate o={o} className="text-xs" />
      </div>
      <div className="mt-2 text-sm font-semibold">{p?.name}</div>
      <div className="text-xs text-ink-3">{[p?.place, orderBrief(o)].filter(Boolean).join(' · ')}</div>
      <div className="mt-2">
        <FillBadge o={o} />
      </div>
      {o.note && <div className="mt-2 rounded-lg bg-gold-50 px-2.5 py-1.5 text-xs leading-5 text-gold-700">{o.note}</div>}
      <div className="mt-auto pt-3">
        <Button
          className="w-full"
          variant={o.status === 'ready' ? 'outline' : whole ? 'primary' : 'soft'}
          icon={<PackageOpen className="h-4 w-4" />}
          onClick={() => nav(to)}
        >
          {o.status === 'ready'
            ? 'سند التسليم'
            : !may('orderPick')
              ? 'قائمة التجهيز'
              : o.status === 'picking'
                ? 'متابعة التجهيز'
                : 'تجهيز الطلب'}
        </Button>
      </div>
    </Card>
  );
}
