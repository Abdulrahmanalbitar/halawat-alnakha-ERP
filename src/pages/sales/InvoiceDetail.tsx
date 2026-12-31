import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Printer, RotateCcw, Wallet } from 'lucide-react';
import { useDB, useMay } from '../../data/store';
import type { Invoice } from '../../data/types';
import { Badge, Button, Card, CardHeader, IconButton, KV, NotThere, PageHeader, PageLink, Segmented } from '../../components/ui';
import { DeliveryNote } from '../../components/orders/papers';
import { PdfTax } from '../../components/PdfTax';
import { partyOf } from '../../lib/salesOrders';
import { EInvoiceCard, FixButton, PaperState, PrintTax } from '../../components/einvoice';
import { PAY_STATE, outstanding, payState, repMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money, pct } from '../../lib/format';
import { zatcaOf } from './shared';
import { CollectionCard, EntryCard } from './DocCards';
import { OpeningInvoice } from './OpeningInvoice';
import { ReturnModal } from './ReturnModal';
import { SalesSheet } from './SalesSheet';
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
  const st = payState(db, i),
    out = outstanding(db).get(i.id) ?? 0,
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
                onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${i.customerId}&doc=${i.id}`)}
              >
                سند قبض
              </Button>
            )}
            {view === 'invoice' ? (
              <>
                <PdfTax d={i} />
                <PrintTax d={i} />
              </>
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
            <SalesSheet d={i} />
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
