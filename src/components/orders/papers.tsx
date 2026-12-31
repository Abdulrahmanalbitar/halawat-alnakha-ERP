import type { ReactNode } from 'react';
import type { OrderLine, Picked } from '../../data/types';
import { useDB } from '../../data/store';
import { Card, cn } from '../ui';
import { PaperHead } from '../print/PaperHead';
import { NARROW, PaperFacts, PaperParty, PaperTable, PaperTotals, WIDE } from '../print/parts';
import { SignLines } from '../print/PrintSheet';
import { arCartons } from '../../lib/ar';
import { fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { discText } from '../../lib/offers';
import { cartonsIn, freeCartons, totalsOf, type Party } from '../../lib/salesOrders';
import { batchMap, productMap } from '../../lib/selectors';

type Facts = [name: string, value: ReactNode][];
const Sheet = ({ children }: { children: ReactNode }) => <Card className="print-sheet print-goods !p-4 sm:!p-7">{children}</Card>;
const Top = ({ party, facts, phone }: { party: Party | undefined; facts: Facts; phone?: boolean }) => (
  <div className="grid grid-cols-1 gap-6 py-5 text-sm sm:grid-cols-2">
    <PaperParty
      name={party?.name ?? '—'}
      place={party?.address ?? ''}
      vatNo={party?.vatNo}
      phone={phone ? party?.phone : undefined}
    />
    <PaperFacts rows={facts} />
  </div>
);

/** A quote or an order as the customer gets it: what, how much, and at which price. */
export function SalesPaper({
  title,
  en,
  party,
  facts,
  lines,
  note,
  small,
  sign,
  hint,
}: {
  title: string;
  en: string;
  party: Party | undefined;
  facts: Facts;
  lines: OrderLine[];
  note?: string;
  /** The terms in small print. */
  small: string;
  sign?: string[];
  /** What only the seller has to know about a line. It stays on the screen. */
  hint?: (l: OrderLine, i: number) => ReactNode;
}) {
  const db = useDB(),
    pm = productMap(db);
  return (
    <Sheet>
      <PaperHead title={title} en={en} />
      <Top party={party} facts={facts} />
      <PaperTable heads={['#', 'الصنف', 'الكمية', 'السعر', 'الخصم', 'الصافي', 'الضريبة', 'الإجمالي']} wide={[3, 4, 5, 6]}>
        {lines.map((l, i) => {
          const p = pm.get(l.productId)!,
            free = freeCartons(db, l),
            t = totalsOf([l]);
          return (
            <tr key={l.productId} className="border-b border-line">
              <td className="px-2 py-2 text-ink-4">{i + 1}</td>
              <td className="px-2 py-2">
                <div className="font-medium">{p.name}</div>
                <div className="text-2xs text-ink-3">{p.pack}</div>
                <div className={cn('text-2xs text-ink-2', NARROW)}>
                  السعر {money(l.price)}
                  {!free && !!l.discPct && `، والخصم ${discText(l.discPct)}`}
                </div>
                {free > 0 && <div className="text-2xs text-gold-700">منها {arCartons(free)} مجاناً ضمن العرض</div>}
                {hint && <div className="no-print mt-1">{hint(l, i)}</div>}
              </td>
              <td className="px-2 text-left tabular-nums">{num(l.qty)}</td>
              <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(l.price)}</td>
              <td className={cn('px-2 text-left tabular-nums', WIDE)}>{l.discPct ? discText(l.discPct) : '—'}</td>
              <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(t.net)}</td>
              <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(t.vat)}</td>
              <td className="px-2 text-left font-medium tabular-nums">{money(t.total)}</td>
            </tr>
          );
        })}
      </PaperTable>
      <PaperTotals t={totalsOf(lines)} />
      {note && <div className="mt-5 whitespace-pre-line rounded-xl bg-canvas px-3 py-2 text-xs leading-6">{note}</div>}
      <div className="mt-5 border-t border-line pt-3 text-2xs leading-5 text-ink-3">{small}</div>
      {sign && <SignLines names={sign} />}
    </Sheet>
  );
}

/** Goes with the goods and comes back signed: what was handed over, from which batch, and until when it is good. It names no prices. */
export function DeliveryNote({
  party,
  facts,
  lines,
  note,
}: {
  party: Party | undefined;
  facts: Facts;
  lines: Picked[];
  note?: string;
}) {
  const db = useDB(),
    pm = productMap(db),
    bm = batchMap(db),
    kg = lines.every(l => (pm.get(l.productId)?.cartonKg ?? 0) > 0)
      ? sumBy(lines, l => l.qty * pm.get(l.productId)!.cartonKg)
      : 0;
  return (
    <Sheet>
      <PaperHead title="سند تسليم" en="Delivery Note" />
      <Top party={party} facts={facts} phone />
      <PaperTable words={4} heads={['#', 'الصنف', 'رقم الدفعة', 'تاريخ الانتهاء', 'كرتونة', 'المستلم فعلاً']} wide={[2, 3, 5]}>
        {lines.map((l, i) => {
          const p = pm.get(l.productId)!,
            b = bm.get(l.batchId);
          return (
            <tr key={i} className="border-b border-line">
              <td className="px-2 py-2.5 text-ink-4">{i + 1}</td>
              <td className="px-2 py-1.5">
                <div className="font-medium">{p.name}</div>
                <div className="text-2xs text-ink-3">{p.pack}</div>
                <div className={cn('text-2xs text-ink-2', NARROW)}>
                  <span className="num">{b?.lot ?? '—'}</span> · تنتهي {fmtDate(b?.expiryDate)}
                </div>
              </td>
              <td className={cn('px-2', WIDE)}>
                <span className="num text-xs">{b?.lot ?? '—'}</span>
              </td>
              <td className={cn('px-2 font-medium', WIDE)}>{fmtDate(b?.expiryDate)}</td>
              <td className="px-2 text-left font-semibold tabular-nums">{num(l.qty)}</td>
              <td className={cn('w-28 px-2 text-left text-ink-4', WIDE)}>........</td>
            </tr>
          );
        })}
      </PaperTable>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-canvas px-3 py-2.5 text-sm">
        <span>
          المجموع <b>{arCartons(cartonsIn(lines))}</b>
        </span>
        {kg > 0 && (
          <span className="text-xs text-ink-3">
            الوزن التقريبي <b className="tabular-nums">{num(Math.round(kg))}</b> كغ
          </span>
        )}
      </div>
      {note && <div className="mt-3 whitespace-pre-line text-xs leading-6 text-ink-2">ملاحظة: {note}</div>}
      <div className="mt-5 border-t border-line pt-3 text-2xs leading-5 text-ink-3">
        استلمت البضاعة المذكورة أعلاه بحالة سليمة. يُكتب أي نقص أو تلف في عمود «المستلم فعلاً» قبل التوقيع.
      </div>
      <SignLines names={['سلّمها', 'استلمها: الاسم والتوقيع والختم', 'التاريخ والساعة']} />
    </Sheet>
  );
}
