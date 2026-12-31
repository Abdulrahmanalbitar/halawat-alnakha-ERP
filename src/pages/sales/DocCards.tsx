import { useNavigate } from 'react-router-dom';
import type { Invoice } from '../../data/types';
import { useDB } from '../../data/store';
import { Button, Card, CardHeader, PageLink } from '../../components/ui';
import { sees } from '../../lib/access';
import { accountMap, outstanding } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money } from '../../lib/format';
import { PAYMENT } from '../../lib/salesPaper';

/** Receipts and credit notes that reduced the balance of an invoice. */
export function CollectionCard({ i }: { i: Invoice }) {
  const db = useDB(),
    out = outstanding(db).get(i.id) ?? 0,
    paid = db.vouchers.filter(v => v.status === 'posted' && v.allocations.some(a => a.docId === i.id)),
    notes = db.creditNotes.filter(n => n.invoiceId === i.id);
  return (
    <Card>
      <CardHeader title="التحصيل" sub={out > 0.01 ? `المتبقي ${money(out)} ر.س` : 'لا يوجد متبقٍ'} />
      {i.payment !== 'credit' && <div className="text-sm text-ink-3">دُفعت {PAYMENT[i.payment]} عند البيع</div>}
      {i.payment === 'credit' && !paid.length && !notes.length && <div className="text-sm text-ink-3">لم يصل منها شيء بعد</div>}
      {paid.map(v => (
        <PageLink
          key={v.id}
          to={`/finance/vouchers/${v.id}`}
          className="flex w-full justify-between border-t border-line py-2 text-sm"
          look="hover:bg-canvas/60"
        >
          <span className="num">{v.id}</span>
          <span className="text-ink-3">{fmtDate(v.date)}</span>
          <b className="tabular-nums">{money(v.allocations.find(a => a.docId === i.id)!.amount)}</b>
        </PageLink>
      ))}
      {notes.map(n => (
        <PageLink
          key={n.id}
          to={`/sales/returns/${n.id}`}
          className="flex w-full justify-between border-t border-line py-2 text-sm text-info"
          look="hover:bg-canvas/60"
        >
          <span className="num">{n.id}</span>
          <span>إشعار دائن</span>
          <b className="tabular-nums">{money(n.total)}</b>
        </PageLink>
      ))}
    </Card>
  );
}

/** The entry behind a document. `only` keeps the lines of one document when the entry holds many of them. */
export function EntryCard({ jeId, only }: { jeId?: string; only?: string }) {
  const db = useDB(),
    nav = useNavigate(),
    am = accountMap(db),
    je = db.journal.find(j => j.id === jeId);
  // Without the ledger only some lines of it are here, and half an entry says something wrong
  if (!je || !sees(db, 'journal')) return null;
  return (
    <Card>
      <CardHeader
        title="القيد المحاسبي"
        sub={<span className="num">{je.no}</span>}
        actions={
          <Button op="finance.view" size="sm" onClick={() => nav(`/finance/journal?je=${je.id}`)}>
            فتح
          </Button>
        }
      />
      <table className="w-full text-xs">
        <tbody>
          {je.lines
            .filter(l => !only || l.note === only)
            .map((l, k) => (
              <tr key={k} className="border-t border-line">
                <td className={`py-1.5 ${l.credit ? 'ps-3' : ''}`}>{am.get(l.account)?.name}</td>
                <td className="text-left tabular-nums">{l.debit ? money(l.debit) : ''}</td>
                <td className="text-left tabular-nums text-ink-3">{l.credit ? money(l.credit) : ''}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </Card>
  );
}
