import { useNavigate } from 'react-router-dom';
import { MapPin, TrendingUp, Truck } from 'lucide-react';
import { useDB, useOpens } from '../../data/store';
import { Badge, Button, Card, CardHeader, Empty, cn } from '../../components/ui';
import { BarChart, HBars } from '../../components/charts';
import { RegionMap } from '../../components/map/RegionMap';
import { mapTruck } from '../shipments/shared';
import { zatcaOf } from '../sales/shared';
import { customerMap, salesByDay } from '../../lib/selectors';
import { TODAY, addDays, dayName, fmtDateShort, parse } from '../../lib/dates';
import { arCount, arInvoices } from '../../lib/ar';
import { money, money0 } from '../../lib/format';
import { sumBy } from '../../lib/num';

export function DailySales() {
  const days = salesByDay(useDB(), 14);
  return (
    <Card>
      <CardHeader
        icon={<TrendingUp className="h-4 w-4" />}
        title="المبيعات آخر 14 يوماً"
        sub={`${money0(sumBy(days, d => d.total))} ر.س شاملة الضريبة`}
      />
      <BarChart
        height={190}
        data={days.map(d => ({ label: String(parse(d.date).getDate()), value: d.total, sub: d.date }))}
        highlight={13}
        tip={d => (
          <>
            <b>
              {dayName(d.sub!)} {fmtDateShort(d.sub)}
            </b>
            <div>{money(d.value)} ر.س</div>
          </>
        )}
      />
    </Card>
  );
}
/** Trucks on the map while a shipment is on the road; otherwise where the last month's sales went. */
export function Network({ onShip }: { onShip: (id: string) => void }) {
  const db = useDB(),
    nav = useNavigate(),
    live = db.shipments.filter(s => s.status !== 'delivered');
  if (!live.length) return <CitySales />;
  return (
    <Card>
      <CardHeader
        icon={<Truck className="h-4 w-4" />}
        title={live.some(s => s.feed) ? 'الشبكة المباشرة' : 'الشاحنات على الخريطة'}
        sub={arCount(live.length, ['شحنة نشطة', 'شحنتان نشطتان', 'شحنات نشطة', 'شحنة نشطة'])}
        actions={
          <Button op="shipments.view" size="sm" onClick={() => nav('/shipments')}>
            التتبع
          </Button>
        }
      />
      <RegionMap
        height={190}
        trucks={live.map(x => ({ ...mapTruck(x), label: x.id.slice(-3) }))}
        onSelect={onShip}
        showLabels={false}
      />
    </Card>
  );
}
function CitySales() {
  const db = useDB(),
    cm = customerMap(db),
    from = addDays(TODAY, -29),
    m = new Map<string, { v: number; n: number }>();
  for (const i of db.invoices) {
    if (i.opening || i.status !== 'posted' || i.date < from) continue;
    const k = cm.get(i.customerId)?.city || 'غير محددة',
      x = m.get(k) ?? { v: 0, n: 0 };
    m.set(k, { v: x.v + i.net, n: x.n + 1 });
  }
  const rows = [...m].sort((a, b) => b[1].v - a[1].v).slice(0, 6);
  return (
    <Card>
      <CardHeader icon={<MapPin className="h-4 w-4" />} title="المبيعات حسب المدينة" sub="آخر 30 يوماً، بدون الضريبة" />
      {rows.length ? (
        <HBars rows={rows.map(([label, x]) => ({ label, value: Math.round(x.v), sub: arInvoices(x.n) }))} format={money0} />
      ) : (
        <Empty title="لا توجد مبيعات في هذه الفترة" />
      )}
    </Card>
  );
}
export function LatestInvoices() {
  const db = useDB(),
    nav = useNavigate(),
    opens = useOpens()('/sales/invoices'),
    cm = customerMap(db);
  return (
    <Card>
      <CardHeader
        title="آخر الفواتير"
        actions={
          <Button op="sales.view" size="sm" onClick={() => nav('/sales/invoices')}>
            كل الفواتير
          </Button>
        }
      />
      <table className="w-full text-sm">
        <tbody>
          {db.invoices
            .slice(-6)
            .reverse()
            .map(i => (
              <tr
                key={i.id}
                onClick={opens ? () => nav(`/sales/invoices/${i.id}`) : undefined}
                className={cn('border-t border-line first:border-0', opens && 'cursor-pointer hover:bg-canvas/60')}
              >
                <td className="num py-2 text-xs font-medium">{i.id}</td>
                <td className="py-2">{cm.get(i.customerId)?.name}</td>
                <td className="hidden py-2 text-xs text-ink-3 md:table-cell">
                  {fmtDateShort(i.date)} {!i.opening && <span className="num">{i.time}</span>}
                </td>
                <td className="py-2">
                  <Badge tone={zatcaOf(i).tone}>{zatcaOf(i).label}</Badge>
                </td>
                <td className="py-2 text-left font-semibold tabular-nums">{money(i.total)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </Card>
  );
}
