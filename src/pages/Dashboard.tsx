import { useState } from 'react';
import { useDB } from '../data/store';
import { Segmented, Stat } from '../components/ui';
import { cashPosition, collectionsBetween, expiryRows, salesBetween, stockByProduct } from '../lib/selectors';
import { D, TODAY, dayName, fmtDate } from '../lib/dates';
import { arCount, arInvoices } from '../lib/ar';
import { compact, num, pct } from '../lib/format';
import { sumBy } from '../lib/num';
import { Attention } from './dashboard/Attention';
import { ExpiryCard } from './dashboard/ExpiryCard';
import { PlanCard } from './dashboard/PlanCard';
import { DailySales, LatestInvoices, Network } from './dashboard/SalesCards';
import { Setup } from './dashboard/Setup';
import { AgingCard, Brief, CashCard, DocsCard, LowStockCard } from './dashboard/SideCards';
import { TruckCard } from './dashboard/TruckCard';

const greet = () => (new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير');
const SPAN = { today: 0, week: 6, month: 29 };

export default function Dashboard() {
  const db = useDB(),
    own = db.mode === 'company';
  const [period, setPeriod] = useState<keyof typeof SPAN>('month'),
    [shipId, setShipId] = useState('SH-2026-031');
  const span = SPAN[period],
    cur = salesBetween(db, D(-span), TODAY),
    prev = salesBetween(db, D(-span * 2 - 1), D(-span - 1)),
    delta = prev.net ? cur.net / prev.net - 1 : 0,
    cash = cashPosition(db),
    stock = [...stockByProduct(db).values()],
    exp = expiryRows(db),
    expired = exp.filter(x => x.bucket === 'expired').length,
    soon = exp.filter(x => x.bucket !== 'expired' && x.bucket !== 'ok');
  // Below the two-column width the page is one stream, and the truck comes before the figures.
  return (
    <div className="max-xl:flex max-xl:flex-col max-xl:gap-4">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3 max-xl:-order-4 max-xl:mb-0">
        <div>
          <div className="text-2xs text-ink-3">
            {dayName(TODAY)} {fmtDate(TODAY)}
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight">
            {greet()}
            {!own && `، ${db.me.name.split(' ')[0]}`}
          </h1>
          <div className="text-sm text-ink-3">هذا ما يحتاج انتباهك في عمليات اليوم.</div>
        </div>
        <Segmented
          value={period}
          onChange={setPeriod}
          items={[
            { value: 'today', label: 'اليوم' },
            { value: 'week', label: '7 أيام' },
            { value: 'month', label: '30 يوماً' },
          ]}
        />
      </div>

      {own && <Setup className="mb-5 max-xl:-order-3 max-xl:mb-0" />}

      <div className="mb-5 grid grid-cols-2 gap-x-6 gap-y-5 border-y border-line-2 py-4 max-xl:-order-1 max-xl:mb-0 md:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="صافي المبيعات"
          value={compact(cur.net)}
          unit="ر.س"
          delta={prev.net ? `${delta >= 0 ? '+' : ''}${pct(delta)}` : undefined}
          deltaTone={delta >= 0 ? 'ok' : 'bad'}
          hint={cur.count ? arInvoices(cur.count) : 'لا فواتير في الفترة'}
        />
        <Stat
          label="التحصيلات"
          value={compact(collectionsBetween(db, D(-span), TODAY))}
          unit="ر.س"
          hint="نقد ومدى وتحويل وشيكات"
        />
        <Stat label="هامش الربح" value={cur.net ? pct(cur.margin) : '—'} hint="بعد التكلفة الواصلة" />
        <Stat label="النقد والبنوك" value={compact(cash.total)} unit="ر.س" hint={`${cash.rows.length} حسابات`} />
        <Stat
          label="قيمة المخزون"
          value={compact(sumBy(stock, x => x.value))}
          unit="ر.س"
          hint={`${num(sumBy(stock, x => x.qty))} كرتونة`}
        />
        <Stat
          label="تنتهي خلال 90 يوماً"
          value={soon.length}
          unit={arCount(soon.length, ['دفعة', 'دفعة', 'دفعات', 'دفعة']).replace(/^[\d,]+ /, '')}
          delta={expired ? `${expired} منتهية` : undefined}
          deltaTone="bad"
          hint={`بقيمة ${compact(sumBy(soon, x => x.b.qty * x.b.unitCost))} ر.س`}
        />
      </div>

      <div className="max-xl:contents xl:grid xl:grid-cols-[minmax(0,1.75fr)_minmax(330px,1fr)] xl:gap-4">
        <div className="max-xl:contents xl:space-y-4">
          <TruckCard shipId={shipId} onShip={setShipId} className="max-xl:-order-2" />
          <PlanCard />
          <ExpiryCard />
          {db.invoices.length > 0 ? (
            <>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <DailySales />
                <Network onShip={setShipId} />
              </div>
              <LatestInvoices />
            </>
          ) : (
            db.shipments.some(s => s.status !== 'delivered') && <Network onShip={setShipId} />
          )}
        </div>
        <div className="space-y-4">
          {own ? <Attention /> : <Brief />}
          <CashCard />
          <AgingCard />
          <LowStockCard />
          <DocsCard />
        </div>
      </div>
    </div>
  );
}
