import type { InvoiceLine } from '../../data/types';
import { useDB } from '../../data/store';
import { NARROW, PaperTable, WIDE } from '../../components/print/parts';
import { cn } from '../../components/ui';
import { arCartons } from '../../lib/ar';
import { fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { discText, freeIn } from '../../lib/offers';
import { batchMap, productMap } from '../../lib/selectors';

/** The goods on an invoice or on a return: from which batch, until when they are good, and what they cost the customer. */
export function LinesTable({ lines, offers }: { lines: InvoiceLine[]; offers?: boolean }) {
  const db = useDB(),
    pm = productMap(db),
    bm = batchMap(db);
  return (
    <PaperTable
      words={3}
      heads={['#', 'الصنف', 'الدفعة والانتهاء', 'الكمية', 'السعر', 'الخصم', 'الصافي', 'الضريبة', 'الإجمالي']}
      wide={[2, 4, 5, 6, 7]}
    >
      {lines.map((l, k) => {
        const n = l.qty * l.price * (1 - l.discPct / 100),
          b = bm.get(l.batchId),
          p = pm.get(l.productId)!,
          free = offers ? freeIn(db, lines, l) : 0;
        return (
          <tr key={k} className="border-b border-line">
            <td className="px-2 py-2 text-ink-4">{k + 1}</td>
            <td className="px-2 py-1.5">
              <div className="font-medium">{p.name}</div>
              <div className={cn('text-2xs text-ink-2', NARROW)}>
                <span className="num">{b?.lot}</span> · تنتهي {fmtDate(b?.expiryDate)}
                <span className="block">
                  السعر {money(l.price)}
                  {!!l.discPct && `، والخصم ${discText(l.discPct)}`}
                </span>
              </div>
              {free > 0 && lines.findIndex(x => x.productId === l.productId) === k && (
                <div className="text-2xs text-gold-700">منها {arCartons(free)} مجاناً ضمن العرض</div>
              )}
              <div className="text-2xs text-ink-4" dir="ltr" style={{ textAlign: 'right' }}>
                {p.nameEn}
              </div>
            </td>
            <td className={cn('px-2 text-xs', WIDE)}>
              <span className="num">{b?.lot}</span>
              <div className="text-2xs text-ink-3">ينتهي {fmtDate(b?.expiryDate)}</div>
            </td>
            <td className="px-2 text-left tabular-nums">{num(l.qty)}</td>
            <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(l.price)}</td>
            <td className={cn('px-2 text-left tabular-nums', WIDE)}>{l.discPct ? discText(l.discPct) : '—'}</td>
            <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(n)}</td>
            <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(n * 0.15)}</td>
            <td className="px-2 text-left font-medium tabular-nums">{money(n * 1.15)}</td>
          </tr>
        );
      })}
    </PaperTable>
  );
}
