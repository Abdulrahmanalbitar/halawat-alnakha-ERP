import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Printer, RotateCcw, Wallet } from 'lucide-react';
import { useDB, useMay } from '../../data/store';
import type { Invoice } from '../../data/types';
import { Badge, Button, Card, CardHeader, IconButton, KV, NotThere, PageHeader, PageLink, Segmented } from '../../components/ui';
import { DeliveryNote } from '../../components/orders/papers';
import { partyOf } from '../../lib/salesOrders';
import { EInvoiceCard, FixButton, PaperSeal, PaperState, PrintTax, Unapproved } from '../../components/einvoice';
import { PaperHead } from '../../components/print/PaperHead';
import { PaperFacts, PaperParty, PaperTotals } from '../../components/print/parts';
import { PAY_STATE, customerMap, outstanding, payState, repMap } from '../../lib/selectors';
import { fmtDate, fmtHijri } from '../../lib/dates';
import { money, pct } from '../../lib/format';
import { customerPlace, issuedAt } from '../../lib/einvoice/paper';
import { PAYMENT, paperOf, zatcaOf } from './shared';
import { CollectionCard, EntryCard } from './DocCards';
import { LinesTable } from './LinesTable';
import { OpeningInvoice } from './OpeningInvoice';
import { ReturnModal } from './ReturnModal';
import { printPage } from '../../lib/export';

export default function InvoiceDetail() {
  const { id } = useParams(),
    i = useDB().invoices.find(x => x.id === id);
  if (!i)
    return (
      <NotThere title="الفاتورة غير موجودة" sub="تأكد من الرقم أو ابحث عنها في القائمة" list="كل الفواتير" to="/sales/invoices" />
    );
  return i.opening ? <OpeningInvoice i={i} /> : <InvoicePaper i={i} />;
}

function InvoicePaper({ i }: { i: Invoice }) {
  const db = useDB(),
    may = useMay(),
    nav = useNavigate();
  const [ret, setRet] = useState(false),
    [view, setView] = useState<'invoice' | 'note'>('invoice');
  const c = customerMap(db).get(i.customerId)!,
    co = db.company,
    paper = paperOf(i),
    st = payState(db, i),
    out = outstanding(db).get(i.id) ?? 0,
    [day, time] = issuedAt(i).split('T'),
    margin = i.net ? (i.net - i.cost) / i.net : 0,
    order = i.orderId && (
      <PageLink to={`/sales/orders/${i.orderId}`} className="num" look="text-plum-700 hover:underline print:text-ink">
        {i.orderId}
      </PageLink>
    );
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الفواتير']}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/sales/invoices')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{i.id}</span>
            <Badge tone={PAY_STATE[st].tone}>{PAY_STATE[st].label}</Badge>
            <Badge tone={zatcaOf(i).tone} dot>
              زاتكا: {zatcaOf(i).label}
            </Badge>
          </span>
        }
        actions={
          <>
            <FixButton d={i} />
            <Button op="creditNote" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setRet(true)}>
              مرتجع
            </Button>
            {out > 0.01 && (
              <Button
                op="voucher"
                icon={<Wallet className="h-4 w-4" />}
                onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${c.id}&doc=${i.id}`)}
              >
                سند قبض
              </Button>
            )}
            {view === 'invoice' ? (
              <PrintTax d={i} />
            ) : (
              <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
                طباعة
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0">
          {i.channel !== 'pos' && (
            <div className="no-print mb-3">
              <Segmented
                value={view}
                onChange={setView}
                items={[
                  { value: 'invoice', label: 'الفاتورة' },
                  { value: 'note', label: 'سند التسليم' },
                ]}
              />
            </div>
          )}
          <PaperState d={i} />
          {view === 'note' ? (
            <DeliveryNote
              party={partyOf(db, i)}
              lines={i.lines}
              note={db.orders.find(o => o.id === i.orderId)?.note}
              facts={[
                ['رقم الطلب', order],
                ['رقم الفاتورة', <span className="num">{i.id}</span>],
                ['التاريخ', fmtDate(i.date)],
                ['المندوب', i.repId && repMap(db).get(i.repId)?.name],
              ]}
            />
          ) : (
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
                    ['رقم الفاتورة', <span className="num">{i.id}</span>],
                    [
                      'التاريخ',
                      <>
                        {fmtDate(day)} <span className="num">{time}</span>
                      </>,
                    ],
                    ['هجري', fmtHijri(day)],
                    ['التوريد', day !== i.date && fmtDate(i.date)],
                    ['الدفع', PAYMENT[i.payment]],
                    ['الاستحقاق', fmtDate(i.dueDate)],
                    ['الطلب', order],
                  ]}
                />
                <PaperSeal d={i} />
              </div>
              <LinesTable lines={i.lines} offers />
              <PaperTotals t={i} />
              <Unapproved d={i} kind={i.kind} />
              {co.invoiceNote && (
                <div className="whitespace-pre-line mt-6 border-t border-line pt-3 text-2xs text-ink-4">{co.invoiceNote}</div>
              )}
            </Card>
          )}
        </div>
        <div className="no-print space-y-4">
          <EInvoiceCard d={i} />
          <CollectionCard i={i} />
          <EntryCard jeId={i.jeId} />
          {may('cost') && (
            <Card>
              <CardHeader title="الربحية" />
              <KV k="التكلفة الواصلة" v={money(i.cost)} />
              <KV k="الربح" v={money(i.net - i.cost)} />
              <KV k="الهامش" v={<Badge tone={margin > 0.15 ? 'ok' : 'warn'}>{pct(margin, 1)}</Badge>} />
              {i.repId && <KV k="المندوب" v={repMap(db).get(i.repId)?.name} />}
            </Card>
          )}
        </div>
      </div>
      {ret && <ReturnModal invoice={i} onClose={() => setRet(false)} />}
    </div>
  );
}
