import { useState } from 'react';
import type { ComplianceDoc } from '../data/types';
import { useAct, useDB } from '../data/store';
import { Button, Field, Input, Modal, Select } from '../components/ui';
import { DOC_KINDS } from '../lib/docs';
import { TODAY } from '../lib/dates';
import { normalizeDigits } from '../lib/num';

/** A paper of the company, the warehouse or a supplier. Papers of employees and vehicles come from their own cards. */
export function DocForm({ doc, onClose }: { doc?: ComplianceDoc; onClose: () => void }) {
  const db = useDB(),
    act = useAct();
  const [d, setD] = useState<ComplianceDoc>(
    () =>
      doc ?? {
        id: '',
        kind: DOC_KINDS[0],
        title: '',
        ref: '',
        entity: 'الشركة',
        issueDate: TODAY,
        expiryDate: '',
        owner: db.me.name,
        authority: '',
      },
  );
  const set = (x: Partial<ComplianceDoc>) => setD({ ...d, ...x }),
    wrong = !!d.expiryDate && d.expiryDate <= d.issueDate;
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title={doc ? 'تعديل الوثيقة' : 'وثيقة جديدة'}
      sub="يصلك تنبيه قبل انتهائها بـ 30 يوماً"
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!d.title.trim() || !d.expiryDate || wrong}
            onClick={async () => (await act('docSave', { doc: { ...d, title: d.title.trim() } })).ok && onClose()}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="اسم الوثيقة" className="col-span-2">
          <Input
            autoFocus={!doc}
            placeholder="مثال: ترخيص مستورد أغذية"
            value={d.title}
            onChange={e => set({ title: e.target.value })}
          />
        </Field>
        <Field label="النوع">
          <Select value={d.kind} onChange={e => set({ kind: e.target.value })}>
            {[...new Set([...DOC_KINDS, d.kind])].map(k => (
              <option key={k}>{k}</option>
            ))}
          </Select>
        </Field>
        <Field label="تخص">
          <Select value={d.entity} onChange={e => set({ entity: e.target.value })}>
            {['الشركة', ...db.warehouses.map(w => w.name)].map(x => (
              <option key={x}>{x}</option>
            ))}
            {db.suppliers.map(s => (
              <option key={s.id} value={s.id}>
                المورد {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="رقمها">
          <Input dir="ltr" className="text-right" value={d.ref} onChange={e => set({ ref: normalizeDigits(e.target.value) })} />
        </Field>
        <Field label="الجهة المصدرة">
          <Input placeholder="مثال: وزارة التجارة" value={d.authority} onChange={e => set({ authority: e.target.value })} />
        </Field>
        <Field label="تاريخ الإصدار">
          <Input type="date" value={d.issueDate} onChange={e => set({ issueDate: e.target.value })} />
        </Field>
        <Field label="تاريخ الانتهاء" error={wrong ? 'يجب أن يكون بعد تاريخ الإصدار' : undefined}>
          <Input type="date" value={d.expiryDate} onChange={e => set({ expiryDate: e.target.value })} />
        </Field>
        <Field label="المسؤول عن تجديدها" className="col-span-2">
          <Input value={d.owner} onChange={e => set({ owner: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
