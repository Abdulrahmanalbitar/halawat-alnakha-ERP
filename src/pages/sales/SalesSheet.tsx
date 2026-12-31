import { PaperSeal, Unapproved } from '../../components/einvoice';
import { PaperHead } from '../../components/print/PaperHead';
import { PaperFacts, PaperParty, PaperTotals } from '../../components/print/parts';
import { Card, PageLink } from '../../components/ui';
import { useDB } from '../../data/store';
import type { TaxDoc } from '../../lib/einvoice/paper';
import { salesPaper } from '../../lib/salesPaper';
import { LinesTable } from './LinesTable';

const NUMBER = /^[A-Z]+[-\d]+$/;
/** The paper of an invoice or of a credit note, on the screen and in print. */
export function SalesSheet({ d }: { d: TaxDoc }) {
  const p = salesPaper(useDB(), d);
  return (
    <Card className="print-sheet !p-4 sm:!p-7">
      <PaperHead title={p.title} en={p.en} />
      <div className="grid grid-cols-1 gap-6 py-5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <PaperParty {...p.buyer} />
        <PaperFacts
          rows={p.facts.map(({ name, value, to }) => [
            name,
            to ? (
              <PageLink to={to} className="num" look="text-plum-700 hover:underline print:text-ink">
                {value}
              </PageLink>
            ) : (
              <span className={NUMBER.test(value) ? 'num' : undefined}>{value}</span>
            ),
          ])}
        />
        <PaperSeal d={d} />
      </div>
      <LinesTable rows={p.rows} />
      <PaperTotals t={p.totals} words={p.words} />
      <Unapproved d={d} />
      {p.foot && <div className="mt-6 whitespace-pre-line border-t border-line pt-3 text-2xs text-ink-4">{p.foot}</div>}
    </Card>
  );
}
