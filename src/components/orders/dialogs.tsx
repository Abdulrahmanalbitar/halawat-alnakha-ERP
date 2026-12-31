import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import type { SalesOrder } from '../../data/types';
import { invoiceTotals } from '../../data/engine';
import { itemsOf } from '../../data/orderOps';
import { useAct, useDB } from '../../data/store';
import { ProductCell, ReasonModal } from '../common';
import { CardGaps } from '../einvoice';
import { Button, Field, Input, KV, Modal, NumberInput, Segmented, cn } from '../ui';
import { arCartons } from '../../lib/ar';
import { TODAY, addDays, dayName } from '../../lib/dates';
import { taxGaps } from '../../lib/einvoice/paper';
import { money, money0, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { allocate, cartonsIn, nextDelivery } from '../../lib/salesOrders';
import { custBalances, customerMap, productMap, repMap } from '../../lib/selectors';

type Pay = 'credit' | 'cash' | 'rep' | 'mada';

/** The goods leave: how the customer pays, and the invoice for exactly the cartons that were prepared. */
export function PostOrder({ o, onClose }: { o: SalesOrder; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    c = customerMap(db).get(o.customerId)!,
    rep = repMap(db).get(o.repId),
    t = invoiceTotals(itemsOf(o)),
    bal = custBalances(db).get(c.id) ?? 0,
    lends = c.creditLimit > 0 && c.status === 'active',
    left = c.creditLimit - bal,
    fits = lends && t.total <= left + 0.5,
    [pay, setPay] = useState<Pay>(fits ? 'credit' : rep ? 'rep' : 'cash');
  const post = async () => {
    const r = await act('orderPost', {
      id: o.id,
      payment: pay === 'rep' ? 'cash' : pay,
      channel: pay === 'rep' ? 'van' : 'warehouse',
    });
    if (!r.ok) return;
    onClose();
    nav(`/sales/invoices/${r.ref}`);
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={480}
      title={`فاتورة الطلب ${o.id}`}
      sub={c.name}
      footer={
        <>
          <Button onClick={onClose}>رجوع</Button>
          <Button variant="primary" disabled={(pay === 'credit' && !fits) || taxGaps(db, c).length > 0} onClick={post}>
            إصدار الفاتورة وتسليم البضاعة
          </Button>
        </>
      }
    >
      <div className="rounded-xl bg-canvas px-3 py-1.5">
        <KV k="الكراتين المجهزة" v={arCartons(cartonsIn(o.picks ?? []))} />
        <KV k="الصافي" v={money(t.net)} />
        <KV k="الضريبة 15%" v={money(t.vat)} />
        <KV k="الإجمالي" v={<b className="text-base tabular-nums">{money(t.total)} ر.س</b>} />
      </div>
      {/* Not a label: a click beside the buttons would press the first of them */}
      <div className="mt-4 text-xs font-medium text-ink-2">كيف يدفع العميل؟</div>
      <div className="mt-1.5">
        <Segmented
          value={pay}
          onChange={setPay}
          items={[
            ...(lends ? [{ value: 'credit' as const, label: 'آجل' }] : []),
            ...(rep ? [{ value: 'rep' as const, label: 'نقد مع المندوب' }] : []),
            { value: 'cash', label: 'نقد في الصندوق' },
            { value: 'mada', label: 'مدى' },
          ]}
        />
      </div>
      <div className="mt-2 text-xs leading-5 text-ink-3">
        {pay === 'credit'
          ? fits
            ? `يُسجّل على حسابه، والمتبقي من حده بعدها ${money0(left - t.total)} ر.س`
            : ''
          : pay === 'rep'
            ? `يستلم ${rep!.name} المبلغ، ويبقى في عهدته حتى يورّده للصندوق`
            : pay === 'cash'
              ? 'دخل المبلغ صندوق الشركة'
              : 'دُفع على جهاز مدى'}
      </div>
      <CardGaps c={c} className="mt-3" />
      {lends && !fits && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          المتبقي من حد الائتمان {money(Math.max(0, left))} ر.س فقط. حصّل دفعة منه أولاً، أو يدفع هذه الفاتورة نقداً.
        </div>
      )}
      {!lends && c.creditLimit > 0 && (
        <div className="mt-3 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
          البيع الآجل غير مفتوح لهذا العميل الآن، فيدفع عند التسليم.
        </div>
      )}
    </Modal>
  );
}

/** What is here leaves on its day, and the rest becomes an order of its own with the same prices. */
export function SplitOrder({ o, onClose }: { o: SalesOrder; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    pm = productMap(db),
    covers = allocate(db).covers.get(o.id),
    arrives = covers
      ?.flatMap(x => x.road.map(r => r.ship.eta))
      .sort()
      .at(-1),
    // A day to unload and count the truck
    [day, setDay] = useState(
      arrives && arrives >= TODAY
        ? nextDelivery(arrives)
        : nextDelivery(addDays(o.deliveryDate > TODAY ? o.deliveryDate : TODAY, 6)),
    ),
    [now, setNow] = useState<(number | '')[]>(() => o.lines.map((l, i) => (covers ? covers[i].here : l.qty)));
  const rest = o.lines
      .map((l, i) => ({ productId: l.productId, qty: l.qty - Math.min(l.qty, Number(now[i])) }))
      .filter(l => l.qty > 0),
    out = cartonsIn(o.lines) - sumBy(rest, l => l.qty),
    ok = out > 0 && rest.length > 0 && day >= TODAY;
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title={`تقسيم الطلب ${o.id}`}
      sub="الموجود يخرج بموعده، والباقي يصير طلباً ثانياً بنفس الأسعار"
      footer={
        <>
          <span className="me-auto text-xs text-ink-3">
            {out > 0 && rest.length > 0
              ? `الآن ${arCartons(out)}، ولاحقاً ${arCartons(sumBy(rest, l => l.qty))}`
              : 'وزّع الكميات بين الطلبين'}
          </span>
          <Button onClick={onClose}>رجوع</Button>
          <Button
            variant="primary"
            disabled={!ok}
            onClick={async () => {
              const r = await act('orderSplit', { id: o.id, rest, deliveryDate: day });
              if (!r.ok) return;
              onClose();
              nav(`/sales/orders/${o.id}`);
            }}
          >
            تقسيم الطلب
          </Button>
        </>
      }
    >
      <div className="divide-y divide-line rounded-xl border border-line">
        {o.lines.map((l, i) => {
          const later = l.qty - Math.min(l.qty, Number(now[i]));
          return (
            <div key={l.productId} className="grid grid-cols-[minmax(0,1fr)_84px_84px] items-center gap-3 px-3 py-2.5">
              <ProductCell
                p={pm.get(l.productId)!}
                size={30}
                sub={`المطلوب ${num(l.qty)}${covers ? `، في المستودع ${num(covers[i].here)}` : ''}`}
              />
              <label className="text-2xs text-ink-3">
                يخرج الآن
                <NumberInput
                  whole
                  most={l.qty}
                  className="mt-1 !h-8"
                  aria-label={`يخرج الآن من ${pm.get(l.productId)!.name}`}
                  value={now[i]}
                  onValue={v => setNow(now.map((x, k) => (k === i ? v : x)))}
                />
              </label>
              <div className="text-2xs text-ink-3">
                لاحقاً
                <div
                  className={cn(
                    'mt-1 flex h-8 items-center text-sm font-semibold tabular-nums',
                    later ? 'text-ink' : 'text-ink-4',
                  )}
                >
                  {num(later)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <Field
        className="mt-4 max-w-60"
        label="موعد تسليم الباقي"
        hint={dayName(day)}
        error={day < TODAY ? 'التاريخ مضى' : undefined}
      >
        <Input type="date" min={TODAY} value={day} onChange={e => e.target.value && setDay(e.target.value)} />
      </Field>
    </Modal>
  );
}

export const CancelOrder = ({ o, onClose }: { o: SalesOrder; onClose: () => void }) => {
  const act = useAct();
  return (
    <ReasonModal
      title={`إلغاء الطلب ${o.id}؟`}
      sub={o.status === 'ready' ? 'كراتينه المحجوزة ترجع للبيع، ويبقى الطلب في السجل' : 'يبقى الطلب في السجل مع سبب إلغائه'}
      reasons={['العميل ألغى الطلب', 'البضاعة غير متوفرة', 'لم نتفق على الدفع', 'سُجّل بالخطأ']}
      yes="إلغاء الطلب"
      onYes={reason => void act('orderCancel', { id: o.id, reason })}
      onClose={onClose}
    />
  );
};
/** From the warehouse back to the seller. What was set aside is for sale again. */
export const BackOrder = ({ o, onClose }: { o: SalesOrder; onClose: () => void }) => {
  const act = useAct();
  return (
    <ReasonModal
      title={`إرجاع الطلب ${o.id} للتعديل؟`}
      sub={o.status === 'ready' ? 'أرجع الكراتين إلى مواقعها، فهي تصير متاحة للبيع من جديد' : 'يتوقف التجهيز حتى يعدّله من سجّله'}
      reasons={['صنف ناقص على الرف', 'كراتين تالفة', 'العميل غيّر طلبه', 'التوصيل تأجّل']}
      yes="إرجاع للتعديل"
      onYes={note => void act('orderBack', { id: o.id, note })}
      onClose={onClose}
    />
  );
};
