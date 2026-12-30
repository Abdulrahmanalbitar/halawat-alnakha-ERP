import { useNavigate } from 'react-router-dom';
import { ArrowRight, FileText, Wallet } from 'lucide-react';
import type { Invoice } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, Button, Card, CardHeader, IconButton, KV, PageHeader } from '../../components/ui';
import { PAY_STATE, customerMap, outstanding, payState } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money } from '../../lib/format';
import { CollectionCard, EntryCard } from './DocCards';
import { zatcaOf } from './shared';

/** An invoice the company issued before the system. Only its balance is here, so there is nothing to print or return. */
export function OpeningInvoice({ i }: { i: Invoice }) {
  const db = useDB(),
    nav = useNavigate(),
    c = customerMap(db).get(i.customerId)!,
    out = outstanding(db).get(i.id) ?? 0,
    st = payState(db, i);
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الفواتير']}
        title={
          <span className="flex items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/sales/invoices')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{i.id}</span>
            <Badge tone={PAY_STATE[st].tone}>{PAY_STATE[st].label}</Badge>
            <Badge tone={zatcaOf(i).tone}>{zatcaOf(i).label}</Badge>
          </span>
        }
        actions={
          <>
            <Button op="customers.view" onClick={() => nav(`/customers/${c.id}`)}>
              ملف العميل
            </Button>
            {out > 0.01 && (
              <Button
                op="voucher"
                variant="primary"
                icon={<Wallet className="h-4 w-4" />}
                onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${c.id}&doc=${i.id}`)}
              >
                سند قبض
              </Button>
            )}
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
        <Card>
          <CardHeader
            icon={<FileText className="h-4 w-4" />}
            title="رصيد فاتورة قديمة"
            sub="صدرت قبل بدء العمل على النظام، لذلك لا تظهر أصنافها ولا تدخل في مبيعات النظام ولا في إقرار الضريبة"
          />
          <div className="divide-y divide-line">
            <KV k="العميل" v={c.name} />
            <KV k="تاريخ الفاتورة" v={fmtDate(i.date)} />
            <KV k="تاريخ الاستحقاق" v={fmtDate(i.dueDate)} />
            <KV k="الرصيد عند بدء النظام" v={`${money(i.total)} ر.س`} />
            <KV k="المتبقي اليوم" v={<b className={out > 0.01 ? 'text-bad' : 'text-ok'}>{money(out)} ر.س</b>} />
            {i.note && <KV k="ملاحظة" v={i.note} />}
          </div>
        </Card>
        <div className="space-y-4">
          <CollectionCard i={i} />
          <EntryCard jeId={i.jeId} only={i.id} />
        </div>
      </div>
    </div>
  );
}
