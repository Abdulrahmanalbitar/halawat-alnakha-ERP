import { useState } from 'react';
import type { Vehicle } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Button, Field, Input, Modal, NumberInput, Select } from '../../components/ui';
import { normalizeDigits } from '../../lib/num';
import { TODAY } from '../../lib/dates';

const TYPES = ['فان مبرّد', 'فان', 'دينا مبرّدة', 'دينا', 'رافعة شوكية', 'سيارة إدارية'];
const blank = (): Vehicle => ({
  id: '',
  plate: '',
  plateEn: '',
  type: TYPES[0],
  model: '',
  year: Number(TODAY.slice(0, 4)),
  istimaraExpiry: '',
  insuranceExpiry: '',
  inspectionExpiry: '',
  opCardExpiry: '',
  odometer: 0,
  nextServiceKm: 0,
  fuelPct: 1,
  reefer: true,
  status: 'active',
  maintenance: [],
  fuelLog: [],
});

export function VehicleForm({ vehicle, onClose }: { vehicle?: Vehicle; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [v, setV] = useState<Vehicle>(() => vehicle ?? blank());
  const set = (x: Partial<Vehicle>) => setV({ ...v, ...x }),
    date = (k: 'istimaraExpiry' | 'insuranceExpiry' | 'inspectionExpiry' | 'opCardExpiry') => ({
      type: 'date' as const,
      value: v[k],
      onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }),
    });
  return (
    <Modal
      open
      onClose={onClose}
      width={660}
      title={vehicle ? 'تعديل بيانات المركبة' : 'مركبة جديدة'}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!v.model.trim() || !v.plate.trim()}
            onClick={async () =>
              (
                await act('vehicleSave', {
                  vehicle: { ...v, model: v.model.trim(), plate: v.plate.trim(), assignedTo: v.assignedTo || undefined },
                })
              ).ok && onClose()
            }
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Field label="الموديل">
          <Input
            autoFocus={!vehicle}
            placeholder="مثال: تويوتا هايس 2024"
            value={v.model}
            onChange={e => set({ model: e.target.value })}
          />
        </Field>
        <Field label="النوع">
          <Select value={v.type} onChange={e => set({ type: e.target.value, reefer: e.target.value.includes('مبرّد') })}>
            {[...new Set([...TYPES, v.type])].map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="المندوب المسؤول عنها">
          <Select value={v.assignedTo ?? ''} onChange={e => set({ assignedTo: e.target.value })}>
            <option value="">غير مسندة</option>
            {db.reps.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="اللوحة بالعربي">
          <Input placeholder="أ ب ج 1234" value={v.plate} onChange={e => set({ plate: normalizeDigits(e.target.value) })} />
        </Field>
        <Field label="اللوحة بالإنجليزي">
          <Input
            dir="ltr"
            className="text-right"
            placeholder="ABJ 1234"
            value={v.plateEn}
            onChange={e => set({ plateEn: normalizeDigits(e.target.value).toUpperCase() })}
          />
        </Field>
        <Field label="الحالة">
          <Select value={v.status} onChange={e => set({ status: e.target.value as Vehicle['status'] })}>
            <option value="active">تعمل</option>
            <option value="maintenance">في الورشة</option>
            <option value="idle">متوقفة</option>
          </Select>
        </Field>
        <Field label="العداد (كم)">
          <NumberInput whole most={1e7} value={v.odometer || ''} onValue={n => set({ odometer: n || 0 })} />
        </Field>
        <Field label="الصيانة القادمة عند (كم)">
          <NumberInput whole most={1e7} value={v.nextServiceKm || ''} onValue={n => set({ nextServiceKm: n || 0 })} />
        </Field>
      </div>
      <div className="mb-2 mt-5 text-sm font-semibold">تنتهي في</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="الاستمارة">
          <Input {...date('istimaraExpiry')} />
        </Field>
        <Field label="التأمين">
          <Input {...date('insuranceExpiry')} />
        </Field>
        <Field label="الفحص الدوري">
          <Input {...date('inspectionExpiry')} />
        </Field>
        <Field label="كرت التشغيل">
          <Input {...date('opCardExpiry')} />
        </Field>
      </div>
    </Modal>
  );
}
