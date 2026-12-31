import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CircleAlert } from 'lucide-react';
import { invoiceTotals } from '../../data/engine';
import type { Invoice } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Button, Field, Input, Modal, NumberInput, Segmented, Select, cn } from '../../components/ui';
import { ProductCell } from '../../components/common';
import { CardGaps } from '../../components/einvoice';
import { batchMap, customerMap, productMap, returnable } from '../../lib/selectors';
import { taxGaps } from '../../lib/einvoice/paper';
import { TODAY, fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';

export const RETURN_REASONS = [
  'كراتين متضررة أثناء النقل',
  'تاريخ قريب حسب سياسة العميل',
  'خطأ في الصنف أو الكمية',
  'استدعاء دفعة',
  'رفض العميل الاستلام',
];
/** An invoice that the authority refused and that cannot be corrected is taken back as a whole. */
const VOID = 'إلغاء فاتورة رفضتها زاتكا';
export function ReturnModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    pm = productMap(db),
    bm = batchMap(db),
    c = customerMap(db).get(invoice.customerId)!,
    left = returnable(db, invoice),
    all = () => Object.fromEntries(left),
    { status } = invoice.zatca,
    // The demo plays the authority and takes every return
    refused = !!db.zatca && status === 'rejected',
    waits = !!db.zatca && status === 'pending' && invoice.kind === 'standard',
    // Issued with the program that the company had before: the note has to name it as the customer knows it
    foreign = !!db.zatca && status === 'off',
    gaps = refused ? [] : taxGaps(db, c, invoice.kind);
  const [qty, setQty] = useState<Record<string, number | ''>>(() => (refused ? all() : {}));
  const [reason, setReason] = useState(refused ? VOID : RETURN_REASONS[0]);
  const [restock, setRestock] = useState<'yes' | 'no'>(refused ? 'yes' : 'no');
  const [of, setOf] = useState('');
  const sel = invoice.lines.map(l => ({ l, q: Number(qty[l.batchId] || 0), max: left.get(l.batchId)! }));
  const t = invoiceTotals(sel.map(x => ({ ...x.l, qty: x.q })));
  const bad = sel.some(x => x.q > x.max || x.q < 0);
  return (
    <Modal
      open
      onClose={onClose}
      width={640}
      title={
        <>
          مرتجع على <span className="num">{invoice.id}</span>
        </>
      }
      sub={
        <>
          <bdi>{c.name}</bdi> · {fmtDate(invoice.date)}
        </>
      }
      footer={
        <>
          <div className="me-auto text-sm">
            {refused ? 'قيمة الفاتورة الملغاة' : 'قيمة الإشعار الدائن'} <b className="tabular-nums">{money(t.total)}</b> ر.س
          </div>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!t.total || bad || waits || gaps.length > 0 || (foreign && !of.trim())}
            onClick={async () => {
              const r = await act('creditNote', {
                date: TODAY,
                invoiceId: invoice.id,
                lines: sel.filter(x => x.q > 0).map(x => ({ batchId: x.l.batchId, qty: x.q })),
                reason,
                restock: restock === 'yes',
                ...(foreign ? { of: of.trim() } : {}),
              });
              if (!r.ok) return;
              onClose();
              nav(`/sales/returns/${r.ref}`);
            }}
          >
            {refused ? 'إلغاء الفاتورة' : 'إصدار إشعار دائن'}
          </Button>
        </>
      }
    >
      {(waits || refused) && (
        <div
          role="alert"
          className={cn(
            'mb-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs leading-5',
            waits ? 'bg-warn-bg text-warn' : 'bg-info-bg text-info',
          )}
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          {waits
            ? 'الفاتورة بانتظار اعتماد زاتكا. سجّل المرتجع بعد اعتمادها.'
            : 'رفضت زاتكا هذه الفاتورة، فتُلغى بإرجاع كل كراتينها ولا يصل العميل إشعار دائن.'}
        </div>
      )}
      {!refused && <CardGaps c={c} on={invoice.kind} className="mb-3" />}
      <div className="space-y-2">
        {sel.map(({ l, max }) => (
          <div key={l.batchId} className="flex items-center gap-3 rounded-xl border border-line p-2.5">
            <div className="flex-1">
              <ProductCell
                p={pm.get(l.productId)!}
                sub={
                  <>
                    <span className="num">{bm.get(l.batchId)?.lot}</span> · تنتهي {fmtDate(bm.get(l.batchId)?.expiryDate)}
                  </>
                }
              />
            </div>
            <span className="text-xs text-ink-3">متاح للإرجاع {num(max)}</span>
            <NumberInput
              whole
              className="!w-24"
              value={qty[l.batchId] ?? ''}
              placeholder="0"
              onValue={v => setQty({ ...qty, [l.batchId]: v })}
              disabled={max <= 0 || refused}
            />
          </div>
        ))}
        {!refused && sel.length > 1 && [...left.values()].some(n => n > 0) && (
          <button className="text-xs font-medium text-plum-700 hover:underline" onClick={() => setQty(all())}>
            إرجاع كل الكراتين
          </button>
        )}
      </div>
      {bad && <div className="mt-2 text-xs text-bad">الكمية أكبر من المتاح للإرجاع</div>}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {foreign && (
          <Field
            className="sm:col-span-2"
            label="رقم الفاتورة الرسمية"
            hint="كما هو على الفاتورة التي عند العميل من برنامجكم السابق"
          >
            <Input dir="ltr" value={of} onChange={e => setOf(e.target.value)} />
          </Field>
        )}
        <Field label="السبب">
          <Select value={reason} onChange={e => setReason(e.target.value)}>
            {[...(refused ? [VOID] : []), ...RETURN_REASONS].map(r => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        <Field label="مصير البضاعة">
          <Segmented
            value={restock}
            onChange={setRestock}
            items={[
              { value: 'no', label: 'تالفة' },
              { value: 'yes', label: 'ترجع للمخزون' },
            ]}
          />
        </Field>
      </div>
    </Modal>
  );
}
