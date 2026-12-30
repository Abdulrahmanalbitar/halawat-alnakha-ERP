import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { useDB } from '../../data/store';
import { landedCost } from '../../data/engine';
import type { Shipment } from '../../data/types';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Empty,
  LinkButton,
  PageHeader,
  Segmented,
  Select,
  Stat,
} from '../../components/ui';
import { CsvButton, ProductCell } from '../../components/common';
import { productMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money, money0, num, pct } from '../../lib/format';
import { SHIP_STATUS } from '../shipments/shared';

const GROUP: Record<string, { label: string; color: string; keys: string[] }> = {
  goods: { label: 'البضاعة', color: '#3F1337', keys: ['goods'] },
  freight: { label: 'النقل والمناقلة', color: '#8E4596', keys: ['sy_freight', 'transship', 'main_freight', 'jo_transit'] },
  customs: { label: 'الجمارك والفحص', color: '#E09A2C', keys: ['duty', 'clearance', 'sfda', 'port'] },
  ins: { label: 'التأمين', color: '#3A78D6', keys: ['insurance'] },
};
const BASIS = { value: 'القيمة', weight: 'الوزن', carton: 'العدد', none: '—' } as const;

export default function LandedCost() {
  const db = useDB(),
    [sp] = useSearchParams(),
    base = db.shipments.find(s => s.id === sp.get('s')) ?? db.shipments.find(s => s.status !== 'delivered') ?? db.shipments[0];
  if (base) return <Study key={base.id} base={base} />;
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'التكلفة الواصلة']}
        title="التكلفة الواصلة"
        sub="كم تكلف الكرتونة فعلاً عندما تصل المستودع"
      />
      <Card>
        <Empty
          title="لا توجد شحنات بعد"
          sub="عند وصول أول شحنة تُوزع مصاريف النقل والجمارك والتأمين على الأصناف، وتظهر تكلفة كل كرتونة وهامشها. وإلى ذلك الوقت تدخل التكلفة مع استلام البضاعة"
          action={<LinkButton href="#/inventory/receive">استلام بضاعة</LinkButton>}
        />
      </Card>
    </div>
  );
}
function Study({ base }: { base: Shipment }) {
  const db = useDB(),
    pm = productMap(db);
  const [, setSp] = useSearchParams();
  const [basis, setBasis] = useState<'mixed' | 'value' | 'weight' | 'carton'>('mixed');
  const [fr, setFr] = useState(0);
  const [rate, setRate] = useState(0);
  const [port, setPort] = useState(0);
  const sim: Shipment = useMemo(
    () => ({
      ...base,
      rate: base.rate * (1 + rate / 100),
      costs: base.costs.map(c => ({
        ...c,
        amount: GROUP.freight.keys.includes(c.key)
          ? c.amount * (1 + fr / 100)
          : c.key === 'port'
            ? c.amount + port * 450
            : c.key === 'duty' || c.key === 'insurance'
              ? c.amount * (1 + rate / 100)
              : c.amount,
      })),
    }),
    [base, fr, rate, port],
  );
  const ov = basis === 'mixed' ? undefined : basis;
  const now = landedCost(db, base, ov),
    lc = landedCost(db, sim, ov);
  const simOn = fr !== 0 || rate !== 0 || port !== 0;
  const parts = Object.entries(GROUP).map(([k, g]) => ({
    k,
    ...g,
    v: k === 'goods' ? lc.goodsSar : sim.costs.filter(c => g.keys.includes(c.key)).reduce((s, c) => s + c.amount, 0),
  }));
  const baseUnit = new Map(now.rows.map(r => [r.productId, r.unitCost]));
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'التكلفة الواصلة']}
        title="التكلفة الواصلة"
        sub="كم تكلف الكرتونة فعلاً عندما تصل مستودع الرياض"
        actions={
          <>
            <Select className="!w-64" value={base.id} onChange={e => setSp({ s: e.target.value })}>
              {db.shipments.map(s => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.origin} · {SHIP_STATUS[s.status].label}
                </option>
              ))}
            </Select>
            <CsvButton
              name={`التكلفة-الواصلة-${base.id}`}
              header={['الصنف', 'كراتين', 'قيمة البضاعة', 'المصاريف', 'تكلفة الكرتونة', 'سعر الجملة']}
              rows={() =>
                lc.rows.map(r => [
                  pm.get(r.productId)!.name,
                  r.cartons,
                  r.valueSar,
                  Math.round((r.alloc - r.valueSar) * 100) / 100,
                  r.unitCost,
                  pm.get(r.productId)!.priceWholesale,
                ])
              }
            />
          </>
        }
      />
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-6 md:grid-cols-5">
          <Stat
            label="إجمالي التكلفة الواصلة"
            value={money0(lc.total)}
            unit="ر.س"
            delta={simOn ? `${lc.total >= now.total ? '+' : ''}${money0(lc.total - now.total)}` : undefined}
            deltaTone={lc.total > now.total ? 'bad' : 'ok'}
          />
          <Stat
            label="قيمة البضاعة"
            value={money0(lc.goodsSar)}
            unit="ر.س"
            hint={`${money0(base.goodsUsd)} دولار × ${sim.rate.toFixed(3)}`}
          />
          <Stat label="مصاريف الاستيراد" value={money0(lc.extras)} unit="ر.س" hint={`+${pct(lc.uplift)} فوق البضاعة`} />
          <Stat label="ضريبة الاستيراد" value={money0(lc.importVat)} unit="ر.س" hint="قابلة للاسترداد، ليست تكلفة" />
          <Stat label="متوسط الكرتونة" value={money(lc.total / base.cartons)} unit="ر.س" hint={`${num(base.cartons)} كرتونة`} />
        </div>
        <div className="mt-5 flex h-9 w-full gap-[2px] overflow-hidden rounded-xl">
          {parts.map(p => (
            <div
              key={p.k}
              title={`${p.label}: ${money0(p.v)}`}
              className="flex items-center justify-center text-2xs font-medium text-white"
              style={{ width: `${(p.v / lc.total) * 100}%`, background: p.color }}
            >
              {p.v / lc.total > 0.05 && pct(p.v / lc.total)}
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-5 text-xs">
          {parts.map(p => (
            <span key={p.k} className="flex items-center gap-1.5 text-ink-2">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
              {p.label}
              <b className="tabular-nums text-ink">{money0(p.v)}</b>
            </span>
          ))}
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader
            title="تكلفة كل صنف"
            sub="المصاريف موزعة على الأصناف حسب الأساس المختار"
            actions={
              <Segmented
                size="sm"
                value={basis}
                onChange={setBasis}
                items={[
                  { value: 'mixed', label: 'مختلط (موصى به)' },
                  { value: 'value', label: 'بالقيمة' },
                  { value: 'weight', label: 'بالوزن' },
                  { value: 'carton', label: 'بالعدد' },
                ]}
              />
            }
          />
          <DataTable
            rows={lc.rows}
            rowKey={r => r.productId}
            pageSize={20}
            initialSort={{ key: 'u', dir: -1 }}
            columns={[
              { key: 'p', header: 'الصنف', cell: r => <ProductCell p={pm.get(r.productId)!} size={30} /> },
              { key: 'c', header: 'كراتين', align: 'end', cell: r => num(r.cartons), sort: r => r.cartons },
              { key: 'g', header: 'سعر المصنع', align: 'end', cell: r => money(r.valueSar / r.cartons) },
              {
                key: 'f',
                header: 'النقل',
                align: 'end',
                cell: r => (
                  <span className="text-ink-3">
                    {money(GROUP.freight.keys.reduce((s, k) => s + (r.share[k] ?? 0), 0) / r.cartons)}
                  </span>
                ),
              },
              {
                key: 'd',
                header: 'الجمارك',
                align: 'end',
                cell: r => (
                  <span className="text-ink-3">
                    {money(GROUP.customs.keys.reduce((s, k) => s + (r.share[k] ?? 0), 0) / r.cartons)}
                  </span>
                ),
              },
              {
                key: 'u',
                header: 'التكلفة الواصلة',
                align: 'end',
                cell: r => (
                  <div>
                    <b>{money(r.unitCost)}</b>
                    {simOn && <div className="text-2xs text-ink-4 line-through">{money(baseUnit.get(r.productId)!)}</div>}
                  </div>
                ),
                sort: r => r.unitCost,
              },
              { key: 'w', header: 'سعر الجملة', align: 'end', cell: r => money(pm.get(r.productId)!.priceWholesale) },
              {
                key: 'm',
                header: 'الهامش',
                align: 'end',
                cell: r => {
                  const m = 1 - r.unitCost / pm.get(r.productId)!.priceWholesale;
                  return <Badge tone={m < 0.1 ? 'bad' : m < 0.2 ? 'warn' : 'ok'}>{pct(m)}</Badge>;
                },
                sort: r => 1 - r.unitCost / pm.get(r.productId)!.priceWholesale,
              },
            ]}
          />
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader
              icon={<SlidersHorizontal className="h-4 w-4" />}
              title="ماذا لو؟"
              sub="جرّب قبل أن تتفق مع الناقل أو المصنع"
              actions={
                simOn && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setFr(0);
                      setRate(0);
                      setPort(0);
                    }}
                  >
                    إعادة
                  </Button>
                )
              }
            />
            {(
              [
                ['أجرة النقل', fr, setFr, -30, 60, '%'],
                ['سعر الدولار', rate, setRate, -5, 15, '%'],
                ['أيام تأخير في المنفذ', port, setPort, 0, 10, 'يوم'],
              ] as const
            ).map(([l, v, set, min, max, u]) => (
              <label key={l} className="mb-3 block">
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-ink-2">{l}</span>
                  <b className="tabular-nums" dir="ltr">
                    {v > 0 && u === '%' ? '+' : ''}
                    {v} {u}
                  </b>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={v}
                  onChange={e => set(Number(e.target.value))}
                  className="w-full accent-plum-800"
                />
              </label>
            ))}
            <div className="rounded-xl bg-canvas p-3 text-xs leading-5">
              {simOn ? (
                <>
                  الكرتونة {lc.total >= now.total ? 'تزيد' : 'تنقص'} بمتوسط{' '}
                  <b>{money(Math.abs(lc.total - now.total) / base.cartons)} ر.س</b>.{' '}
                  {lc.rows.filter(r => 1 - r.unitCost / pm.get(r.productId)!.priceWholesale < 0.15).length} أصناف يقل هامشها عن
                  15%.
                </>
              ) : (
                'حرّك المؤشرات لترى أثرها على تكلفة كل كرتونة وهامشها.'
              )}
            </div>
          </Card>
          <Card>
            <CardHeader title="بنود التكلفة" sub={`${base.id} · ${fmtDate(base.departDate)}`} />
            <div className="divide-y divide-line">
              {sim.costs.map(c => (
                <div key={c.key} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate">{c.label}</div>
                    <div className="text-2xs text-ink-4">يوزع حسب {BASIS[ov ?? c.basis]}</div>
                  </div>
                  <b className="tabular-nums">{money(c.amount)}</b>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
