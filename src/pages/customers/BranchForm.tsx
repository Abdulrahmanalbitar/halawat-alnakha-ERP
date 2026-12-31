import { useState } from 'react';
import type { Branch, ShelfState } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { CITIES } from '../../data/geo/cities';
import { Button, Field, Input, Modal, Select, Textarea } from '../../components/ui';
import { GRADE, SHELF } from '../../lib/plan';
import { realCustomers } from '../../lib/customers';
import { normalizeDigits } from '../../lib/num';

export const newBranch = (customerId = '', city = 'الرياض'): Branch => ({
  id: '',
  customerId,
  name: '',
  city,
  district: '',
  manager: '',
  phone: '',
  grade: 'B',
  shelf: 'setup',
});
export function BranchForm({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [b, setB] = useState<Branch>(branch);
  const set = (x: Partial<Branch>) => setB({ ...b, ...x });
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title={branch.id ? 'تعديل الفرع' : 'معرض أو فرع جديد'}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!b.customerId || !b.name.trim()}
            onClick={async () =>
              (await act('branchSave', { branch: { ...b, name: b.name.trim(), note: b.note?.trim() || undefined } })).ok &&
              onClose()
            }
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="العميل" className="col-span-2">
          <Select
            value={b.customerId}
            disabled={!!branch.id}
            onChange={e =>
              set({ customerId: e.target.value, city: db.customers.find(c => c.id === e.target.value)?.city ?? b.city })
            }
          >
            <option value="">اختر العميل...</option>
            {realCustomers(db).map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="اسم المعرض أو الفرع" className="col-span-2">
          <Input value={b.name} onChange={e => set({ name: e.target.value })} />
        </Field>
        <Field label="المدينة">
          <Select value={b.city} onChange={e => set({ city: e.target.value })}>
            {[...new Set([...Object.keys(CITIES), b.city])].map(c => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="الحي أو العنوان">
          <Input value={b.district} onChange={e => set({ district: e.target.value })} />
        </Field>
        <Field label="مدير المعرض">
          <Input value={b.manager} onChange={e => set({ manager: e.target.value })} />
        </Field>
        <Field label="الجوال">
          <Input
            dir="ltr"
            className="text-right"
            value={b.phone}
            onChange={e => set({ phone: normalizeDigits(e.target.value) })}
          />
        </Field>
        <Field label="التصنيف">
          <Select value={b.grade} onChange={e => set({ grade: e.target.value as Branch['grade'] })}>
            {(['A', 'B', 'C'] as const).map(k => (
              <option key={k} value={k}>
                {k} - {GRADE[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="حالة العرض">
          <Select value={b.shelf} onChange={e => set({ shelf: e.target.value as ShelfState })}>
            {(Object.keys(SHELF) as ShelfState[]).map(k => (
              <option key={k} value={k}>
                {SHELF[k].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="ملاحظات" className="col-span-2">
          <Textarea rows={2} value={b.note ?? ''} onChange={e => set({ note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
