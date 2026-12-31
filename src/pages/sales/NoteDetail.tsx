import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { invoiceTotals } from '../../data/engine';
import { useDB } from '../../data/store';
import { Badge, Card, CardHeader, IconButton, KV, NotThere, PageHeader, PageLink } from '../../components/ui';
import { EInvoiceCard, FixButton, PaperSeal, PaperState, PrintTax, Unapproved } from '../../components/einvoice';
import { PaperHead } from '../../components/print/PaperHead';
import { PaperFacts, PaperParty, PaperTotals } from '../../components/print/parts';
import { customerPlace, issuedAt } from '../../lib/einvoice/paper';
import { customerMap } from '../../lib/selectors';
import { fmtDate, fmtHijri } from '../../lib/dates';
import { money } from '../../lib/format';
import { EntryCard } from './DocCards';
import { LinesTable } from './LinesTable';
import { PAYMENT, notePaperOf, zatcaOf } from './shared';

/** A return of goods: the paper for the customer, and what became of the goods and of his money. */
export default function NoteDetail() {
  const { id } = useParams(),
    db = useDB(),
    nav = useNavigate(),
    n = db.creditNotes.find(x => x.id === id),
    i = n && db.invoices.find(x => x.id === n.invoiceId);
  if (!n || !i)
    return (
      <NotThere title="الإشعار غير موجود" sub="تأكد من الرقم أو ابحث عنه في القائمة" list="كل المرتجعات" to="/sales/returns" />
    );
  const c = customerMap(db).get(n.customerId)!,
    paper = notePaperOf(i.kind, n.zatca),
    [day, time] = issuedAt(n).split('T'),
    left = n.total - n.applied;
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'المرتجعات']}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/sales/returns')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{n.id}</span>
            <Badge tone={zatcaOf(n).tone} dot>
              زاتكا: {zatcaOf(n).label}
            </Badge>
          </span>
        }
        actions={
          <>
            <FixButton d={n} />
            <PrintTax d={n} />
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0">
          <PaperState d={n} />
          <Card className="print-sheet !p-4 sm:!p-7">
            <PaperHead title={paper.title} en={paper.en} />
            <div className="grid grid-cols-1 gap-6 py-5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <PaperParty
                name={c.name}
                place={customerPlace(c)}
                vatNo={c.vatNo}
                crNo={i.kind === 'standard' && !c.vatNo ? c.crNo : undefined}
              />
              <PaperFacts
                rows={[
                  ['رقم الإشعار', <span className="num">{n.id}</span>],
                  [
                    'التاريخ',
                    <>
                      {fmtDate(day)} {n.zatca.issued && <span className="num">{time}</span>}
                    </>,
                  ],
                  ['هجري', fmtHijri(day)],
                  [
                    'عن الفاتورة',
                    <PageLink to={`/sales/invoices/${i.id}`} className="num" look="text-plum-700 hover:underline print:text-ink">
                      {n.of ?? i.id}
                    </PageLink>,
                  ],
                  ['السبب', n.reason],
                ]}
              />
              <PaperSeal d={n} />
            </div>
            <LinesTable lines={n.lines} />
            <PaperTotals t={invoiceTotals(n.lines)} />
            <Unapproved d={n} kind={i.kind} />
          </Card>
        </div>
        <div className="no-print space-y-4">
          <EInvoiceCard d={n} />
          <Card>
            <CardHeader title="أثر المرتجع" />
            <div className="divide-y divide-line">
              <KV k="البضاعة" v={<Badge tone={n.restock ? 'ok' : 'warn'}>{n.restock ? 'رجعت للمخزون' : 'تالفة'}</Badge>} />
              {i.payment === 'credit' ? (
                <>
                  <KV k="نزل من الفاتورة" v={money(n.applied)} />
                  {left > 0.005 && <KV k="رصيد للعميل" v={money(left)} />}
                </>
              ) : (
                <KV k={`رُدّ للعميل، وكان دفعها ${PAYMENT[i.payment]}`} v={money(n.total)} />
              )}
            </div>
          </Card>
          <EntryCard jeId={n.jeId} />
        </div>
      </div>
    </div>
  );
}
