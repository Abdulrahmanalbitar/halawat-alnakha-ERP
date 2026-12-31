import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useDB } from '../../data/store';
import { Badge, Button, Card, DataTable, Empty, PageHeader, Progress, Segmented, Stat, type Column } from '../../components/ui';
import type { Shipment } from '../../data/types';
import { SHIP_STATUS, expTone, shipTone } from './shared';
import { landedCost } from '../../data/engine';
import { daysFromToday, diffDays, fmtDate } from '../../lib/dates';
import { compact, money0, num, pct, signed } from '../../lib/format';
import { isHeld } from '../../lib/selectors';
import { firstExpiry, travelled, truckOf, whereIs } from '../../lib/shipments';

export default function ShipmentsList() {
  const db = useDB();
  const nav = useNavigate();
  const [f, setF] = useState<'all' | 'active' | 'delivered'>('all');
  const rows = db.shipments.filter(s => f === 'all' || (f === 'delivered') === (s.status === 'delivered'));
  const lc = useMemo(() => new Map(db.shipments.map(s => [s.id, landedCost(db, s)])), [db]);
  const done = db.shipments.filter(s => s.status === 'delivered' && s.deliveredDate);
  const avgDays = done.reduce((a, s) => a + diffDays(s.deliveredDate!, s.departDate), 0) / Math.max(1, done.length);
  const cols: Column<Shipment>[] = [
    { key: 'id', header: 'الشحنة', cell: s => <span className="num font-semibold">{s.id}</span>, sort: s => s.id },
    {
      key: 'sup',
      header: 'المصدر',
      cell: s => (
        <div>
          <div>{db.suppliers.find(x => x.id === s.supplierId)?.name}</div>
          <div className="text-2xs text-ink-3">{s.origin}</div>
        </div>
      ),
    },
    {
      key: 'st',
      header: 'الحالة',
      cell: s => (
        <div>
          <Badge tone={SHIP_STATUS[s.status].tone} dot>
            {SHIP_STATUS[s.status].label}
          </Badge>
          {s.status !== 'delivered' && <div className="mt-0.5 text-2xs text-ink-3">{whereIs(s)}</div>}
        </div>
      ),
    },
    {
      key: 'pr',
      header: 'التقدم',
      width: 150,
      cell: s => (
        <div className="flex items-center gap-2">
          <Progress value={travelled(s)} tone={s.status === 'delivered' ? 'ok' : shipTone(s) === 'ok' ? 'plum' : shipTone(s)} />
          <span className="text-2xs tabular-nums">{Math.round(travelled(s) * 100)}%</span>
        </div>
      ),
    },
    { key: 'dep', header: 'التحميل', cell: s => fmtDate(s.departDate), sort: s => s.departDate },
    { key: 'eta', header: 'الوصول', cell: s => (isHeld(s) ? 'بعد الفسح' : fmtDate(s.deliveredDate ?? s.eta)), sort: s => s.eta },
    { key: 'ct', header: 'كراتين', align: 'end', cell: s => num(s.cartons), sort: s => s.cartons },
    {
      key: 'exp',
      header: 'أقرب انتهاء',
      cell: s => {
        const first = firstExpiry(s);
        return first ? (
          <Badge tone={s.status === 'delivered' ? 'neutral' : expTone(daysFromToday(first))}>{fmtDate(first)}</Badge>
        ) : (
          <span className="text-2xs text-warn">غير مكتوب</span>
        );
      },
      sort: s => firstExpiry(s) ?? '',
    },
    {
      key: 'val',
      op: 'cost',
      header: 'التكلفة الواصلة',
      align: 'end',
      cell: s => money0(lc.get(s.id)!.total),
      sort: s => lc.get(s.id)!.total,
    },
    { key: 'up', op: 'cost', header: 'نسبة المصاريف', align: 'end', cell: s => signed(lc.get(s.id)!.uplift, pct) },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['العمليات', 'الشحنات']}
        title="كل الشحنات"
        sub="من المصنع في سوريا حتى الاستلام في المستودع"
        actions={
          <>
            <Segmented
              value={f}
              onChange={setF}
              items={[
                { value: 'all', label: 'الكل' },
                { value: 'active', label: 'نشطة' },
                { value: 'delivered', label: 'مستلمة' },
              ]}
            />
            <Button op="shipmentSave" variant="primary" onClick={() => nav('/shipments/new')} icon={<Plus className="h-4 w-4" />}>
              شحنة جديدة
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-5">
        <Stat label="شحنات نشطة" value={db.shipments.filter(s => s.status !== 'delivered').length} />
        <Stat label="مستلمة منذ البداية" value={done.length} />
        <Stat label="متوسط مدة الرحلة" value={done.length ? avgDays.toFixed(1) : '—'} unit={done.length ? 'يوم' : undefined} />
        <Stat
          label="كراتين في الطريق"
          value={num(db.shipments.filter(s => s.status !== 'delivered').reduce((a, s) => a + s.cartons, 0))}
        />
        <Stat
          op="cost"
          label="قيمة البضاعة في الطريق"
          value={compact(db.shipments.filter(s => s.status !== 'delivered').reduce((a, s) => a + lc.get(s.id)!.total, 0))}
          unit="ر.س"
        />
      </Card>
      <DataTable
        rows={rows}
        columns={cols}
        rowKey={s => s.id}
        rowTo={s => `/shipments/${s.id}`}
        search={s => `${s.id} ${s.origin} ${truckOf(s).driver} ${s.truckSa.driver} ${s.declarationNo ?? ''}`}
        searchPlaceholder="رقم الشحنة أو السائق..."
        empty={
          <Empty
            title="لا توجد شحنات"
            sub="يظهر هنا سجل كل شحنة من المصنع في سوريا حتى الاستلام في المستودع مع تكلفتها الواصلة"
            action={
              <Button
                op="shipmentSave"
                variant="primary"
                onClick={() => nav('/shipments/new')}
                icon={<Plus className="h-4 w-4" />}
              >
                أول شحنة
              </Button>
            }
          />
        }
      />
    </div>
  );
}
