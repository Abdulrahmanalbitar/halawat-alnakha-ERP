import { useState } from 'react';
import { invoiceTotals } from '../../data/engine';
import type { Invoice } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Button, Field, Modal, NumberInput, Segmented, Select } from '../../components/ui';
import { ProductCell } from '../../components/common';
import { batchMap, customerMap, productMap } from '../../lib/selectors';
import { TODAY, fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';

export const RETURN_REASONS = [
  'كراتين متضررة أثناء النقل',
  'تاريخ قريب حسب سياسة العميل',
  'خطأ في الصنف أو الكمية',
  'استدعاء دفعة',
  'رفض العميل الاستلام',
];
export function ReturnModal({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    pm = productMap(db),
    bm = batchMap(db);
  const [qty, setQty] = useState<Record<string, number | ''>>({});
  const [reason, setReason] = useState(RETURN_REASONS[0]);
  const [restock, setRestock] = useState<'yes' | 'no'>('no');
  const already = (bid: string) =>
    db.creditNotes
      .filter(c => c.invoiceId === invoice.id)
      .flatMap(c => c.lines)
      .filter(l => l.batchId === bid)
      .reduce((s, l) => s + l.qty, 0);
  const sel = invoice.lines.map(l => ({ l, q: Number(qty[l.batchId] || 0), max: l.qty - already(l.batchId) }));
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
      sub={`${customerMap(db).get(invoice.customerId)?.name} · ${fmtDate(invoice.date)}`}
      footer={
        <>
          <div className="me-auto text-sm">
            قيمة الإشعار الدائن <b className="tabular-nums">{money(t.total)}</b> ر.س
          </div>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!t.total || bad}
            onClick={async () => {
              const r = await act('creditNote', {
                date: TODAY,
                invoiceId: invoice.id,
                lines: sel.filter(x => x.q > 0).map(x => ({ batchId: x.l.batchId, qty: x.q })),
                reason,
                restock: restock === 'yes',
              });
              if (r.ok) onClose();
            }}
          >
            إصدار إشعار دائن
          </Button>
        </>
      }
    >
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
              className="!w-24"
              value={qty[l.batchId] ?? ''}
              placeholder="0"
              onValue={v => setQty({ ...qty, [l.batchId]: v })}
              disabled={max <= 0}
            />
          </div>
        ))}
      </div>
      {bad && <div className="mt-2 text-xs text-bad">الكمية أكبر من المتاح للإرجاع</div>}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="السبب">
          <Select value={reason} onChange={e => setReason(e.target.value)}>
            {RETURN_REASONS.map(r => (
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
