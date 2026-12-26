import type { DB, Shipment } from '../../data/types';
import type { PalletVis } from '../../components/truck/Truck3D';
import { productMap } from '../../lib/selectors';
import { daysFromToday } from '../../lib/dates';
import { cn, type Tone } from '../../components/ui';

export const SHIP_STATUS: Record<Shipment['status'], { label: string; tone: Tone }> = {
  planned: { label: 'مخططة', tone: 'neutral' },
  loading: { label: 'قيد التحميل', tone: 'gold' },
  in_transit: { label: 'في الطريق', tone: 'info' },
  at_border: { label: 'في المعبر', tone: 'warn' },
  customs: { label: 'محتجزة بالجمارك', tone: 'bad' },
  delivered: { label: 'تم الاستلام', tone: 'ok' },
};
export const palletVis = (db: DB, s: Shipment): PalletVis[] =>
  s.pallets.map((p, i) => {
    const pr = productMap(db).get(p.productId)!;
    return {
      id: `P${i + 1}`,
      productId: p.productId,
      name: pr.name,
      lot: p.lot,
      cartons: p.cartons,
      expiryDate: p.expiryDate,
      daysLeft: daysFromToday(p.expiryDate),
      color: pr.color,
      color2: pr.color2,
    };
  });
const t = (iso?: string) => (iso ? iso.slice(11, 16) : '');
/** Horizontal route bar with every stop, like a transit line. RTL: origin on the right. */
export function StageBar({ s }: { s: Shipment }) {
  const n = s.stages.length;
  const pos = s.status === 'delivered' ? 1 : Math.min(1, (s.cur + (s.status === 'in_transit' ? 0.5 : 0)) / (n - 1));
  const late = s.status === 'customs';
  return (
    <div className="pb-1 pt-7">
      <div className="relative mx-3 h-[3px] rounded-full bg-line-2">
        <div
          className={cn('absolute inset-y-0 start-0 rounded-full', late ? 'bg-bad' : 'bg-ink')}
          style={{ width: `${pos * 100}%` }}
        />
        {s.stages.map((st, i) => {
          const done = i < s.cur || s.status === 'delivered',
            cur = i === s.cur && s.status !== 'delivered';
          return (
            <span
              key={st.key}
              title={st.place}
              className={cn(
                'absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 translate-x-1/2 rounded-full border-2',
                done
                  ? 'border-ink bg-ink'
                  : cur
                    ? late
                      ? 'border-bad bg-white'
                      : 'border-ai bg-white'
                    : 'border-line-2 bg-white',
              )}
              style={{ insetInlineStart: `${(i / (n - 1)) * 100}%` }}
            />
          );
        })}
        {s.status !== 'delivered' && (
          <span
            className={cn(
              'absolute -top-7 flex translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-medium text-white',
              late ? 'bg-bad' : 'bg-ink',
            )}
            style={{ insetInlineStart: `${Math.min(94, Math.max(6, pos * 100))}%` }}
          >
            {s.stages[s.cur].label}
          </span>
        )}
      </div>
      <div className="mt-3 flex justify-between">
        {s.stages.map((st, i) => (
          <div key={st.key} className="w-0 flex-1 px-0.5 text-center">
            <div className={cn('truncate text-2xs', i === s.cur ? 'font-semibold text-ink' : 'text-ink-3')}>
              {['المصنع', 'نصيب', 'المناقلة', 'جابر', 'الأردن', 'العمري', 'الحديثة', 'الطريق', 'الرياض'][i]}
            </div>
            <div className="num text-[9.5px] text-ink-4">{t(st.actual ?? st.planned)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
export const shipTone = (s: Shipment): 'ok' | 'warn' | 'bad' =>
  s.status === 'customs' ? 'bad' : s.risk === 'medium' ? 'warn' : 'ok';
