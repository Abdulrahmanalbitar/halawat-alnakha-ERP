import { useState } from 'react';
import type { Supplier } from '../../data/types';
import { useAct } from '../../data/store';
import { Button, Field, Input, Modal, NumberInput, Select } from '../../components/ui';
import { blankSupplier } from '../../lib/products';
import { TODAY } from '../../lib/dates';
import { normalizeDigits } from '../../lib/num';
import { SUP_KIND } from './kinds';

export function SupplierForm({
  supplier,
  kind = 'goods',
  onClose,
  onSaved,
}: {
  supplier?: Supplier;
  /** What a new one starts as. */
  kind?: Supplier['kind'];
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const act = useAct(),
    [s, setS] = useState<Supplier>(() => supplier ?? { ...blankSupplier(kind), since: TODAY });
  const set = (x: Partial<Supplier>) => setS({ ...s, ...x }),
    text = (k: 'name' | 'city' | 'country' | 'contact' | 'paymentTerms') => ({
      value: s[k],
      onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }),
    });
  return (
    <Modal
      open
      onClose={onClose}
      width={560}
      title={supplier ? 'تعديل المورد' : 'مورد جديد'}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!s.name.trim()}
            onClick={async () => {
              const r = await act('supplierSave', { supplier: { ...s, name: s.name.trim() } });
              if (r.ok) {
                onSaved?.(r.ref!);
                onClose();
              }
            }}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="اسم المورد" className="col-span-2">
          <Input autoFocus={!supplier} {...text('name')} />
        </Field>
        <Field label="النوع">
          <Select value={s.kind} onChange={e => set({ kind: e.target.value as Supplier['kind'] })}>
            {(Object.keys(SUP_KIND) as Supplier['kind'][]).map(k => (
              <option key={k} value={k}>
                {SUP_KIND[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="العملة">
          <Select value={s.currency} onChange={e => set({ currency: e.target.value as Supplier['currency'] })}>
            <option value="USD">دولار أمريكي</option>
            <option value="SAR">ريال سعودي</option>
          </Select>
        </Field>
        <Field label="المدينة">
          <Input {...text('city')} />
        </Field>
        <Field label="البلد">
          <Input {...text('country')} />
        </Field>
        <Field label="جهة الاتصال">
          <Input {...text('contact')} />
        </Field>
        <Field label="الهاتف">
          <Input
            dir="ltr"
            className="text-right"
            value={s.phone}
            onChange={e => set({ phone: normalizeDigits(e.target.value) })}
          />
        </Field>
        <Field label="شروط الدفع">
          <Input placeholder="مثال: 30% مقدم والباقي عند الوصول" {...text('paymentTerms')} />
        </Field>
        <Field label="مدة التوريد (أيام)" hint="تدخل في حساب حد التنبيه المقترح">
          <NumberInput whole most={3650} value={s.leadDays || ''} onValue={v => set({ leadDays: v || 0 })} />
        </Field>
      </div>
    </Modal>
  );
}
