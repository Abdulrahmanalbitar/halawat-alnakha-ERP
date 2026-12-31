import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pencil, TriangleAlert, Truck } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Button, Field, Input, Modal } from '../../components/ui';
import { arCartons, arItems } from '../../lib/ar';
import { money, num } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { productMap } from '../../lib/selectors';
import { billForms, leftBehind, some, toDeparture, type BillForm } from '../../lib/shipForm';
import { rightNow } from '../../lib/dates';
import { paperInfo, truckOf, undated } from '../../lib/shipments';
import { When } from './When';

/** The truck leaves the factory: when, with which seal, and on which invoices. */
export function LeaveDialog({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    pm = productMap(db),
    planned = s.stages[0].planned;
  const [at, setAt] = useState(() => (planned < rightNow() ? planned : rightNow())),
    [seal, setSeal] = useState(s.seal ?? ''),
    [bills, setBills] = useState<BillForm[]>(() => billForms(db, s, at.slice(0, 10))),
    [keepRest, setKeepRest] = useState(true);
  const rest = leftBehind(db, s),
    unpriced = [...new Set(s.pallets.filter(p => p.priceUsd === undefined).map(p => p.productId))],
    papers = s.docs.filter(d => paperInfo(d.key)?.by === 'loading' && !['ok', 'na'].includes(d.status)),
    open = [
      papers.length > 0 &&
        `مستندات لم تكتمل: ${some(
          papers.map(d => d.label),
          4,
        )}`,
      undated(s) > 0 && `${arItems(undated(s))} بدون تاريخ صلاحية، ويُكتب عند الاستلام على الأكثر`,
      !truckOf(s).driver && 'اسم السائق غير مكتوب',
    ].filter(Boolean) as string[],
    set = (id: string, x: Partial<BillForm>) => setBills(bills.map(b => (b.supplierId === id ? { ...b, ...x } : b)));
  const save = async () => {
    const [date, time] = at.split('T');
    if ((await act('shipmentLeave', toDeparture(db, s, { date, time, seal, bills, keepRest: keepRest && rest.length > 0 }))).ok)
      onClose();
  };
  if (unpriced.length)
    return (
      <Modal
        open
        onClose={onClose}
        width={460}
        title="أكمل الأسعار أولاً"
        footer={
          <>
            <Button onClick={onClose}>لاحقاً</Button>
            <Button
              op="shipmentSave"
              variant="primary"
              icon={<Pencil className="h-4 w-4" />}
              onClick={() => nav(`/shipments/${s.id}/edit`)}
            >
              كتابة الأسعار
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-ink-2">
          عند الانطلاق تُسجَّل فاتورة المورد بقيمة البضاعة، ولا يزال {arItems(unpriced.length, 'of')} بدون سعر:{' '}
          <b>
            {some(
              unpriced.map(id => pm.get(id)!.name),
              4,
            )}
          </b>
          . اكتب سعر الكرتونة بالدولار، أو صفراً إذا كانت مجانية.
        </p>
      </Modal>
    );
  return (
    <Modal
      open
      onClose={onClose}
      width={620}
      title={`انطلاق الشحنة ${s.id}`}
      sub={`${s.stages[0].place}، ${arCartons(s.cartons)}`}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" icon={<Truck className="h-4 w-4" />} disabled={at > rightNow()} onClick={save}>
            انطلقت الشاحنة
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_1.2fr]">
        <When
          past
          label="يوم الانطلاق"
          value={at}
          onChange={v => {
            // A due date that nobody changed moves with the day the truck leaves
            const [was, now] = [at, v].map(x => new Map(billForms(db, s, x.slice(0, 10)).map(b => [b.supplierId, b.dueDate])));
            setAt(v);
            setBills(bills.map(b => (b.dueDate === was.get(b.supplierId) ? { ...b, dueDate: now.get(b.supplierId)! } : b)));
          }}
        />
        <Field label="رقم ختم الرصاص" className="max-sm:col-span-2" hint="المكتوب على باب المقطورة">
          <Input dir="ltr" className="text-right" value={seal} onChange={e => setSeal(e.target.value)} />
        </Field>
      </div>
      {bills.map(b => (
        <div key={b.supplierId} className="mt-4 rounded-xl border border-line p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-sm font-semibold">فاتورة {b.name}</div>
            <div className="text-sm tabular-nums">
              <b>{money(b.usd)}</b> دولار <span className="text-ink-3">= {money(b.sar)} ر.س</span>
            </div>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-3">
            <Field label="رقم الفاتورة التجارية" hint={b.ref.trim() ? undefined : `إذا لم يصلك بعد، يُسجَّل ${s.id} مكانه`}>
              <Input dir="ltr" className="text-right" value={b.ref} onChange={e => set(b.supplierId, { ref: e.target.value })} />
            </Field>
            <Field label="استحقاق الدفع" hint={b.terms || undefined}>
              <Input
                type="date"
                value={b.dueDate}
                onChange={e => e.target.value && set(b.supplierId, { dueDate: e.target.value })}
              />
            </Field>
          </div>
          {b.paidBefore > 0 && (
            <label className="mt-2.5 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-plum-800"
                checked={b.useAdvance}
                onChange={e => set(b.supplierId, { useAdvance: e.target.checked })}
              />
              <span>
                خصم الدفعة المقدمة <b className="tabular-nums">{money(b.paidBefore)}</b> ر.س من هذه الفاتورة
              </span>
            </label>
          )}
        </div>
      ))}
      {rest.length > 0 && (
        <div className="mt-4 rounded-xl border border-line p-3">
          <div className="text-sm font-semibold">بقي من أمر الشراء ولم يُحمَّل</div>
          <ul className="mt-1.5 space-y-0.5 text-xs text-ink-2">
            {rest.flatMap(x =>
              x.lines.map(l => (
                <li key={x.order.id + l.productId} className="flex justify-between gap-3">
                  <span className="truncate">
                    {pm.get(l.productId)?.name} <span className="num text-ink-4">{x.order.id}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">{arCartons(l.qty)}</span>
                </li>
              )),
            )}
          </ul>
          <label className="mt-2.5 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-plum-800"
              checked={keepRest}
              onChange={e => setKeepRest(e.target.checked)}
            />
            افتح أمر شراء جديداً بهذه الكمية ({num(sumBy(rest, x => sumBy(x.lines, l => l.qty)))} كرتونة)
          </label>
        </div>
      )}
      {open.length > 0 && (
        <ul className="mt-4 space-y-1.5 rounded-xl bg-warn-bg/70 p-3 text-xs leading-5">
          {open.map(x => (
            <li key={x} className="flex gap-2">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
              {x}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-2xs leading-5 text-ink-3">
        {bills.length
          ? 'تُسجَّل البضاعة في حساب «بضاعة بالطريق» والمبلغ على المورد، ولا تدخل المخزون إلا عند الاستلام. تقدر تتراجع عن الانطلاق إذا كان فيه خطأ.'
          : 'أسعار الحمولة صفر، فلا تُسجَّل فاتورة بضاعة على المورد.'}
      </p>
    </Modal>
  );
}
