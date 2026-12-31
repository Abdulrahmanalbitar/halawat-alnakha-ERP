import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Truck, Undo2, Wallet } from 'lucide-react';
import type { Bill } from '../../data/types';
import { openAdvances } from '../../data/engine';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Drawer, KV, Section, type Tone, PageLink } from '../../components/ui';
import { ReasonModal } from '../../components/common';
import { TODAY, daysFromToday, diffDays, fmtDate } from '../../lib/dates';
import { arDays } from '../../lib/ar';
import { money } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';
import { billsOut, supplierMap } from '../../lib/selectors';

export const billState = (b: Bill, open: number): [Tone, string] => {
  const d = daysFromToday(b.dueDate);
  return b.cancelled
    ? ['neutral', 'ملغاة']
    : open <= 0.01
      ? ['ok', 'مسددة']
      : d < 0
        ? ['bad', `متأخرة ${arDays(diffDays(TODAY, b.dueDate))}`]
        : d <= 7
          ? ['gold', d === 0 ? 'تستحق اليوم' : `تستحق بعد ${arDays(d)}`]
          : ['info', 'مفتوحة'];
};

/** A supplier's bill with everything that was paid on it, and what can still be done with it. */
export function BillDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    [drop, setDrop] = useState(false),
    b = db.bills.find(x => x.id === id);
  if (!b) return null;
  const open = billsOut(db).get(b.id) ?? 0,
    ahead = r2(sumBy(openAdvances(db, b.supplierId), v => v.unallocated)),
    use = r2(Math.min(open, ahead)),
    paid = db.vouchers.flatMap(v =>
      v.status === 'posted'
        ? v.allocations.filter(a => a.docId === b.id).map(a => ({ v, amount: a.amount, ahead: !!a.jeId }))
        : [],
    ),
    stocked = db.batches.some(x => x.shipmentId === b.id),
    // What is on a shipment is dropped from its file, and what was paid has to be taken back first
    why = b.cancelled
      ? ''
      : b.shipmentId
        ? 'هذه الفاتورة على شحنة، فتُستبعد من ملف الشحنة'
        : stocked
          ? 'دخلت بضاعة هذه الفاتورة المستودع، فلا تُلغى'
          : paid.some(x => !x.ahead)
            ? 'لإلغاء الفاتورة ألغِ سند صرفها أولاً'
            : '',
    [tone, label] = billState(b, open);
  return (
    <Drawer
      open
      onClose={onClose}
      width={520}
      title={<span className="num">{b.id}</span>}
      sub={supplierMap(db).get(b.supplierId)?.name}
      footer={
        b.cancelled ? undefined : (
          <>
            {!why && (
              <Button
                op="billCancel"
                size="sm"
                variant="danger"
                icon={<Undo2 className="h-3.5 w-3.5" />}
                onClick={() => setDrop(true)}
              >
                إلغاء الفاتورة
              </Button>
            )}
            <div className="flex-1" />
            {use > 0.01 && (
              <Button op="advanceApply" size="sm" onClick={() => act('advanceApply', { billId: b.id, amount: use })}>
                خصم {money(use)} من الدفعة المقدمة
              </Button>
            )}
            {open > 0.01 && (
              <Button
                op="voucher"
                size="sm"
                variant="primary"
                icon={<Wallet className="h-3.5 w-3.5" />}
                onClick={() => nav(`/finance/vouchers/new?kind=payment&party=${b.supplierId}&doc=${b.id}`)}
              >
                سداد
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex items-center justify-between gap-3">
        <Badge tone={tone} dot>
          {label}
        </Badge>
        <div className="text-left">
          <div className="text-2xs text-ink-3">المتبقي</div>
          <div className="text-xl font-semibold tabular-nums">{money(open)} ر.س</div>
        </div>
      </div>
      <p className="mt-2 text-sm leading-6">{b.desc}</p>
      {b.cancelled && (
        <p className="mt-2 rounded-xl bg-canvas p-3 text-xs leading-5 text-ink-2">
          أُلغيت في {fmtDate(b.cancelled)} بقيد عكسي. السبب: {b.cancelReason}
        </p>
      )}
      <div className="mt-3 divide-y divide-line">
        <KV k="رقم فاتورة المورد" v={<span className="num">{b.ref || '—'}</span>} />
        <KV k="التاريخ" v={fmtDate(b.date)} />
        <KV k="الاستحقاق" v={fmtDate(b.dueDate)} />
        <KV k="قبل الضريبة" v={money(b.amount)} />
        {b.currency === 'USD' && <KV k="بالدولار" v={`${money(b.amountFx)} $`} />}
        <KV k={b.importVat ? 'ضريبة الاستيراد' : 'الضريبة'} v={money(b.vat)} />
        <KV k="الإجمالي" v={<b>{money(b.amount + b.vat)} ر.س</b>} />
        {!!b.credited && <KV k="خُصم منها بسبب نقص أو تلف" v={money(b.credited)} />}
      </div>
      <Section title="المدفوع">
        {paid.length ? (
          <div className="divide-y divide-line">
            {paid.map((x, i) => (
              <PageLink
                key={i}
                to={`/finance/vouchers/${x.v.id}`}
                className="flex w-full items-center justify-between gap-3 py-2 text-right text-sm"
                look="hover:bg-canvas/60"
              >
                <span>
                  <span className="num font-medium text-plum-700">{x.v.id}</span>
                  <span className="block text-2xs text-ink-3">
                    {fmtDate(x.v.date)}
                    {x.ahead && ' · من دفعة مقدمة'}
                  </span>
                </span>
                <b className="tabular-nums">{money(x.amount)}</b>
              </PageLink>
            ))}
          </div>
        ) : (
          <p className="text-xs text-ink-3">لم يُدفع منها شيء بعد</p>
        )}
      </Section>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {b.shipmentId && (
          <Button
            op="shipments.view"
            size="sm"
            icon={<Truck className="h-3.5 w-3.5" />}
            onClick={() => nav(`/shipments/${b.shipmentId}`)}
          >
            ملف الشحنة <span className="num">{b.shipmentId}</span>
          </Button>
        )}
        {b.jeId && (
          <Button op="finance.view" size="sm" onClick={() => nav(`/finance/journal?je=${b.jeId}`)}>
            القيد المحاسبي
          </Button>
        )}
      </div>
      {why && <p className="mt-3 text-2xs leading-5 text-ink-3">{why}</p>}
      {drop && (
        <ReasonModal
          title={`إلغاء الفاتورة ${b.id}`}
          sub="يُسجل قيد عكسي، وتبقى الفاتورة في السجل بحالة ملغاة"
          reasons={['سُجلت مرتين', 'خطأ في المبلغ', 'خطأ في المورد', 'ألغى المورد فاتورته']}
          yes="إلغاء الفاتورة"
          onYes={reason => act('billCancel', { id: b.id, reason })}
          onClose={() => setDrop(false)}
        />
      )}
    </Drawer>
  );
}
