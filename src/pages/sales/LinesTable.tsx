import { NARROW, PaperTable, WIDE } from '../../components/print/parts';
import { cn } from '../../components/ui';
import { arCartons } from '../../lib/ar';
import { fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { discText } from '../../lib/offers';
import type { PaperRow } from '../../lib/salesPaper';

export const HEADS = [
  '#',
  'الصنف',
  'الدفعة والانتهاء',
  'الكمية',
  'السعر',
  'الخصم',
  'الصافي',
  'الضريبة 15%',
  'الإجمالي شامل الضريبة',
];
/** The goods on an invoice or on a return: from which batch, until when they are good, and what they cost the customer. */
export function LinesTable({ rows }: { rows: PaperRow[] }) {
  return (
    <PaperTable words={3} heads={HEADS} wide={[2, 4, 5, 6, 7]}>
      {rows.map((r, k) => (
        <tr key={k} className="border-b border-line">
          <td className="px-2 py-2 text-ink-4">{k + 1}</td>
          <td className="px-2 py-1.5">
            <div className="font-medium">{r.name}</div>
            <div className={cn('text-2xs text-ink-2', NARROW)}>
              <span className="num">{r.lot}</span> · تنتهي {fmtDate(r.expiry)}
              <span className="block">
                السعر {money(r.price)}
                {r.off > 0 && `، والخصم ${money(r.off)} (${discText(r.offPct)})`}
              </span>
              <span className="block">
                الصافي {money(r.net)}، والضريبة 15% {money(r.vat)}
              </span>
            </div>
            {r.free > 0 && <div className="text-2xs text-gold-700">منها {arCartons(r.free)} مجاناً ضمن العرض</div>}
            <div className="text-2xs text-ink-4" dir="ltr" style={{ textAlign: 'right' }}>
              {r.nameEn}
            </div>
          </td>
          <td className={cn('px-2 text-xs', WIDE)}>
            <span className="num">{r.lot}</span>
            <div className="text-2xs text-ink-3">ينتهي {fmtDate(r.expiry)}</div>
          </td>
          <td className="px-2 text-left tabular-nums">{num(r.qty)}</td>
          <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(r.price)}</td>
          <td className={cn('px-2 text-left tabular-nums', WIDE)}>
            {r.off > 0 ? (
              <>
                {money(r.off)}
                <div className="text-2xs text-ink-3">{discText(r.offPct)}</div>
              </>
            ) : (
              '—'
            )}
          </td>
          <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(r.net)}</td>
          <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(r.vat)}</td>
          <td className="px-2 text-left font-medium tabular-nums">{money(r.total)}</td>
        </tr>
      ))}
    </PaperTable>
  );
}
