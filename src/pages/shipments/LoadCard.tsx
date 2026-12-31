import type { Shipment } from '../../data/types';
import { landedCost } from '../../data/engine';
import { useDB, useMay } from '../../data/store';
import type { ColorMode, PalletVis } from '../../components/truck/Truck3D';
import { Badge, Card, CardHeader, Segmented, cn } from '../../components/ui';
import { ExpiryCell, ProductCell } from '../../components/common';
import { arCartons } from '../../lib/ar';
import { daysFromToday, fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { productMap, supplierMap } from '../../lib/selectors';
import { arPallets, lotsOf } from '../../lib/shipments';
import { BandLegend, LoadMap } from './shared';

/** The least needed column, for a screen with room to spare and for paper. */
const ROOMY = 'max-[1359px]:hidden print:table-cell';

/** What is on the truck: every pallet on its floor, then every batch with its dates and its cost. */
export function LoadCard({
  s,
  pallets,
  mode,
  onMode,
  pallet,
  onPallet,
}: {
  s: Shipment;
  pallets: PalletVis[];
  mode: ColorMode;
  onMode: (m: ColorMode) => void;
  pallet?: PalletVis;
  onPallet: (p: PalletVis) => void;
}) {
  const db = useDB(),
    may = useMay(),
    pm = productMap(db),
    unit = new Map(landedCost(db, s).rows.map(r => [r.productId, r.unitCost])),
    // The nearest date first, and what has none at the end
    lots = lotsOf(s).sort((a, b) => (a.expiryDate || '9').localeCompare(b.expiryDate || '9'));
  return (
    <Card>
      <CardHeader
        title="الحمولة وتواريخ الصلاحية"
        sub={`${arPallets(s.pallets.length)}، ${arCartons(s.cartons)}. اضغط على الطبلية لترى صنفها وتاريخ انتهائها`}
        actions={
          <Segmented
            size="sm"
            value={mode}
            onChange={onMode}
            items={[
              { value: 'expiry', label: 'حسب الصلاحية' },
              { value: 'product', label: 'حسب الصنف' },
            ]}
          />
        }
      />
      <LoadMap pallets={pallets} mode={mode} selected={pallet?.id} onPick={onPallet} />
      {mode === 'expiry' && <BandLegend pallets={pallets} className="mt-2" />}
      <div className="x-scroll mt-4">
        <table className="w-full whitespace-nowrap text-sm">
          <thead className="text-2xs text-ink-3">
            <tr className="border-b border-line">
              {[
                'الصنف والتشغيلة',
                'الإنتاج',
                'الانتهاء',
                'طبليات',
                'كراتين',
                ...(may('cost') ? ['سعر المصنع $', 'التكلفة الواصلة'] : []),
              ].map(h => (
                <th key={h} className={cn('px-2 py-2 text-right font-medium', h === 'الإنتاج' && ROOMY)}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lots.map(l => (
              <tr key={l.key} className="border-b border-line last:border-0">
                <td className="max-w-40 px-2 py-2 2xl:max-w-56">
                  <ProductCell
                    p={pm.get(l.productId)!}
                    size={30}
                    sub={l.lot ? <span className="num">{l.lot}</span> : undefined}
                  />
                </td>
                <td className={cn('px-2 text-xs', ROOMY)}>{fmtDate(l.productionDate)}</td>
                <td className="px-2">
                  {l.expiryDate ? (
                    <ExpiryCell date={l.expiryDate} days={daysFromToday(l.expiryDate)} />
                  ) : (
                    <Badge tone="warn">غير مكتوب</Badge>
                  )}
                </td>
                <td className="px-2 tabular-nums">{l.pallets}</td>
                <td className="px-2 tabular-nums">{num(l.cartons)}</td>
                {may('cost') && (
                  <>
                    <td className="px-2 tabular-nums text-ink-3">{l.priceUsd === undefined ? '—' : money(l.priceUsd)}</td>
                    <td className="px-2 font-medium tabular-nums">{money(unit.get(l.productId) ?? 0)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** What came off the truck compared with what was loaded. */
export function CountCard({ s }: { s: Shipment }) {
  const db = useDB(),
    may = useMay(),
    c = s.count;
  if (!c) return null;
  const pm = productMap(db),
    good = sumBy(c.lines, l => l.cartons),
    lost = sumBy(c.lines, l => l.lost),
    bill = db.bills.find(b => b.id === c.claim?.billId);
  return (
    <Card>
      <CardHeader
        title="محضر الاستلام"
        sub={`${fmtDate(s.deliveredDate)}، دخل المستودع ${arCartons(good)}${lost ? `، والناقص والتالف ${arCartons(lost)}` : ' كاملة بدون نقص'}`}
      />
      {lost > 0 && (
        <>
          <ul className="divide-y divide-line text-sm">
            {c.lines
              .filter(l => l.lost > 0)
              .map((l, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2">
                  <ProductCell p={pm.get(l.productId)!} size={28} sub={l.lot || undefined} />
                  <span className="shrink-0 text-left">
                    <b className="text-bad">{arCartons(l.lost)}</b>
                    {may('cost') && (
                      <span className="block text-2xs tabular-nums text-ink-3">{money(l.lost * l.unitCost)} ر.س</span>
                    )}
                  </span>
                </li>
              ))}
          </ul>
          {may('cost') && (
            <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">
              الخسارة بالتكلفة الواصلة <b className="tabular-nums">{money(c.loss)}</b> ر.س.{' '}
              {c.claim && bill
                ? `خُصم منها ${money(c.claim.amount)} من فاتورة ${supplierMap(db).get(bill.supplierId)?.name}.`
                : 'لم يُطالب بها أحد.'}
            </p>
          )}
        </>
      )}
      {c.note && <p className="mt-2 text-xs text-ink-3">{c.note}</p>}
    </Card>
  );
}
