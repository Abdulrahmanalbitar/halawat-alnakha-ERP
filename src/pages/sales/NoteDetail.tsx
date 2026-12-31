import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useDB } from '../../data/store';
import { Badge, Card, CardHeader, IconButton, KV, NotThere, PageHeader } from '../../components/ui';
import { EInvoiceCard, FixButton, PaperState, PrintTax } from '../../components/einvoice';
import { PdfTax } from '../../components/PdfTax';
import { money } from '../../lib/format';
import { PAYMENT } from '../../lib/salesPaper';
import { EntryCard } from './DocCards';
import { SalesSheet } from './SalesSheet';
import { zatcaOf } from './shared';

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
  const left = n.total - n.applied;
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
            <PdfTax d={n} />
            <PrintTax d={n} />
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0">
          <PaperState d={n} />
          <SalesSheet d={n} />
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
