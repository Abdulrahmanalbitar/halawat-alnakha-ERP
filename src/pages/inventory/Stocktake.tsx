import { useState } from 'react';
import { ClipboardCheck, ScanBarcode } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Card, CardHeader, cn, DataTable, NumberInput, PageHeader, Progress, Stat } from '../../components/ui';
import { ExpiryCell, ProductCell } from '../../components/common';
import { batchMap, expiryInfo, productMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';

export default function Stocktake() {
  const db = useDB(),
    act = useAct(),
    bm = batchMap(db),
    pm = productMap(db);
  const [id, setId] = useState(db.stocktakes.find(s => s.status !== 'posted')?.id ?? db.stocktakes[0].id);
  const st = db.stocktakes.find(s => s.id === id)!;
  const done = st.lines.filter(l => l.counted !== undefined);
  const diffs = done.filter(l => l.counted !== l.system),
    val = diffs.reduce((s, l) => s + (l.counted! - l.system) * bm.get(l.batchId)!.unitCost, 0);
  const editable = st.status !== 'posted';
  return (
    <div>
      <PageHeader crumbs={['المخزون', 'الجرد']} title="الجرد" sub="عدّ المواقع ثم ترحيل الفروقات بقيد محاسبي" />
      <div className="mb-4 flex flex-wrap gap-2">
        {db.stocktakes.map(s => (
          <button
            key={s.id}
            onClick={() => setId(s.id)}
            className={cn(
              'rounded-2xl border bg-white px-4 py-3 text-right',
              s.id === id ? 'border-plum-800 ring-1 ring-plum-800' : 'border-line hover:bg-canvas/50',
            )}
          >
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className="num">{s.id}</span>
              <Badge tone={s.status === 'posted' ? 'ok' : 'gold'}>{s.status === 'posted' ? 'مُرحّل' : 'قيد العد'}</Badge>
            </div>
            <div className="mt-1 text-2xs text-ink-3">
              {s.zone} · {fmtDate(s.date)} · {s.user}
            </div>
          </button>
        ))}
      </div>
      <Card>
        <CardHeader
          icon={<ClipboardCheck className="h-4 w-4" />}
          title={<>جرد {st.zone}</>}
          sub={`${done.length} من ${st.lines.length} دفعات تم عدّها`}
          actions={
            editable && (
              <Button variant="primary" disabled={done.length < st.lines.length} onClick={() => act('stockPost', { id: st.id })}>
                ترحيل الجرد
              </Button>
            )
          }
        />
        <div className="mb-4 grid grid-cols-2 items-center gap-6 rounded-xl bg-canvas p-4 md:grid-cols-4">
          <div>
            <div className="text-2xs text-ink-3">التقدم</div>
            <Progress className="mt-2 !bg-white" value={done.length / st.lines.length} />
          </div>
          <Stat label="دفعات فيها فرق" value={diffs.length} />
          <Stat
            label="قيمة الفرق"
            value={
              <span className={val < 0 ? 'text-bad' : ''} dir="ltr">
                {money(val)}
              </span>
            }
            unit="ر.س"
          />
          <div className="flex items-center gap-2 text-xs text-ink-3">
            <ScanBarcode className="h-5 w-5" />
            يعمل مع قارئ الباركود: امسح الدفعة ثم اكتب العدد
          </div>
        </div>
        <DataTable
          rows={st.lines}
          rowKey={l => l.batchId}
          pageSize={20}
          columns={[
            { key: 'loc', header: 'الموقع', cell: l => <span className="num">{bm.get(l.batchId)!.location}</span> },
            {
              key: 'p',
              header: 'الصنف',
              cell: l => (
                <ProductCell
                  p={pm.get(bm.get(l.batchId)!.productId)!}
                  sub={<span className="num">{bm.get(l.batchId)!.lot}</span>}
                />
              ),
            },
            {
              key: 'e',
              header: 'الانتهاء',
              cell: l => <ExpiryCell date={bm.get(l.batchId)!.expiryDate} days={expiryInfo(bm.get(l.batchId)!).days} />,
              hideSm: true,
            },
            { key: 's', header: 'حسب النظام', align: 'end', cell: l => num(l.system) },
            {
              key: 'c',
              header: 'العدد الفعلي',
              width: 130,
              cell: l =>
                editable ? (
                  <NumberInput
                    className="!h-8"
                    value={l.counted ?? ''}
                    placeholder="—"
                    onValue={n => n !== '' && n >= 0 && act('stockCount', { id: st.id, batchId: l.batchId, counted: n })}
                  />
                ) : (
                  num(l.counted ?? 0)
                ),
            },
            {
              key: 'd',
              header: 'الفرق',
              align: 'end',
              cell: l =>
                l.counted === undefined ? (
                  <span className="text-ink-4">لم يُعد</span>
                ) : l.counted === l.system ? (
                  <Badge tone="ok">مطابق</Badge>
                ) : (
                  <Badge tone="bad">
                    <span dir="ltr">
                      {l.counted - l.system > 0 ? '+' : ''}
                      {l.counted - l.system}
                    </span>
                  </Badge>
                ),
            },
            {
              key: 'v',
              header: 'قيمة الفرق',
              align: 'end',
              cell: l =>
                l.counted === undefined || l.counted === l.system ? (
                  '—'
                ) : (
                  <span dir="ltr">{money((l.counted - l.system) * bm.get(l.batchId)!.unitCost)}</span>
                ),
            },
          ]}
        />
        {editable && done.length < st.lines.length && (
          <div className="mt-3 text-xs text-ink-3">
            أكمل عدّ كل الدفعات ليصبح زر الترحيل متاحاً. الفرق يُقيّد على حساب التالف بالتكلفة الواصلة.
          </div>
        )}
      </Card>
    </div>
  );
}
