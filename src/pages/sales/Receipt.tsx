import { Logo } from '../../components/brand';
import { PaperSeal } from '../../components/einvoice';
import { useDB } from '../../data/store';
import type { Invoice } from '../../data/types';
import { arCartons } from '../../lib/ar';
import { money, num } from '../../lib/format';
import { INTERNAL, salesPaper, type PaperSide } from '../../lib/salesPaper';

const Rule = () => <div className="my-2 border-t border-dashed border-ink-4" />;
const Side = ({ s, bold }: { s: PaperSide; bold?: boolean }) => (
  <div className="text-2xs leading-4 text-ink-2">
    <div className={bold ? 'text-xs font-semibold text-ink' : 'font-medium'}>{s.name}</div>
    {s.place && <div>{s.place}</div>}
    {[
      ['الرقم الضريبي', s.vatNo],
      ['السجل التجاري', s.crNo],
    ].map(
      ([k, v]) =>
        v && (
          <div key={k}>
            {k} <span className="num">{v}</span>
          </div>
        ),
    )}
  </div>
);
/** The slip of a sale at the counter, for a roll of 80 mm. */
export function Receipt({ d }: { d: Invoice }) {
  const p = salesPaper(useDB(), d),
    full = d.kind === 'standard';
  return (
    <div className="print-sheet print-receipt mx-auto w-[280px] text-center text-xs">
      <div className="flex justify-center">
        <Logo />
      </div>
      <div className="mt-2">
        <Side s={p.seller} bold />
      </div>
      <div className="mt-2 font-semibold">{p.title}</div>
      <div className="text-2xs">
        <span className="num">{p.no}</span> · {p.facts.find(f => f.name === 'التاريخ')?.value}
      </div>
      {full && (
        <>
          <Rule />
          <Side s={p.buyer} />
        </>
      )}
      <Rule />
      <div className="flex justify-between text-2xs text-ink-3">
        <span>الصنف</span>
        <span>شامل الضريبة</span>
      </div>
      {p.rows.map((r, k) => (
        <div key={k} className="py-0.5 text-right">
          <div>
            {r.name}
            {r.free > 0 && <span className="text-2xs text-ink-3"> (منها {arCartons(r.free)} مجاناً)</span>}
          </div>
          <div className="flex justify-between gap-2 text-2xs text-ink-3">
            <span>
              {num(r.qty)} × {money(r.price)}
              {r.off > 0 && ` · خصم ${money(r.off)}`}
              {full && (
                <span className="block">
                  الصافي {money(r.net)} · الضريبة 15% {money(r.vat)}
                </span>
              )}
            </span>
            <span className="tabular-nums text-ink">{money(r.total)}</span>
          </div>
        </div>
      ))}
      <Rule />
      <div className="flex justify-between">
        <span>الخاضع للضريبة</span>
        <span className="tabular-nums">{money(p.totals.net)}</span>
      </div>
      <div className="flex justify-between">
        <span>ضريبة القيمة المضافة 15%</span>
        <span className="tabular-nums">{money(p.totals.vat)}</span>
      </div>
      <div className="mt-1 flex items-baseline justify-between font-bold">
        <span>الإجمالي شامل الضريبة</span>
        <span className="text-base tabular-nums">{money(p.totals.total)}</span>
      </div>
      {p.official ? (
        <div className="mt-3 flex justify-center">
          <PaperSeal d={d} receipt />
        </div>
      ) : (
        <div className="mt-3 rounded-lg border border-dashed border-line-2 py-1.5 text-2xs text-ink-3">{INTERNAL}</div>
      )}
      <div className="mt-2 text-2xs text-ink-3">شكراً لزيارتكم</div>
    </div>
  );
}
