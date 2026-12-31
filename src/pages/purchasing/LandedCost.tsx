import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Receipt, SlidersHorizontal } from 'lucide-react';
import { useDB } from '../../data/store';
import { inSar, landedCost, type LandedRow } from '../../data/engine';
import type { CostLine, DB, Shipment } from '../../data/types';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Empty,
  Field,
  LinkButton,
  NumberInput,
  PageHeader,
  Segmented,
  Select,
  Stat,
  type Column,
} from '../../components/ui';
import { CsvButton, ProductCell } from '../../components/common';
import { arCartons } from '../../lib/ar';
import { productMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money, money0, num, pct, signed } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';
import { BASIS, COSTS, costGroup, usualCosts, type CostGroup } from '../../lib/shipments';
import { SHIP_STATUS } from '../shipments/shared';

const GROUPS: { key: CostGroup; label: string; color: string }[] = [
  { key: 'freight', label: 'النقل والمناقلة', color: '#8E4596' },
  { key: 'customs', label: 'الجمارك والفحص', color: '#E09A2C' },
  { key: 'ins', label: 'التأمين', color: '#3A78D6' },
  { key: 'other', label: 'مصاريف أخرى', color: '#14855A' },
];
/** What a day of waiting at the border is reckoned at. */
const WAIT_DAY = 450;
const groupOf = (r: LandedRow, group: CostGroup) =>
  sumBy(
    Object.entries(r.share).filter(([k]) => k !== 'goods' && costGroup(k) === group),
    ([, v]) => v,
  );
/** The part of the wholesale price that is left over the cost, when the item has a price. */
const margin = (r: LandedRow, price: number) => (price > 0 ? 1 - r.unitCost / price : undefined);

/** The shipment that has something to show: with costs before without, on the road before arrived, then the latest. */
const mostTelling = (db: DB) =>
  [...db.shipments].sort(
    (a, b) =>
      Number(b.costs.length > 0) - Number(a.costs.length > 0) ||
      Number(a.status === 'delivered') - Number(b.status === 'delivered') ||
      b.costs.length - a.costs.length ||
      b.id.localeCompare(a.id),
  )[0];

export default function LandedCost() {
  const db = useDB(),
    [sp] = useSearchParams(),
    base = db.shipments.find(s => s.id === sp.get('s')) ?? mostTelling(db);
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
          sub="افتح شحنة، فتُوزَّع مصاريف النقل والجمارك والتأمين على أصنافها، وتظهر تكلفة كل كرتونة وهامشها حتى قبل وصولها"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <LinkButton op="shipmentSave" href="#/shipments/new" variant="primary">
                شحنة جديدة
              </LinkButton>
              <LinkButton op="stockOpening" href="#/inventory/receive">
                استلام بضاعة بدون شحنة
              </LinkButton>
            </div>
          }
        />
      </Card>
    </div>
  );
}
function Study({ base }: { base: Shipment }) {
  const db = useDB(),
    nav = useNavigate(),
    pm = productMap(db);
  const [, setSp] = useSearchParams();
  const [basis, setBasis] = useState<'mixed' | 'value' | 'weight' | 'carton'>('mixed');
  const [fr, setFr] = useState(0);
  const [rate, setRate] = useState(0);
  const [port, setPort] = useState(0);
  // What the bills that have not come yet are expected to be
  const [guess, setGuess] = useState<Record<string, number | ''>>({});
  const waiting = [...usualCosts(base), ...(base.costs.some(c => c.key === 'clearance') ? [] : ['clearance'])];
  const sim: Shipment = useMemo(() => {
    const guessed = (key: string, amount: number, label = COSTS[key].label): CostLine => ({
      key,
      label: `${label} (متوقع)`,
      basis: COSTS[key].basis,
      amount,
      currency: 'SAR',
    });
    return {
      ...base,
      rate: base.rate * (1 + rate / 100),
      costs: [
        ...base.costs.map(c => ({
          ...c,
          amount:
            costGroup(c.key) === 'freight'
              ? c.amount * (1 + fr / 100)
              : c.currency === 'SAR' && ['duty', 'insurance'].includes(c.key)
                ? c.amount * (1 + rate / 100)
                : c.amount,
        })),
        ...Object.entries(guess)
          .filter(([, v]) => Number(v) > 0)
          .map(([key, v]) => guessed(key, Number(v))),
        ...(port ? [guessed('port', port * WAIT_DAY, 'انتظار في المنفذ')] : []),
      ],
    };
  }, [base, fr, rate, port, guess]);
  const ov = basis === 'mixed' ? undefined : basis;
  const now = landedCost(db, base, ov),
    lc = landedCost(db, sim, ov);
  const simOn = Math.abs(lc.total - now.total) > 0.005;
  const parts = [
    { key: 'goods', label: 'البضاعة', color: '#3F1337', v: lc.goodsSar },
    ...GROUPS.map(g => ({
      ...g,
      v: sumBy(
        sim.costs.filter(c => costGroup(c.key) === g.key),
        c => inSar(c, sim.rate),
      ),
    })),
  ].filter(p => p.key === 'goods' || p.v > 0);
  const share = (v: number) => (lc.total ? v / lc.total : 0);
  const baseUnit = new Map(now.rows.map(r => [r.productId, r.unitCost]));
  const price = (r: LandedRow) => pm.get(r.productId)!.priceWholesale;
  const thin = lc.rows.filter(r => (margin(r, price(r)) ?? 1) < 0.15).length;
  const perCarton = (key: string, header: string, value: (r: LandedRow) => number): Column<LandedRow> => ({
    key,
    header,
    align: 'end',
    cell: r => <span className="text-ink-3">{money(value(r) / r.cartons)}</span>,
  });
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'التكلفة الواصلة']}
        title="التكلفة الواصلة"
        sub="كم تكلف الكرتونة فعلاً عندما تصل المستودع"
        actions={
          <>
            <Select
              className="!w-64"
              aria-label="الشحنة"
              value={base.id}
              onChange={e => setSp({ s: e.target.value }, { replace: true })}
            >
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
                  r2(r.alloc - r.valueSar),
                  r.unitCost,
                  price(r),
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
            delta={simOn ? signed(lc.total - now.total, money0) : undefined}
            deltaTone={lc.total > now.total ? 'bad' : 'ok'}
          />
          <Stat
            label="قيمة البضاعة"
            value={money0(lc.goodsSar)}
            unit="ر.س"
            hint={`${money0(base.goodsUsd)} دولار × ${sim.rate.toFixed(3)}`}
          />
          <Stat label="مصاريف الاستيراد" value={money0(lc.extras)} unit="ر.س" hint={`${pct(lc.uplift)} فوق ثمن البضاعة`} />
          <Stat label="ضريبة الاستيراد" value={money0(lc.importVat)} unit="ر.س" hint="قابلة للاسترداد، ليست تكلفة" />
          <Stat label="متوسط الكرتونة" value={money(lc.total / base.cartons)} unit="ر.س" hint={arCartons(base.cartons)} />
        </div>
        <div className="mt-5 flex h-9 w-full gap-[2px] overflow-hidden rounded-xl">
          {parts.map(p => (
            <div
              key={p.key}
              title={`${p.label}: ${money0(p.v)}`}
              className="flex items-center justify-center text-2xs font-medium text-white"
              style={{ width: `${share(p.v) * 100}%`, background: p.color }}
            >
              {share(p.v) > 0.05 && pct(share(p.v))}
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-5 text-xs">
          {parts.map(p => (
            <span key={p.key} className="flex items-center gap-1.5 text-ink-2">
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
            sub="للكرتونة الواحدة بالريال. المصاريف موزعة على الأصناف حسب الأساس المختار"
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
              perCarton('f', 'النقل', r => groupOf(r, 'freight')),
              perCarton('d', 'الجمارك وغيرها', r => r.alloc - r.valueSar - groupOf(r, 'freight')),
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
              { key: 'w', header: 'سعر الجملة', align: 'end', cell: r => (price(r) ? money(price(r)) : '—') },
              {
                key: 'm',
                header: 'الهامش',
                align: 'end',
                cell: r => {
                  const m = margin(r, price(r));
                  return m === undefined ? '—' : <Badge tone={m < 0.1 ? 'bad' : m < 0.2 ? 'warn' : 'ok'}>{pct(m)}</Badge>;
                },
                sort: r => margin(r, price(r)) ?? 9,
              },
            ]}
          />
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader
              icon={<SlidersHorizontal className="h-4 w-4" />}
              title="ماذا لو؟"
              sub="جرّب قبل أن تتفق مع الناقل أو المصنع. لا يغيّر شيئاً في الدفاتر"
              actions={
                simOn && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setFr(0);
                      setRate(0);
                      setPort(0);
                      setGuess({});
                    }}
                  >
                    إعادة
                  </Button>
                )
              }
            />
            {waiting.length > 0 && (
              <div className="mb-4 space-y-3 rounded-xl border border-line p-3">
                <div className="text-xs leading-5 text-ink-2">
                  مصاريف لم تُسجَّل على {base.id} بعد. اكتب المتوقع منها لترى تكلفة الكرتونة:
                </div>
                {waiting.map(k => (
                  <Field key={k} label={`${COSTS[k].label} (ر.س)`}>
                    <NumberInput value={guess[k] ?? ''} onValue={v => setGuess({ ...guess, [k]: v })} />
                  </Field>
                ))}
              </div>
            )}
            {(
              [
                ['أجرة النقل', fr, setFr, -30, 60, '%', base.costs.some(c => costGroup(c.key) === 'freight')],
                ['سعر الدولار', rate, setRate, -5, 15, '%', true],
                [`أيام انتظار في المنفذ، ${WAIT_DAY} ر.س لليوم`, port, setPort, 0, 10, 'يوم', true],
              ] as const
            )
              .filter(x => x[6])
              .map(([l, v, set, min, max, u]) => (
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
                  {thin ? `${thin} من ${lc.rows.length} أصناف يقل هامشها عن 15%.` : 'هامش كل الأصناف 15% أو أكثر.'}
                </>
              ) : (
                'غيّر رقماً لترى أثره على تكلفة كل كرتونة وهامشها.'
              )}
            </div>
          </Card>
          <Card>
            <CardHeader
              title="بنود التكلفة"
              sub={`${base.id} · ${fmtDate(base.departDate)}`}
              actions={
                <Button op="shipments.view" size="sm" onClick={() => nav(`/shipments/${base.id}`)}>
                  ملف الشحنة
                </Button>
              }
            />
            {sim.costs.length ? (
              <div className="divide-y divide-line">
                {sim.costs.map((c, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate">{c.label}</div>
                      <div className="text-2xs text-ink-4">{BASIS[ov ?? c.basis]}</div>
                    </div>
                    <b className="tabular-nums">{money(inSar(c, sim.rate))}</b>
                  </div>
                ))}
              </div>
            ) : (
              <Empty
                icon={<Receipt className="h-5 w-5" />}
                title="لا مصاريف مسجلة بعد"
                sub="تُضاف من ملف الشحنة عند وصول فاتورة الناقل أو المخلص"
              />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
