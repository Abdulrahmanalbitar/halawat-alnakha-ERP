import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import type { PurchaseOrder } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, Button, Card, DataTable, PageHeader, Segmented, Stat, type Column } from '../../components/ui';
import { ModuleSuggestions } from '../../components/ai';
import { supplierMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { compact, money0, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { orderCartons, orderOpen, orderReady, orderUsd } from '../../lib/orders';
import { NewOrder } from './NewOrder';
import { OrderDrawer } from './OrderDrawer';
import { PO_STATUS } from './kinds';

export default function PurchaseOrders() {
  const db = useDB(),
    nav = useNavigate(),
    sm = supplierMap(db);
  const [sp, setSp] = useSearchParams();
  const [f, setF] = useState<'all' | 'open' | 'pending' | 'received'>('all');
  const [openId, setOpen] = useState<string | null>(null);
  const rows = db.pos.filter(p => f === 'all' || (f === 'open' ? orderOpen(p) : p.status === f));
  const po = db.pos.find(p => p.id === openId);
  const cols: Column<PurchaseOrder>[] = [
    { key: 'id', header: 'الأمر', cell: p => <span className="num font-semibold">{p.id}</span>, sort: p => p.id },
    {
      key: 's',
      header: 'المورد',
      cell: p => (
        <div>
          <div className="font-medium">{sm.get(p.supplierId)?.name}</div>
          <div className="text-2xs text-ink-3">{sm.get(p.supplierId)?.city}</div>
        </div>
      ),
      sort: p => sm.get(p.supplierId)?.name ?? '',
    },
    { key: 'd', header: 'التاريخ', cell: p => fmtDate(p.date), sort: p => p.date },
    { key: 'e', header: 'الوصول المتوقع', cell: p => fmtDate(p.expectedDate), hideSm: true },
    { key: 'l', header: 'الأصناف', align: 'center', cell: p => p.lines.length },
    { key: 'q', header: 'كراتين', align: 'end', cell: p => num(orderCartons(p)) },
    { key: 'u', header: 'القيمة $', align: 'end', cell: p => <b>{money0(orderUsd(p))}</b>, sort: orderUsd },
    {
      key: 'sh',
      header: 'الشحنة',
      cell: p =>
        p.shipmentId ? (
          <button
            className="num text-xs text-plum-700 hover:underline"
            onClick={e => {
              e.stopPropagation();
              nav(`/shipments/${p.shipmentId}`);
            }}
          >
            {p.shipmentId}
          </button>
        ) : orderReady(p) ? (
          <Button
            size="sm"
            variant="soft"
            onClick={e => {
              e.stopPropagation();
              nav(`/shipments/new?po=${p.id}`);
            }}
          >
            تجهيز شحنة
          </Button>
        ) : (
          '—'
        ),
    },
    {
      key: 'st',
      header: 'الحالة',
      cell: p => (
        <Badge tone={PO_STATUS[p.status].tone} dot>
          {PO_STATUS[p.status].label}
        </Badge>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'أوامر الشراء']}
        title="أوامر الشراء"
        sub="الطلب من المصانع السورية بالدولار، والاعتماد، والربط بالشحنة"
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setSp({ new: '1' })}>
            أمر شراء
          </Button>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Stat label="أوامر مفتوحة" value={db.pos.filter(orderOpen).length} />
        <Stat label="بانتظار الاعتماد" value={db.pos.filter(p => p.status === 'pending').length} />
        <Stat label="قيمة المفتوح" value={compact(sumBy(db.pos.filter(orderOpen), orderUsd))} unit="دولار" />
        <Stat
          label="مشتريات مستلمة"
          value={compact(
            sumBy(
              db.pos.filter(p => p.status === 'received'),
              orderUsd,
            ),
          )}
          unit="دولار"
        />
      </Card>
      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <DataTable
          rows={rows}
          columns={cols}
          empty="لا توجد أوامر شراء هنا"
          rowKey={p => p.id}
          onRow={p => setOpen(p.id)}
          search={p => `${p.id} ${sm.get(p.supplierId)?.name} ${p.shipmentId}`}
          toolbar={
            <Segmented
              size="sm"
              value={f}
              onChange={setF}
              items={[
                { value: 'all', label: 'الكل' },
                { value: 'open', label: 'مفتوحة' },
                { value: 'pending', label: 'بانتظار الاعتماد' },
                { value: 'received', label: 'مستلمة' },
              ]}
            />
          }
        />
        <ModuleSuggestions module="purchasing" />
      </div>
      {sp.get('new') && <NewOrder onClose={() => setSp({})} />}
      {po && <OrderDrawer po={po} onClose={() => setOpen(null)} />}
    </div>
  );
}
