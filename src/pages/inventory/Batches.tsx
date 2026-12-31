import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Batch, BatchStatus } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, Card, DataTable, PageHeader, Segmented, Stat, type Column } from '../../components/ui';
import { BATCH_STATUS, CsvButton, ExpiryCell, ProductCell } from '../../components/common';
import { expiryInfo, productMap } from '../../lib/selectors';
import { batchOrigin } from '../../lib/stock';
import { TODAY, fmtDate } from '../../lib/dates';
import { compact, money, num } from '../../lib/format';
import { BatchDrawer } from './BatchDrawer';

export default function Batches() {
  const db = useDB(),
    pm = productMap(db);
  const [sp, setSp] = useSearchParams();
  const [f, setF] = useState<BatchStatus | 'all' | 'sold'>('all');
  const lot = sp.get('lot');
  const open = lot ? db.batches.find(b => b.lot === lot || b.id === lot) : undefined;
  const rows = useMemo(
    () => db.batches.filter(b => (f === 'all' ? b.qty > 0 : f === 'sold' ? b.qty === 0 : b.status === f && b.qty > 0)),
    [db, f],
  );
  const cnt = (s: BatchStatus) => db.batches.filter(b => b.status === s && b.qty > 0).length;
  const cols: Column<Batch>[] = [
    { key: 'lot', header: 'الدفعة', cell: b => <span className="num font-semibold">{b.lot}</span>, sort: b => b.lot },
    { key: 'p', header: 'الصنف', cell: b => <ProductCell p={pm.get(b.productId)!} />, sort: b => pm.get(b.productId)!.name },
    {
      key: 'sh',
      header: 'المصدر',
      hideSm: true,
      cell: b => <span className="num text-xs text-ink-3">{batchOrigin(b.shipmentId).label}</span>,
      sort: b => b.shipmentId,
    },
    { key: 'rec', header: 'الاستلام', hideSm: true, cell: b => fmtDate(b.receivedDate), sort: b => b.receivedDate },
    {
      key: 'ed',
      header: 'الانتهاء',
      cell: b => <ExpiryCell date={b.expiryDate} days={expiryInfo(b).days} />,
      sort: b => b.expiryDate,
    },
    { key: 'loc', header: 'الموقع', cell: b => <span className="num text-xs">{b.location}</span>, sort: b => b.location },
    {
      key: 'q',
      header: 'المتبقي / المستلم',
      align: 'end',
      cell: b => (
        <span>
          <b>{num(b.qty)}</b> <span className="text-ink-4">/ {num(b.qtyReceived)}</span>
          {!!b.held && <span className="block text-2xs text-plum-700">محجوز {num(b.held)}</span>}
        </span>
      ),
      sort: b => b.qty,
    },
    { key: 'uc', op: 'cost', header: 'تكلفة الكرتونة', align: 'end', cell: b => money(b.unitCost), sort: b => b.unitCost },
    {
      key: 's',
      header: 'الحالة',
      cell: b => (
        <Badge tone={BATCH_STATUS[b.status].tone} dot>
          {BATCH_STATUS[b.status].label}
        </Badge>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'الدفعات']}
        title="الدفعات والتتبع"
        sub="من مصنع سوريا إلى رف العميل، مع استدعاء أي دفعة بضغطة"
        actions={
          <CsvButton
            name={`الدفعات-${TODAY}`}
            header={[
              'الدفعة',
              'الصنف',
              'الشحنة',
              'الإنتاج',
              'الانتهاء',
              'الموقع',
              'المتبقي',
              'منها محجوز',
              'المستلم',
              'التكلفة',
              'الحالة',
            ]}
            rows={() =>
              rows.map(b => [
                b.lot,
                pm.get(b.productId)!.name,
                b.shipmentId,
                b.productionUnknown ? '' : b.productionDate,
                b.expiryDate,
                b.location,
                b.qty,
                b.held ?? 0,
                b.qtyReceived,
                b.unitCost,
                BATCH_STATUS[b.status].label,
              ])
            }
          />
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-5">
        <Stat label="دفعات فيها رصيد" value={db.batches.filter(b => b.qty > 0).length} />
        <Stat label="متاحة للبيع" value={cnt('available')} />
        <Stat label="في حجر الفحص" value={cnt('quarantine')} hint="بانتظار نتيجة الجودة" />
        <Stat label="موقوفة أو مستدعاة" value={cnt('hold') + cnt('recalled')} />
        <Stat op="cost" label="قيمة المخزون" value={compact(db.batches.reduce((s, b) => s + b.qty * b.unitCost, 0))} unit="ر.س" />
      </Card>
      <DataTable
        rows={rows}
        columns={cols}
        empty="لا توجد دفعات في هذه القائمة"
        rowKey={b => b.id}
        onRow={b => setSp({ lot: b.lot })}
        pageSize={14}
        search={b => `${b.lot} ${pm.get(b.productId)!.name} ${b.shipmentId} ${b.location}`}
        searchPlaceholder="رقم الدفعة أو الصنف أو الشحنة..."
        initialSort={{ key: 'ed', dir: 1 }}
        toolbar={
          <Segmented
            size="sm"
            value={f}
            onChange={setF}
            items={[
              { value: 'all', label: 'بالمستودع' },
              { value: 'available', label: 'متاحة' },
              { value: 'quarantine', label: 'حجر' },
              { value: 'hold', label: 'موقوفة' },
              { value: 'expired', label: 'منتهية' },
              { value: 'recalled', label: 'مستدعاة' },
              { value: 'sold', label: 'نفدت' },
            ]}
          />
        }
      />
      {open && <BatchDrawer batch={open} initialTab="trace" onClose={() => setSp({})} />}
    </div>
  );
}
