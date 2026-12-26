import { arDays } from '../../lib/ar';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useDB } from '../../data/store';
import { Badge, Button, Card, CardHeader, DataTable, IconButton, KV, PageHeader, Stat } from '../../components/ui';
import { AreaChart, HBars } from '../../components/charts';
import { BATCH_STATUS, Barcode, ExpiryCell } from '../../components/common';
import { ProductIcon } from '../../components/brand';
import { customerMap, expiryInfo, stockByProduct, supplierMap, velocity } from '../../lib/selectors';
import { TODAY, addDays, diffDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { money, money0, num, pct } from '../../lib/format';
import { BatchDrawer } from './BatchDrawer';

export default function ProductDetail() {
  const { id } = useParams(),
    db = useDB(),
    nav = useNavigate();
  const p = db.products.find(x => x.id === id);
  const [openId, setOpen] = useState<string | null>(null);
  const data = useMemo(() => {
    if (!p) return null;
    const weeks = Array.from({ length: 16 }, (_, i) => ({ from: addDays(TODAY, -(16 - i) * 7 + 1), q: 0, v: 0 }));
    const cust = new Map<string, number>();
    let rev = 0,
      cost = 0;
    const bm = new Map(db.batches.map(b => [b.id, b]));
    for (const i of db.invoices)
      for (const l of i.lines)
        if (l.productId === p.id) {
          const k = 15 - Math.floor(diffDays(TODAY, i.date) / 7);
          if (k >= 0) {
            weeks[k].q += l.qty;
          }
          const net = l.qty * l.price * (1 - l.discPct / 100);
          rev += net;
          cost += l.qty * (bm.get(l.batchId)?.unitCost ?? 0);
          cust.set(i.customerId, (cust.get(i.customerId) ?? 0) + l.qty);
        }
    return {
      weeks,
      rev,
      cost,
      top: [...cust]
        .filter(([c]) => c !== 'C-0001')
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6),
    };
  }, [db, p]);
  if (!p || !data) return <div className="p-10 text-center text-ink-3">الصنف غير موجود</div>;
  const s = stockByProduct(db).get(p.id)!,
    v = velocity(db).get(p.id) ?? 0,
    sup = supplierMap(db).get(p.supplierId)!;
  const batches = db.batches.filter(b => b.productId === p.id).sort((a, b) => b.receivedDate.localeCompare(a.receivedDate));
  const reorder = Math.ceil(v * (sup.leadDays + 7)),
    open = batches.find(b => b.id === openId);
  const cost = s.qty ? s.value / s.qty : (batches[0]?.unitCost ?? 0);
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'الأصناف', p.category]}
        title={
          <span className="flex items-center gap-3">
            <IconButton label="رجوع" onClick={() => nav('/inventory/products')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            {p.name}
          </span>
        }
        sub={<span dir="ltr">{p.nameEn}</span>}
        actions={
          <>
            <Button onClick={() => nav('/purchasing/orders?new=1')}>طلب شراء</Button>
            <Button variant="primary" onClick={() => nav('/sales/pos')}>
              بيع
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card>
            <div
              className="flex h-52 items-center justify-center rounded-xl"
              style={{ background: `linear-gradient(135deg, ${p.color}24, ${p.color2}3d)` }}
            >
              <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={132} />
            </div>
            <div className="mt-4 flex justify-center">
              <Barcode code={p.barcode} />
            </div>
          </Card>
          <Card>
            <CardHeader title="بطاقة الصنف" />
            <div className="divide-y divide-line">
              {(
                [
                  ['الرقم', <span className="num">{p.id}</span>],
                  ['العبوة', p.pack],
                  ['وزن الكرتونة', `${p.cartonKg} كغ`],
                  ['حجم الكرتونة', <span className="num">{p.cartonCbm} m³</span>],
                  ['مدة الصلاحية', `${p.shelfLifeMonths} شهراً`],
                  ['التخزين', p.storage],
                  ['المصنع', sup.name],
                  ['البند الجمركي', <span className="num">{p.hsCode}</span>],
                  ['الرسم الجمركي', pct(p.dutyRate, 0)],
                  ['تسجيل SFDA', <span className="num">{p.sfdaReg}</span>],
                  ['شهادة الحلال', <span className="num">{p.halalCert}</span>],
                ] as const
              ).map(([k, val]) => (
                <KV key={k} k={k} v={val} />
              ))}
            </div>
          </Card>
        </div>
        <div className="min-w-0 space-y-4">
          <Card className="grid grid-cols-2 gap-5 md:grid-cols-5">
            <Stat label="متاح للبيع" value={num(s.sellable)} unit="كرتونة" hint={`${money0(s.value)} ر.س`} />
            <Stat label="بيع يومي" value={v.toFixed(1)} unit="كرتونة" hint="آخر 30 يوماً" />
            <Stat label="يغطي" value={v ? Math.floor(s.sellable / v) : '—'} unit="يوم" hint={`التوريد ${arDays(sup.leadDays)}`} />
            <Stat
              label="نقطة إعادة الطلب"
              value={num(reorder)}
              unit="كرتونة"
              delta={s.sellable < reorder ? 'اطلب الآن' : undefined}
              deltaTone="bad"
            />
            <Stat
              label="هامش فعلي"
              value={pct(data.rev ? 1 - data.cost / data.rev : 0)}
              hint={`مبيعات ${money0(data.rev)} ر.س`}
            />
          </Card>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader title="المبيعات الأسبوعية" sub="كراتين، آخر 16 أسبوعاً" />
              <AreaChart
                height={210}
                labels={data.weeks.map(w => fmtDateShort(w.from))}
                series={[{ name: 'كراتين', values: data.weeks.map(w => w.q) }]}
                format={x => String(Math.round(x))}
              />
            </Card>
            <Card>
              <CardHeader title="الأسعار" />
              <div className="space-y-2">
                {(
                  [
                    ['التكلفة الواصلة', cost],
                    ['سعر الهايبر والجملة', p.priceKey],
                    ['سعر الجملة', p.priceWholesale],
                    ['سعر التجزئة', p.priceRetail],
                  ] as const
                ).map(([k, x], i) => (
                  <div key={k} className="flex items-center justify-between rounded-xl bg-canvas px-3 py-2 text-sm">
                    <span className="text-ink-2">{k}</span>
                    <span className="flex items-center gap-2">
                      {i > 0 && <Badge tone={1 - cost / x < 0.12 ? 'bad' : 'ok'}>{pct(1 - cost / x)}</Badge>}
                      <b className="tabular-nums">{money(x)}</b>
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 text-2xs text-ink-3">سعر الحبة بالتجزئة: {money(p.priceRetail / p.unitsPerCarton)} ر.س</div>
            </Card>
          </div>
          <Card>
            <CardHeader title="الدفعات وتواريخ الصلاحية" sub="التكلفة الواصلة تختلف من شحنة لأخرى" />
            <DataTable
              rows={batches}
              rowKey={b => b.id}
              onRow={b => setOpen(b.id)}
              pageSize={8}
              columns={[
                { key: 'l', header: 'الدفعة', cell: b => <span className="num font-medium">{b.lot}</span> },
                { key: 's', header: 'الشحنة', cell: b => <span className="num text-xs text-ink-3">{b.shipmentId}</span> },
                { key: 'pd', header: 'الإنتاج', cell: b => fmtDate(b.productionDate) },
                { key: 'e', header: 'الانتهاء', cell: b => <ExpiryCell date={b.expiryDate} days={expiryInfo(b).days} /> },
                { key: 'q', header: 'المتبقي', align: 'end', cell: b => `${num(b.qty)} / ${num(b.qtyReceived)}` },
                { key: 'c', header: 'التكلفة', align: 'end', cell: b => money(b.unitCost) },
                {
                  key: 'st',
                  header: '',
                  cell: b =>
                    b.qty ? (
                      <Badge tone={BATCH_STATUS[b.status].tone}>{BATCH_STATUS[b.status].label}</Badge>
                    ) : (
                      <Badge>نفدت</Badge>
                    ),
                },
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="أكثر العملاء شراءً" />
            <HBars rows={data.top.map(([c, q]) => ({ label: customerMap(db).get(c)?.name ?? c, value: q, sub: 'كرتونة' }))} />
          </Card>
        </div>
      </div>
      {open && <BatchDrawer batch={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
