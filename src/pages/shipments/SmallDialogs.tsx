import { useState } from 'react';
import type { ShipDoc, Shipment } from '../../data/types';
import { useAct } from '../../data/store';
import { Button, Field, Input, Modal, Segmented } from '../../components/ui';
import { TODAY } from '../../lib/dates';
import { truckMove } from '../../lib/shipMove';
import { PAPER_STATE, destination, paperInfo, rightNow } from '../../lib/shipments';
import { TruckFields } from './TruckFields';

/** One paper of the shipment: how far it is, its number and its date. Without a paper it adds one that is not on the list. */
export function PaperDialog({ s, doc, onClose }: { s: Shipment; doc?: ShipDoc; onClose: () => void }) {
  const act = useAct(),
    info = doc && paperInfo(doc.key),
    [d, setD] = useState<ShipDoc>(() => doc ?? { key: '', label: '', status: 'ok' });
  const set = (x: Partial<ShipDoc>) => setD({ ...d, ...x });
  const save = async () => {
    const label = d.label.trim(),
      r = await act('shipmentDoc', {
        id: s.id,
        doc: { ...d, key: d.key || `x-${label}`, label, ref: d.ref?.trim() || undefined, date: d.date || undefined },
      });
    if (r.ok) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={480}
      title={doc?.label ?? 'مستند آخر'}
      sub={info?.hint}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={!d.label.trim()} onClick={save}>
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {!doc && (
          <Field label="اسم المستند">
            <Input autoFocus placeholder="مثل: تفويض المخلص" value={d.label} onChange={e => set({ label: e.target.value })} />
          </Field>
        )}
        <Field label="الحالة">
          <Segmented
            value={d.status === 'missing' ? 'pending' : d.status}
            onChange={status => set({ status })}
            items={(['ok', 'review', 'pending', 'na'] as const).map(value => ({
              value,
              label: value === 'pending' ? 'لم يصل بعد' : PAPER_STATE[value].label,
            }))}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="رقمه">
            <Input
              dir="ltr"
              className="text-right"
              value={d.ref ?? ''}
              onChange={e => set({ ref: e.target.value, ...(d.status === 'pending' && e.target.value ? { status: 'ok' } : {}) })}
            />
          </Field>
          <Field label="تاريخه">
            <Input type="date" max={TODAY} value={d.date ?? ''} onChange={e => set({ date: e.target.value })} />
          </Field>
        </div>
        {d.key === 'customs' && (
          <p className="text-2xs leading-5 text-ink-3">
            رقم البيان يظهر بعدها في صفحة التخليص الجمركي. الرسوم والضريبة تُسجَّل من زر «إضافة مصروف».
          </p>
        )}
      </div>
    </Modal>
  );
}

/** The driver and the plate of each truck, which can change on the way. */
export function TruckDialog({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const act = useAct(),
    [sy, setSy] = useState(s.truckSy),
    [sa, setSa] = useState(s.truckSa);
  return (
    <Modal
      open
      onClose={onClose}
      width={sy ? 760 : 480}
      title="بيانات الشاحنة والسائق"
      sub={s.id}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            onClick={async () => (await act('shipmentMove', truckMove(s, sy, sa, rightNow()))).ok && onClose()}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className={sy ? 'grid gap-3 md:grid-cols-2' : ''}>
        {sy && <TruckFields title="من المصنع إلى نصيب" sub="الشاحنة السورية" truck={sy} onChange={setSy} />}
        <TruckFields
          title={`من ${sy ? 'نصيب' : 'المصنع'} إلى ${destination(s)}`}
          sub={sy ? 'الشاحنة الثانية' : undefined}
          truck={sa}
          onChange={setSa}
        />
      </div>
    </Modal>
  );
}
