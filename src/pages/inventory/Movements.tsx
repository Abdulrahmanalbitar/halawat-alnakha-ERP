import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDB } from '../../data/store';
import { Badge, Card, DataTable, PageHeader, Segmented, Select, Stat, type Tone } from '../../components/ui';
import { CsvButton, ProductCell } from '../../components/common';
import { batchMap, customerMap, memo, productMap, supplierMap } from '../../lib/selectors';
import { batchOrigin } from '../../lib/stock';
import { TODAY, addDays, fmtDate } from '../../lib/dates';
import { num } from '../../lib/format';
import type { DB } from '../../data/types';

interface Mv {
  id: string;
  date: string;
  kind: string;
  productId: string;
  batchId: string;
  qty: number;
  ref: string;
  who: string;
  to?: string;
}
const KIND: Record<string, { label: string; tone: Tone }> = {
  in: { label: 'وارد', tone: 'ok' },
  out: { label: 'بيع', tone: 'plum' },
  return: { label: 'مرتجع', tone: 'info' },
  transfer: { label: 'تحويل', tone: 'neutral' },
  adjust: { label: 'تسوية جرد', tone: 'warn' },
  dispose: { label: 'إتلاف', tone: 'bad' },
  van: { label: 'تحميل سيارة', tone: 'gold' },
};
/** The stock card is rebuilt from the documents themselves, so it always agrees with sales, receipts and the ledger. */
const allMoves = (db: DB) =>
  memo(db, 'moves', (): Mv[] => {
    const out: Mv[] = [],
      cm = customerMap(db),
      pm = productMap(db),
      sm = supplierMap(db);
    for (const b of db.batches)
      out.push({
        id: `IN-${b.id}`,
        date: b.receivedDate,
        kind: 'in',
        productId: b.productId,
        batchId: b.id,
        qty: b.qtyReceived,
        ref: batchOrigin(b.shipmentId).label,
        who: sm.get(pm.get(b.productId)?.supplierId ?? '')?.name ?? '',
        to: batchOrigin(b.shipmentId).to,
      });
    for (const i of db.invoices)
      i.lines.forEach((l, k) =>
        out.push({
          id: `${i.id}-${k}`,
          date: i.date,
          kind: 'out',
          productId: l.productId,
          batchId: l.batchId,
          qty: -l.qty,
          ref: i.id,
          who: cm.get(i.customerId)?.name ?? '',
          to: `/sales/invoices/${i.id}`,
        }),
      );
    for (const c of db.creditNotes)
      if (c.restock)
        c.lines.forEach((l, k) =>
          out.push({
            id: `${c.id}-${k}`,
            date: c.date,
            kind: 'return',
            productId: l.productId,
            batchId: l.batchId,
            qty: l.qty,
            ref: c.id,
            who: cm.get(c.customerId)?.name ?? '',
            to: '/sales/returns',
          }),
        );
    for (const m of db.moves)
      out.push({
        id: m.id,
        date: m.date,
        kind: m.kind,
        productId: m.productId,
        batchId: m.batchId,
        qty: m.qty,
        ref: m.ref,
        who: m.from && m.to ? `${m.from} ← ${m.to}` : m.user,
      });
    return out.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  });
export default function Movements() {
  const db = useDB(),
    pm = productMap(db),
    bm = batchMap(db),
    nav = useNavigate();
  const [kind, setKind] = useState('all');
  const [pid, setPid] = useState('');
  const [days, setDays] = useState<'7' | '30' | '120'>('30');
  const from = addDays(TODAY, -Number(days));
  const rows = useMemo(
    () => allMoves(db).filter(m => m.date > from && (kind === 'all' || m.kind === kind) && (!pid || m.productId === pid)),
    [db, kind, pid, from],
  );
  const s = (k: string) => Math.abs(rows.filter(m => m.kind === k).reduce((a, m) => a + m.qty, 0));
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'الحركة']}
        title="حركة المخزون"
        sub="كل كرتونة دخلت أو خرجت مع مستندها"
        actions={
          <CsvButton
            name={`حركة-المخزون-${TODAY}`}
            header={['التاريخ', 'النوع', 'الصنف', 'الدفعة', 'الكمية', 'المستند', 'الجهة']}
            rows={() =>
              rows.map(m => [m.date, KIND[m.kind].label, pm.get(m.productId)!.name, bm.get(m.batchId)?.lot, m.qty, m.ref, m.who])
            }
          />
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-5">
        <Stat label="وارد" value={num(s('in'))} unit="كرتونة" />
        <Stat label="مباع" value={num(s('out'))} unit="كرتونة" />
        <Stat label="مرتجع للمخزون" value={num(s('return'))} unit="كرتونة" />
        <Stat label="تالف ومتلف" value={num(s('dispose'))} unit="كرتونة" />
        <Stat label="عدد الحركات" value={num(rows.length)} />
      </Card>
      <DataTable
        rows={rows}
        empty="لا توجد حركة في هذه الفترة"
        rowKey={m => m.id}
        onRow={m => m.to && nav(m.to)}
        pageSize={15}
        search={m => `${pm.get(m.productId)!.name} ${bm.get(m.batchId)?.lot} ${m.ref} ${m.who}`}
        searchPlaceholder="صنف أو دفعة أو مستند..."
        toolbar={
          <>
            <Select className="!h-8 !w-44 !rounded-full" value={pid} onChange={e => setPid(e.target.value)}>
              <option value="">كل الأصناف</option>
              {db.products.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Segmented
              size="sm"
              value={kind}
              onChange={setKind}
              items={[
                { value: 'all', label: 'الكل' },
                ...['in', 'out', 'return', 'transfer', 'adjust', 'dispose'].map(k => ({ value: k, label: KIND[k].label })),
              ]}
            />
            <Segmented
              size="sm"
              value={days}
              onChange={setDays}
              items={[
                { value: '7', label: '7 أيام' },
                { value: '30', label: '30 يوماً' },
                { value: '120', label: '4 أشهر' },
              ]}
            />
          </>
        }
        columns={[
          { key: 'd', header: 'التاريخ', cell: m => fmtDate(m.date), sort: m => m.date },
          { key: 'k', header: 'النوع', cell: m => <Badge tone={KIND[m.kind].tone}>{KIND[m.kind].label}</Badge> },
          {
            key: 'p',
            header: 'الصنف',
            cell: m => (
              <ProductCell p={pm.get(m.productId)!} sub={<span className="num">{bm.get(m.batchId)?.lot}</span>} size={28} />
            ),
          },
          { key: 'r', header: 'المستند', cell: m => <span className="num text-xs">{m.ref}</span> },
          { key: 'w', header: 'الجهة', cell: m => <span className="text-ink-3">{m.who}</span>, hideSm: true },
          {
            key: 'q',
            header: 'الكمية',
            align: 'end',
            cell: m => (
              <b dir="ltr" className={m.qty > 0 ? 'text-ok' : 'text-ink'}>
                {m.qty > 0 ? '+' : ''}
                {num(m.qty)}
              </b>
            ),
            sort: m => m.qty,
          },
        ]}
      />
    </div>
  );
}
