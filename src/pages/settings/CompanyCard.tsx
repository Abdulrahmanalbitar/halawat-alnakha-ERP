import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { SERVER } from '../../data/remote';
import { useAct, useDB, useMay } from '../../data/store';
import { CITIES } from '../../data/geo/cities';
import { Badge, Button, Card, Field, Input, KV, Modal, NumberInput, Select, Textarea } from '../../components/ui';
import { AddressFields } from '../../components/address';
import { Logo } from '../../components/brand';
import { companyGaps, companyPlace, oddAddress } from '../../lib/einvoice/paper';
import { MISTYPED, isValidVatNo, maybeMistyped } from '../../lib/zatca';
import { normalizeDigits } from '../../lib/num';

/** The details that appear on every invoice and voucher. The demo shows templates; the company fills in its own. */
export function CompanyCard() {
  const db = useDB(),
    c = db.company,
    own = db.mode === 'company',
    may = useMay(),
    [params, setParams] = useSearchParams(),
    setEdit = (on: boolean) => setParams({ tab: 'company', ...(on && { edit: '1' }) }, { replace: true });
  const show = (x: string) => (x ? <span className="num">{x}</span> : <span className="text-warn">غير مكتوب</span>);
  return (
    <Card className="max-w-2xl">
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-4">
        <Logo />
        {own ? (
          may('companySave') && (
            <Button size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(true)}>
              تعديل
            </Button>
          )
        ) : (
          <Badge tone="info">بيانات وهمية</Badge>
        )}
      </div>
      <div className="divide-y divide-line">
        <KV k="الاسم" v={c.name} />
        <KV k="الاسم بالإنجليزي" v={show(c.nameEn)} />
        <KV k="الرقم الضريبي" v={show(c.vatNo)} />
        <KV k="السجل التجاري" v={show(c.crNo)} />
        <KV k="العنوان" v={companyPlace(c)} />
        <KV k="الهاتف" v={show(c.phone)} />
        <KV k="البريد" v={show(c.email)} />
        <KV k="العملة الأساسية" v="ريال سعودي" />
        <KV k="سعر صرف الدولار" v={c.usdRate} />
        <KV k="السنة المالية" v="تبدأ 1 يناير" />
      </div>
      {own && may('companySave') && params.get('edit') && <CompanyForm onClose={() => setEdit(false)} />}
    </Card>
  );
}

export function CompanyForm({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [c, setC] = useState(db.company),
    [me, setMe] = useState({ name: db.me.name, title: db.me.title });
  const text = (k: 'name' | 'nameEn' | 'vatNo' | 'crNo' | 'district' | 'phone' | 'email', digits = false) => ({
      value: c[k] ?? '',
      onChange: (e: { target: { value: string } }) =>
        setC({ ...c, [k]: digits ? normalizeDigits(e.target.value) : e.target.value }),
    }),
    vatBad = !!c.vatNo && !isValidVatNo(c.vatNo),
    // Once the papers are tax invoices, each of them carries all of this
    gaps = db.zatca ? companyGaps(c) : [];
  return (
    <Modal
      open
      onClose={onClose}
      title="بيانات الشركة"
      sub="تظهر في الفواتير والسندات والتقارير"
      width={640}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!c.name.trim() || !me.name.trim() || vatBad || oddAddress(c) || gaps.length > 0}
            // On the company's server everyone has an account, and his name comes from there
            onClick={async () => (await act('companySave', SERVER ? { company: c } : { company: c, me })).ok && onClose()}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="اسم الشركة">
          <Input {...text('name')} />
        </Field>
        <Field label="الاسم بالإنجليزي">
          <Input dir="ltr" {...text('nameEn')} />
        </Field>
        <Field
          label="الرقم الضريبي"
          error={vatBad ? '15 رقماً، يبدأ بـ 3 وينتهي بـ 3' : undefined}
          hint={maybeMistyped(c.vatNo) ? MISTYPED : undefined}
        >
          <Input dir="ltr" inputMode="numeric" {...text('vatNo', true)} />
        </Field>
        <Field label="السجل التجاري">
          <Input dir="ltr" inputMode="numeric" {...text('crNo', true)} />
        </Field>
        <Field label="المدينة">
          <Select value={c.city} onChange={e => setC({ ...c, city: e.target.value })}>
            {[...new Set([...Object.keys(CITIES), c.city])].map(x => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="الحي">
          <Input {...text('district')} />
        </Field>
        <AddressFields value={c} onChange={x => setC({ ...c, ...x })} />
        <Field label="الهاتف">
          <Input dir="ltr" {...text('phone', true)} />
        </Field>
        <Field label="البريد">
          <Input dir="ltr" type="email" {...text('email')} />
        </Field>
        <Field label="سعر صرف الدولار">
          <NumberInput value={c.usdRate} onValue={v => setC({ ...c, usdRate: v || 3.75 })} />
        </Field>
        <Field label="ملاحظة أسفل الفاتورة" className="sm:col-span-2">
          <Textarea
            rows={2}
            value={c.invoiceNote ?? ''}
            placeholder="مثال: تُقبل المرتجعات خلال 7 أيام بحالتها الأصلية. رقم الآيبان للتحويل"
            onChange={e => setC({ ...c, invoiceNote: e.target.value })}
          />
        </Field>
        {gaps.length > 0 && (
          <div className="rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn sm:col-span-2">
            الفواتير الضريبية تحتاج: {gaps.join('، ')}
          </div>
        )}
        {!SERVER && (
          <>
            <Field label="اسمك" hint="يُكتب مع كل عملية تدخلها">
              <Input value={me.name} onChange={e => setMe({ ...me, name: e.target.value })} />
            </Field>
            <Field label="صفتك في الشركة">
              <Input value={me.title} onChange={e => setMe({ ...me, title: e.target.value })} />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
