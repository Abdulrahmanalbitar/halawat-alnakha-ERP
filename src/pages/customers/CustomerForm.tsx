import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CreditPaper, Customer, CustomerType, Lead } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { CITIES } from '../../data/geo/cities';
import { AddressFields } from '../../components/address';
import { Button, Field, Input, Modal, NumberInput, Segmented, Select, Textarea, cn } from '../../components/ui';
import {
  CUSTOMER_TYPES,
  PRICE_LIST,
  blankCustomer,
  defaultPriceList,
  missingPapers,
  nextCustomerId,
  placeOf,
  SHELF_RULES,
  shelfRule,
} from '../../lib/customers';
import { addressLine, buyerGaps, oddAddress } from '../../lib/einvoice/paper';
import { CREDIT_PAPERS } from '../../lib/plan';
import { MISTYPED, isValidVatNo, kindFor, maybeMistyped } from '../../lib/zatca';
import { normalizeDigits } from '../../lib/num';
import { phoneKey, plain } from '../../lib/words';

const DAYS = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'];
/** Saturday first; the data counts from Sunday = 0. */
const dayNo = (i: number) => (i + 6) % 7;
const NUMBERS = new Set(['phone', 'accountantPhone', 'crNo', 'vatNo']);

/** Adds a customer, edits one, or opens an account for a lead that is ready to buy. */
export function CustomerForm({
  customer,
  lead,
  onClose,
  onSaved,
}: {
  customer?: Customer;
  lead?: Lead;
  onClose: () => void;
  /** What follows a new account. Without it, its page opens. */
  onSaved?: (id: string) => void;
}) {
  const db = useDB(),
    act = useAct(),
    // How much a customer may owe, and since when, is for the people who approve accounts
    lends = useMay()('customers.approve'),
    nav = useNavigate();
  const [f, setF] = useState(() => ({
    ...blankCustomer(),
    repId: db.reps[0]?.id ?? '',
    ...(lead && {
      name: lead.name,
      type: lead.type,
      city: lead.city,
      district: lead.district,
      contact: lead.contact,
      phone: lead.phone,
      repId: lead.repId,
      priceList: defaultPriceList(lead.type),
      note: lead.note,
    }),
    ...customer,
  }));
  const [credit, setCredit] = useState(!!customer?.creditLimit);
  const set = (x: Partial<typeof f>) => setF({ ...f, ...x }),
    text = (k: 'name' | 'district' | 'contact' | 'phone' | 'owner' | 'accountant' | 'accountantPhone' | 'crNo' | 'vatNo') => ({
      value: f[k] ?? '',
      onChange: (e: { target: { value: string } }) =>
        set({ [k]: NUMBERS.has(k) ? normalizeDigits(e.target.value) : e.target.value }),
    });
  const districts = [...new Set(db.customers.filter(c => c.city === f.city).map(c => c.district))].filter(Boolean),
    vatBad = !!f.vatNo && !isValidVatNo(f.vatNo),
    // His tax invoice carries his address, piece by piece
    full = kindFor(f) === 'standard',
    gaps = buyerGaps(f),
    twin = db.customers.find(c => c.id !== customer?.id && plain(c.name) === plain(f.name)),
    sameNo = phoneKey(f.phone) && db.customers.find(c => c.id !== customer?.id && phoneKey(c.phone) === phoneKey(f.phone)),
    missing = missingPapers(f),
    limitMissing = credit && !f.creditLimit,
    hadCredit = !!customer?.creditLimit && customer.status === 'active';
  // credit opens once every paper is in; until then the account buys in cash
  const status: Customer['status'] = f.status === 'hold' ? 'hold' : credit && missing.length && !hadCredit ? 'review' : 'active';
  const save = async () => {
    const x = {
      ...f,
      name: f.name.trim(),
      vatNo: f.vatNo || undefined,
      crNo: f.crNo || undefined,
      ...{ street: f.street?.trim() || undefined, building: f.building || undefined },
      ...{ plot: f.plot || undefined, postal: f.postal || undefined },
      fullInvoice: (!f.vatNo && f.fullInvoice) || undefined,
      note: f.note?.trim() || undefined,
      ...(credit
        ? { termsDays: f.termsDays || 30 }
        : { creditLimit: 0, termsDays: 0, papers: f.papers?.length ? f.papers : undefined }),
      status,
    };
    if (customer) {
      const { creditLimit, termsDays, papers, status: state, ...rest } = x;
      const patch = lends ? { ...rest, creditLimit, termsDays, papers, status: state } : rest;
      if ((await act('customerSave', { id: customer.id, patch })).ok) onClose();
      return;
    }
    const c: Customer = { ...x, id: nextCustomerId(db), ...placeOf(db, f.city, f.district) };
    const r = await (lead ? act('leadConvert', { id: lead.id, customer: c }) : act('customerAdd', c));
    if (!r.ok) return;
    onClose();
    if (onSaved) onSaved(r.ref!);
    else nav(`/customers/${r.ref}`);
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={680}
      title={customer ? 'تعديل بيانات العميل' : lead ? 'فتح حساب' : 'عميل جديد'}
      sub={customer ? `${customer.name} · ${customer.id}` : lead ? 'بيانات الفرصة معبأة، أكمل الناقص منها' : undefined}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={!f.name.trim() || vatBad || oddAddress(f) || limitMissing} onClick={save}>
            {lead ? 'فتح الحساب' : 'حفظ العميل'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        <Field
          label="اسم المحل أو الشركة"
          className="col-span-2 sm:col-span-4"
          hint={twin && f.name.trim() ? `يوجد عميل بنفس الاسم: ${twin.id}` : undefined}
        >
          <Input autoFocus={!lead} {...text('name')} />
        </Field>
        <Field label="النوع" className="col-span-2">
          <Select
            value={f.type}
            onChange={e => {
              const type = e.target.value as CustomerType;
              const { priceList, minShelfPct } = blankCustomer(type);
              set({ type, ...(customer ? {} : { priceList, minShelfPct }) });
            }}
          >
            {CUSTOMER_TYPES.map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="المدينة" className="sm:col-span-2">
          <Select value={f.city} onChange={e => set({ city: e.target.value })}>
            {[...new Set([...Object.keys(CITIES), f.city])].map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="الحي أو العنوان" className="sm:col-span-2">
          <Input list="districts" {...text('district')} />
          <datalist id="districts">
            {districts.map(d => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </Field>
        <Field label="المندوب" className="col-span-2">
          <Select value={f.repId} onChange={e => set({ repId: e.target.value })}>
            <option value="">بدون مندوب</option>
            {db.reps.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.sector && ` - ${r.sector}`}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="المسؤول عن الطلب" className="sm:col-span-2">
          <Input {...text('contact')} />
        </Field>
        <Field label="جواله" className="sm:col-span-2" hint={sameNo ? `الرقم نفسه عند ${sameNo.name}` : undefined}>
          <Input dir="ltr" className="text-right" placeholder="05X XXX XXXX" {...text('phone')} />
        </Field>
        <Field label="المالك أو المدير العام" className="col-span-2">
          <Input {...text('owner')} />
        </Field>
        <Field label="المحاسب أو المشتريات" className="sm:col-span-2">
          <Input {...text('accountant')} />
        </Field>
        <Field label="جوال المحاسب" className="sm:col-span-2">
          <Input dir="ltr" className="text-right" placeholder="05X XXX XXXX" {...text('accountantPhone')} />
        </Field>
        <Field label="قائمة الأسعار" className="col-span-2">
          <Select value={f.priceList} onChange={e => set({ priceList: e.target.value as Customer['priceList'] })}>
            {(Object.keys(PRICE_LIST) as Customer['priceList'][]).map(k => (
              <option key={k} value={k}>
                {PRICE_LIST[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="السجل التجاري" className="sm:col-span-2">
          <Input dir="ltr" className="text-right" inputMode="numeric" {...text('crNo')} />
        </Field>
        <Field
          label="الرقم الضريبي"
          className="sm:col-span-2"
          error={vatBad ? '15 رقماً يبدأ وينتهي بـ 3' : undefined}
          hint={maybeMistyped(f.vatNo ?? '') ? MISTYPED : 'بدونه تصدر الفاتورة مبسطة'}
        >
          <Input dir="ltr" className="text-right" inputMode="numeric" {...text('vatNo')} />
        </Field>
        <Field label="الصلاحية الباقية التي يقبلها" className="col-span-2">
          <Select value={f.minShelfPct} onChange={e => set({ minShelfPct: Number(e.target.value) })}>
            {SHELF_RULES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
            {!SHELF_RULES.some(x => x[0] === f.minShelfPct) && <option value={f.minShelfPct}>{shelfRule(f.minShelfPct)}</option>}
          </Select>
        </Field>
        {(full || !!f.crNo) && (
          <div className="col-span-2 rounded-xl bg-canvas p-3 sm:col-span-6">
            <div className="text-sm font-medium">العنوان الوطني للفاتورة الضريبية</div>
            <div className="mt-0.5 text-2xs leading-5 text-ink-3">
              {!full ? 'محل غير مسجل في الضريبة تصدر له فاتورة مبسطة' : gaps.length ? `ناقص: ${gaps.join('، ')}` : addressLine(f)}
            </div>
            {!f.vatNo && (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-plum-800"
                  checked={!!f.fullInvoice}
                  onChange={() => set({ fullInvoice: !f.fullInvoice })}
                />
                شركة تطلب فاتورة ضريبية كاملة باسمها وسجلها التجاري
              </label>
            )}
            {full && (
              <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <AddressFields value={f} onChange={set} />
              </div>
            )}
          </div>
        )}
        <div className="col-span-2 sm:col-span-6">
          <div className="mb-1 text-xs font-medium text-ink-2">أيام الزيارة</div>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => {
              const n = dayNo(i),
                on = f.visitDays.includes(n);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ visitDays: on ? f.visitDays.filter(x => x !== n) : [...f.visitDays, n].sort() })}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs',
                    on ? 'border-plum-800 bg-plum-800 text-white' : 'border-line-2 bg-white text-ink-2 hover:bg-canvas',
                  )}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </div>
        <div className={cn('col-span-2 rounded-xl bg-canvas p-3 sm:col-span-6', !lends && 'hidden')}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-medium">نوع التعامل</div>
            <Segmented
              size="sm"
              value={credit ? 'credit' : 'cash'}
              onChange={v => setCredit(v === 'credit')}
              items={[
                { value: 'cash', label: 'نقدي' },
                { value: 'credit', label: 'آجل' },
              ]}
            />
          </div>
          {credit && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="الحد الائتماني (ر.س)" error={limitMissing ? 'حدد الحد الائتماني' : undefined}>
                <NumberInput value={f.creditLimit || ''} onValue={v => set({ creditLimit: v || 0 })} />
              </Field>
              <Field label="مدة السداد (أيام)">
                <NumberInput
                  whole
                  most={3650}
                  value={f.termsDays || ''}
                  placeholder="30"
                  onValue={v => set({ termsDays: v || 0 })}
                />
              </Field>
              <div className="col-span-2">
                <div className="mb-1.5 text-xs font-medium text-ink-2">أوراق الحساب الآجل</div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {(Object.keys(CREDIT_PAPERS) as CreditPaper[]).map(k => {
                    const on = !!f.papers?.includes(k);
                    return (
                      <label key={k} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-plum-800"
                          checked={on}
                          onChange={() => set({ papers: on ? f.papers!.filter(x => x !== k) : [...(f.papers ?? []), k] })}
                        />
                        {CREDIT_PAPERS[k]}
                      </label>
                    );
                  })}
                </div>
                {status === 'review' && (
                  <div className="mt-2 text-2xs text-warn">يبقى الحساب قيد المراجعة ويشتري نقداً حتى تكتمل الأوراق</div>
                )}
              </div>
            </div>
          )}
          {!credit && lead && (
            <div className="mt-2 text-2xs text-ink-3">الطلبيات الأولى نقدية، ويُفتح الآجل بعد استلام أوراق الحساب</div>
          )}
        </div>
        {!lends && (
          <div className="col-span-2 rounded-xl bg-canvas px-3 py-2.5 text-xs text-ink-2 sm:col-span-6">
            {customer?.creditLimit
              ? 'الحد الائتماني ومدة السداد يعدّلهما من لديه صلاحية اعتماد الحسابات.'
              : 'يشتري نقداً. الحساب الآجل يفتحه من لديه صلاحية اعتماد الحسابات.'}
          </div>
        )}
        <Field label="ملاحظات" className="col-span-2 sm:col-span-6">
          <Textarea rows={2} value={f.note ?? ''} onChange={e => set({ note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
