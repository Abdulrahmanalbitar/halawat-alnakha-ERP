import { useState } from 'react';
import type { Product, ProductIcon as Icon } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Badge, Button, Field, Input, Modal, NumberInput, Select } from '../../components/ui';
import { ProductIcon } from '../../components/brand';
import { roleOf, setsPrices } from '../../lib/access';
import { LOOKS, blankProduct, guessIcon, nextProductId } from '../../lib/products';
import { productCosts } from '../../lib/stock';
import { pct } from '../../lib/format';
import { normalizeDigits } from '../../lib/num';

type NumKey =
  'priceKey' | 'priceWholesale' | 'priceRetail' | 'minStock' | 'unitsPerCarton' | 'cartonKg' | 'shelfLifeMonths' | 'costUsd';

/** Adds a product or edits its card. A new one needs a code, a name and its prices; the rest can come later. */
export function ProductForm({
  product,
  onClose,
  onSaved,
}: {
  product?: Product;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const db = useDB(),
    act = useAct(),
    costly = useMay()('cost'),
    pricing = setsPrices(roleOf(db), !product);
  const [p, setP] = useState<Product>(() =>
      product ? { ...product } : { ...blankProduct(), id: nextProductId(db), supplierId: db.suppliers[0]?.id ?? '' },
    ),
    [cost, setCost] = useState<number | ''>((costly && product?.cost) || ''),
    [icon, setIcon] = useState(!!product);
  const known = product ? productCosts(db).get(product.id)! : 0,
    base = known && !product?.cost ? known : Number(cost),
    taken = !product && db.products.some(x => x.id === p.id.trim());
  const set = (x: Partial<Product>) => setP({ ...p, ...x }),
    look = (k: Icon) => ({ icon: k, color: LOOKS[k].color, color2: LOOKS[k].color2 }),
    text = (k: 'nameEn' | 'category' | 'brand' | 'pack' | 'storage' | 'sfdaReg' | 'halalCert') => ({
      value: p[k],
      onChange: (e: { target: { value: string } }) => set({ [k]: e.target.value }),
    }),
    code = (k: 'id' | 'barcode' | 'hsCode') => ({
      dir: 'ltr' as const,
      className: 'text-right',
      value: p[k],
      onChange: (e: { target: { value: string } }) => set({ [k]: normalizeDigits(e.target.value) }),
    }),
    number = (k: NumKey) => ({ value: p[k] || ('' as const), onValue: (v: number | '') => set({ [k]: v || 0 }) });
  const margin = (price: number) =>
    base && price ? <Badge tone={1 - base / price < 0.12 ? 'bad' : 'ok'}>{pct(1 - base / price)}</Badge> : undefined;
  const save = async () => {
    const x: Product = {
      ...p,
      id: p.id.trim(),
      name: p.name.trim(),
      priceKey: p.priceKey || p.priceWholesale,
      priceRetail: p.priceRetail || p.priceWholesale,
      cost: Number(cost) || undefined,
    };
    if ((await act('productSave', { product: x, isNew: !product })).ok) {
      onSaved?.(x.id);
      onClose();
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={680}
      title={product ? 'تعديل بطاقة الصنف' : 'صنف جديد'}
      sub={product ? `${product.name} · ${product.id}` : undefined}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={!p.id.trim() || taken || !p.name.trim() || !p.priceWholesale} onClick={save}>
            حفظ الصنف
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        <Field label="الكود" className="sm:col-span-2" error={taken ? 'هذا الكود مستخدم لصنف آخر' : undefined}>
          <Input disabled={!!product} {...code('id')} />
        </Field>
        <Field label="الفئة" className="sm:col-span-2">
          <Input list="cats" {...text('category')} />
          <datalist id="cats">
            {[...new Set(db.products.map(x => x.category))].map(c => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <div
          className="col-span-2 row-span-2 flex items-center justify-center rounded-xl max-sm:hidden"
          style={{ background: `linear-gradient(135deg, ${p.color}24, ${p.color2}3d)` }}
        >
          <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={72} />
        </div>
        <Field label="اسم الصنف" className="col-span-2 sm:col-span-4">
          <Input
            autoFocus={!product}
            value={p.name}
            onChange={e => set({ name: e.target.value, ...(icon ? {} : look(guessIcon(e.target.value, p.category))) })}
          />
        </Field>
        <Field label="العبوة" className="col-span-2 sm:col-span-4" hint="مثال: 12 علبة × 24 حبة">
          <Input {...text('pack')} />
        </Field>
        <Field label="الشكل" className="col-span-2">
          <Select
            value={p.icon}
            onChange={e => {
              setIcon(true);
              set(look(e.target.value as Icon));
            }}
          >
            {(Object.keys(LOOKS) as Icon[]).map(k => (
              <option key={k} value={k}>
                {LOOKS[k].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="حبات الكرتونة" className="sm:col-span-2">
          <NumberInput whole {...number('unitsPerCarton')} />
        </Field>
        <Field label="وزن الكرتونة (كغ)" className="sm:col-span-2">
          <NumberInput most={1e5} {...number('cartonKg')} />
        </Field>
        <Field label="مدة الصلاحية (أشهر)" className="col-span-2">
          <NumberInput whole most={600} {...number('shelfLifeMonths')} />
        </Field>
        {(costly || pricing) && (
          <div className="col-span-2 flex flex-wrap gap-3 rounded-xl bg-canvas p-3 sm:col-span-6">
            {costly && (
              <Field
                className="min-w-32 flex-1"
                label="تكلفة الكرتونة (ر.س)"
                hint={known && !product?.cost ? `متوسط المخزون ${known.toFixed(2)}` : 'واصلة للمستودع'}
              >
                <NumberInput value={cost} onValue={setCost} />
              </Field>
            )}
            {pricing &&
              (
                [
                  ['priceKey', 'سعر الهايبر والجملة'],
                  ['priceWholesale', 'سعر الجملة'],
                  ['priceRetail', 'سعر التجزئة'],
                ] as const
              ).map(([k, label]) => (
                <Field key={k} className="min-w-32 flex-1" label={label} hint={margin(p[k])}>
                  <NumberInput {...number(k)} />
                </Field>
              ))}
            {pricing && <div className="w-full text-2xs text-ink-3">الأسعار قبل الضريبة، وتُضاف 15% في الفاتورة</div>}
          </div>
        )}
        <Field label="المورد" className="col-span-2 sm:col-span-3">
          <Select value={p.supplierId} onChange={e => set({ supplierId: e.target.value })}>
            <option value="">غير محدد</option>
            {db.suppliers
              .filter(s => s.kind === 'goods')
              .map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="حد التنبيه (كرتونة)" className="sm:col-span-1">
          <NumberInput whole {...number('minStock')} />
        </Field>
        <Field label="الباركود" className="sm:col-span-2">
          <Input inputMode="numeric" {...code('barcode')} />
        </Field>
        <details className="col-span-2 rounded-xl border border-line px-3 py-2 sm:col-span-6">
          <summary className="cursor-pointer text-sm font-medium text-ink-2">بيانات الاستيراد والتسجيل</summary>
          <div className="mt-3 grid grid-cols-2 gap-3 pb-1 sm:grid-cols-4">
            <Field label="الاسم بالإنجليزي" className="col-span-2">
              <Input dir="ltr" {...text('nameEn')} />
            </Field>
            <Field label="العلامة التجارية">
              <Input {...text('brand')} />
            </Field>
            {costly && (
              <Field label="سعر المصنع (دولار)">
                <NumberInput {...number('costUsd')} />
              </Field>
            )}
            <Field label="تسجيل الغذاء والدواء">
              <Input dir="ltr" {...text('sfdaReg')} />
            </Field>
            <Field label="شهادة الحلال">
              <Input dir="ltr" {...text('halalCert')} />
            </Field>
            <Field label="البند الجمركي">
              <Input {...code('hsCode')} />
            </Field>
            <Field label="الرسم الجمركي %">
              <NumberInput value={Math.round(p.dutyRate * 1000) / 10} onValue={v => set({ dutyRate: Number(v || 0) / 100 })} />
            </Field>
            <Field label="التخزين" className="col-span-2 sm:col-span-4">
              <Input {...text('storage')} />
            </Field>
          </div>
        </details>
      </div>
    </Modal>
  );
}
