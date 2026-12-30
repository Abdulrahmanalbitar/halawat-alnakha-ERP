import { useState } from 'react';
import type { Employee } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Button, Field, Input, KV, Modal, NumberInput, Segmented, Select } from '../../components/ui';
import { DEPTS, blankEmployee, gross, isIban, payLine } from '../../lib/payroll';
import { TODAY, monthKey } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { normalizeDigits } from '../../lib/num';

export function EmployeeForm({ employee, onClose }: { employee?: Employee; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [e, setE] = useState<Employee>(() => employee ?? blankEmployee(TODAY));
  const set = (x: Partial<Employee>) => setE({ ...e, ...x }),
    text = (k: 'name' | 'title' | 'dept' | 'nationality') => ({
      value: e[k],
      onChange: (v: { target: { value: string } }) => set({ [k]: v.target.value }),
    }),
    digits = (k: 'idNo' | 'phone' | 'iban') => ({
      dir: 'ltr' as const,
      className: 'text-right',
      value: e[k],
      onChange: (v: { target: { value: string } }) => set({ [k]: normalizeDigits(v.target.value) }),
    }),
    date = (
      k: 'idExpiry' | 'passportExpiry' | 'hireDate' | 'endDate' | 'contractEnd' | 'healthCertExpiry' | 'licenseExpiry',
    ) => ({
      type: 'date' as const,
      value: e[k] ?? '',
      onChange: (v: { target: { value: string } }) => set({ [k]: v.target.value }),
    }),
    pay = (k: 'basic' | 'housing' | 'transport' | 'other') => ({
      value: e[k] || ('' as const),
      placeholder: '0',
      onValue: (v: number | '') => set({ [k]: v || 0 }),
    });
  // the pay of a whole month, whatever day the employee starts
  const line = payLine({ ...e, hireDate: '', endDate: undefined }, monthKey(TODAY)),
    gone = e.status === 'terminated',
    endBad = gone && (!e.endDate || e.endDate < e.hireDate),
    twin = db.employees.some(x => x.id !== e.id && x.name.trim() === e.name.trim() && e.name.trim());
  return (
    <Modal
      open
      onClose={onClose}
      width={760}
      title={employee ? 'تعديل بيانات الموظف' : 'موظف جديد'}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!e.name.trim() || !e.title.trim() || !e.hireDate || twin || endBad}
            onClick={async () =>
              (
                await act('employeeSave', {
                  employee: { ...e, name: e.name.trim(), title: e.title.trim(), endDate: gone ? e.endDate : undefined },
                })
              ).ok && onClose()
            }
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="الاسم" className="col-span-2" error={twin ? 'يوجد موظف بهذا الاسم' : undefined}>
          <Input autoFocus={!employee} {...text('name')} />
        </Field>
        <Field label="المسمى الوظيفي">
          <Input placeholder="مثال: مندوب مبيعات" {...text('title')} />
        </Field>
        <Field label="القسم">
          <Select {...text('dept')}>
            {[...new Set([...DEPTS, ...db.employees.map(x => x.dept), e.dept])].map(d => (
              <option key={d}>{d}</option>
            ))}
          </Select>
        </Field>
        <Field label="الجنسية">
          <Segmented
            value={e.saudi ? 'sa' : 'other'}
            onChange={v => set({ saudi: v === 'sa', nationality: v === 'sa' ? 'سعودي' : e.saudi ? '' : e.nationality })}
            items={[
              { value: 'sa', label: 'سعودي' },
              { value: 'other', label: 'غير سعودي' },
            ]}
          />
        </Field>
        {e.saudi ? (
          <Field label="التسجيل في التأمينات" hint="لمن سُجّل أول مرة بعد 3 يوليو 2024 نسبة أعلى">
            <Select value={e.gosiNew ? 'new' : 'old'} onChange={v => set({ gosiNew: v.target.value === 'new' || undefined })}>
              <option value="old">مشترك قديم</option>
              <option value="new">مشترك جديد</option>
            </Select>
          </Field>
        ) : (
          <Field label="اسم الجنسية">
            <Input placeholder="مثال: سوري" {...text('nationality')} />
          </Field>
        )}
        <Field label="رقم الهوية أو الإقامة">
          <Input inputMode="numeric" {...digits('idNo')} />
        </Field>
        <Field label="تنتهي الهوية في">
          <Input {...date('idExpiry')} />
        </Field>
        <Field label="الجوال">
          <Input inputMode="tel" {...digits('phone')} />
        </Field>
        <Field label="تاريخ المباشرة">
          <Input {...date('hireDate')} />
        </Field>
        <Field label="نهاية العقد">
          <Input {...date('contractEnd')} />
        </Field>
        <Field label="الحالة">
          <Select value={e.status} onChange={v => set({ status: v.target.value as Employee['status'] })}>
            <option value="active">يعمل</option>
            <option value="leave">في إجازة</option>
            {employee && <option value="terminated">انتهت خدمته</option>}
          </Select>
        </Field>
        {gone && (
          <Field label="آخر يوم عمل" error={endBad ? (e.endDate ? 'قبل تاريخ المباشرة' : 'مطلوب') : undefined}>
            <Input {...date('endDate')} />
          </Field>
        )}
        <Field label="الشهادة الصحية حتى">
          <Input {...date('healthCertExpiry')} />
        </Field>
        <Field label="رخصة القيادة حتى">
          <Input {...date('licenseExpiry')} />
        </Field>
        <Field label="جواز السفر حتى">
          <Input {...date('passportExpiry')} />
        </Field>
        <Field label="رصيد الإجازات (أيام)">
          <NumberInput signed most={1000} value={e.leaveBalance} onValue={v => set({ leaveBalance: v || 0 })} />
        </Field>
      </div>
      <div className="mb-2 mt-5 text-sm font-semibold">الراتب الشهري</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="الأساسي">
          <NumberInput {...pay('basic')} />
        </Field>
        <Field label="بدل السكن" hint={e.basic > 0 && !e.housing ? `المعتاد 25%: ${money0(e.basic * 0.25)}` : undefined}>
          <NumberInput {...pay('housing')} />
        </Field>
        <Field label="بدل النقل" hint={e.basic > 0 && !e.transport ? `المعتاد 10%: ${money0(e.basic * 0.1)}` : undefined}>
          <NumberInput {...pay('transport')} />
        </Field>
        <Field label="بدلات أخرى">
          <NumberInput {...pay('other')} />
        </Field>
        <Field label="الآيبان" className="col-span-2" error={e.iban && !isIban(e.iban) ? 'يبدأ بـ SA وبعده 22 رقماً' : undefined}>
          <Input {...digits('iban')} placeholder="SA" />
        </Field>
        <div className="col-span-2 rounded-xl bg-canvas px-3 py-1.5">
          <KV k="إجمالي الراتب" v={money(gross(e))} />
          {line.gosiEmp > 0 && <KV k="تأمينات تُخصم منه" v={money(line.gosiEmp)} />}
          <KV k="الصافي" v={<b>{money(line.net)} ر.س</b>} />
        </div>
      </div>
    </Modal>
  );
}
