import type { ReactNode } from 'react';
import { KV, cn } from '../ui';
import { money } from '../../lib/format';
import type { SalesPaper } from '../../lib/salesPaper';
import { tafqit } from '../../lib/tafqit';

/** Who the paper is for. */
export const PaperParty = ({
  name,
  place,
  vatNo,
  crNo,
  phone,
  label = 'العميل / Customer',
}: {
  name: string;
  place: string;
  vatNo?: string;
  crNo?: string;
  phone?: string;
  label?: string;
}) => (
  <div>
    <div className="mb-1 text-2xs font-semibold text-ink-3">{label}</div>
    <div className="font-semibold">{name}</div>
    <div className="text-xs text-ink-3">{place}</div>
    {vatNo && (
      <div className="text-xs text-ink-3">
        الرقم الضريبي <span className="num">{vatNo}</span>
      </div>
    )}
    {crNo && (
      <div className="text-xs text-ink-3">
        السجل التجاري <span className="num">{crNo}</span>
      </div>
    )}
    {phone && (
      <div className="text-xs text-ink-3">
        الجوال <span className="num">{phone}</span>
      </div>
    )}
  </div>
);

/** Number, dates and terms at the top of a paper. A fact that is not known is left out. */
export const PaperFacts = ({ rows }: { rows: [name: string, value: ReactNode][] }) => (
  <div className="space-y-0.5 text-xs">
    {rows.map(
      ([k, v]) =>
        v && (
          <div key={k} className="flex justify-between gap-3">
            <span className="text-ink-3">{k}</span>
            <b className="font-medium">{v}</b>
          </div>
        ),
    )}
  </div>
);

/** The amount in words and in figures, at the foot of a paper. */
export const PaperTotals = ({ t, words = tafqit(t.total) }: { t: SalesPaper['totals']; words?: string }) => (
  <div className="mt-4 flex items-start justify-between gap-x-6 gap-y-3 max-sm:flex-col">
    <div className="max-w-xs text-xs leading-6 text-ink-3">{words}</div>
    <div className="w-full text-sm sm:w-72">
      <KV k="المجموع قبل الخصم" v={money(t.subtotal)} />
      {t.discount > 0 && <KV k="الخصم" v={`(${money(t.discount)})`} />}
      <KV k="الخاضع للضريبة" v={money(t.net)} />
      <KV k="ضريبة القيمة المضافة 15%" v={money(t.vat)} />
      <div className="mt-1 flex items-center justify-between rounded-xl bg-plum-800 px-3 py-2.5 text-white">
        <span>الإجمالي شامل الضريبة</span>
        <b className="text-lg tabular-nums">{money(t.total)} ر.س</b>
      </div>
    </div>
  </div>
);
/** For the cells of a column that a phone has no room for, and for what stands under the item instead of them. */
export const WIDE = 'max-sm:hidden',
  NARROW = 'sm:hidden';
/** The heads of a table on paper. The first ones are words, the others are figures. `wide`: columns that a phone leaves out. */
export const PaperTable = ({
  heads,
  words = 2,
  wide = [],
  children,
}: {
  heads: string[];
  words?: number;
  wide?: number[];
  children: ReactNode;
}) => (
  <div className="x-scroll">
    <table className="w-full text-sm">
      <thead>
        <tr className="bg-plum-800 text-2xs text-white">
          {heads.map((h, k) => (
            <th
              key={h}
              className={cn('px-2 py-2 font-medium', k >= words ? 'text-left' : 'text-right', wide.includes(k) && WIDE)}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);
