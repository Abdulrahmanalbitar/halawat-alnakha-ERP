import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarClock, PackagePlus, Plus, Trash2 } from 'lucide-react';
import type { DB } from '../../data/types';
import { VAT } from '../../data/engine';
import { useAct, useDB, useStore } from '../../data/store';
import {
  Button,
  Card,
  CardHeader,
  Field,
  IconButton,
  Input,
  NumberInput,
  PageHeader,
  Segmented,
  Select,
  cn,
} from '../../components/ui';
import { ProductCell, daysText } from '../../components/common';
import { productMap } from '../../lib/selectors';
import { productCosts } from '../../lib/stock';
import { TODAY, addDays, daysFromToday } from '../../lib/dates';
import { arCartons, arItems } from '../../lib/ar';
import { money, num } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';
import { ProductForm } from './ProductForm';
import { SupplierForm } from '../purchasing/SupplierForm';

interface Line {
  key: number;
  productId: string;
  qty: number | '';
  unitCost: number | '';
  productionDate: string;
  expiryDate: string;
  lot: string;
}
let keys = 0;
const blankLine = (): Line => ({
  key: ++keys,
  productId: '',
  qty: '',
  unitCost: '',
  productionDate: '',
  expiryDate: '',
  lot: '',
});
/** Expiry worked out from the production date and the product's shelf life; the user can still change it. */
const expiryFrom = (db: DB, id: string, made: string) => {
  const p = productMap(db).get(id);
  return p && made ? addDays(made, Math.round(p.shelfLifeMonths * 30.4)) : '';
};

export default function Receive() {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    [sp] = useSearchParams(),
    po = db.pos.find(p => p.id === sp.get('po') && p.status !== 'received'),
    goods = db.suppliers.filter(s => s.kind === 'goods');
  const [sid, setSid] = useState(po?.supplierId ?? goods[0]?.id ?? ''),
    [ref, setRef] = useState(''),
    [date, setDate] = useState(TODAY),
    [due, setDue] = useState(addDays(TODAY, 30)),
    [tax, setTax] = useState<'none' | 'vat'>('none'),
    [lines, setLines] = useState<Line[]>(
      () =>
        po?.lines.map(l => ({
          ...blankLine(),
          productId: l.productId,
          qty: l.qty,
          unitCost: r2(l.priceUsd * po.rate) || '',
        })) ?? [blankLine()],
    ),
    [newProduct, setNewProduct] = useState<number | null>(null),
    [newSupplier, setNewSupplier] = useState(false);
  const set = (key: number, x: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...x } : l))),
    pick = (key: number, id: string, from = db) => {
      const l = lines.find(x => x.key === key)!,
        cost = r2(productCosts(from).get(id) ?? 0);
      set(key, {
        productId: id,
        unitCost: l.unitCost || cost || '',
        expiryDate: l.expiryDate || expiryFrom(from, id, l.productionDate),
      });
    };
  const used = lines.filter(l => l.productId || l.qty),
    ready = (l: Line) => l.productId && Number(l.qty) > 0 && Number(l.unitCost) > 0 && l.expiryDate > date,
    amount = r2(sumBy(used, l => Number(l.qty || 0) * Number(l.unitCost || 0))),
    vat = tax === 'vat' ? r2(amount * VAT) : 0,
    ok = !!sid && !!ref.trim() && used.length > 0 && used.every(ready);
  const save = () => {
    const r = act('stockIn', {
      supplierId: sid,
      ref: ref.trim(),
      date,
      dueDate: due,
      vat,
      poId: po?.id,
      lines: used.map(l => ({
        productId: l.productId,
        qty: Number(l.qty),
        unitCost: Number(l.unitCost),
        expiryDate: l.expiryDate,
        productionDate: l.productionDate || undefined,
        lot: l.lot.trim() || undefined,
      })),
    });
    if (r.ok) nav('/inventory/batches');
  };
  return (
    <div>
      <PageHeader
        crumbs={['المخزون']}
        title="استلام بضاعة"
        sub="تدخل كل كمية المستودع مع تاريخ صلاحيتها، وتُسجل فاتورة المورد في نفس الخطوة"
      />
      {!po && !!db.pendingStock?.length && <Pending db={db} />}
      <Card>
        <CardHeader
          title={po ? `استلام أمر الشراء ${po.id}` : 'بضاعة واردة من مورد'}
          sub={
            po
              ? `الأصناف والكميات من الأمر، والتكلفة سعره بالدولار × ${po.rate}. عدّل ما وصل فعلاً واكتب تواريخ الصلاحية.`
              : undefined
          }
          icon={<PackagePlus className="h-4 w-4" />}
        />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="المورد" className="col-span-2">
            <div className="flex gap-1.5">
              <Select value={sid} onChange={e => setSid(e.target.value)}>
                <option value="">اختر المورد...</option>
                {goods.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <IconButton
                type="button"
                label="مورد جديد"
                className="!h-9 !w-9 shrink-0 border border-line-2"
                onClick={() => setNewSupplier(true)}
              >
                <Plus className="h-4 w-4" />
              </IconButton>
            </div>
          </Field>
          <Field label="رقم فاتورته أو بيان الشحن">
            <Input dir="ltr" className="text-right" value={ref} onChange={e => setRef(e.target.value)} />
          </Field>
          <Field label="الضريبة" hint={tax === 'none' ? 'البضاعة المستوردة تُدفع ضريبتها في الجمرك' : `${money(vat)} ر.س`}>
            <Segmented
              value={tax}
              onChange={setTax}
              items={[
                { value: 'none', label: 'بدون' },
                { value: 'vat', label: '15%' },
              ]}
            />
          </Field>
          <Field label="تاريخ الاستلام">
            <Input type="date" max={TODAY} value={date} onChange={e => e.target.value && setDate(e.target.value)} />
          </Field>
          <Field label="استحقاق الدفع">
            <Input type="date" min={date} value={due} onChange={e => e.target.value && setDue(e.target.value)} />
          </Field>
        </div>
        <div className="mt-4 space-y-2">
          {lines.map(l => {
            const bad = !!l.expiryDate && l.expiryDate <= date,
              left = l.expiryDate ? daysFromToday(l.expiryDate) : 0;
            return (
              <div
                key={l.key}
                className="grid grid-cols-2 gap-2 rounded-xl bg-canvas p-3 md:grid-cols-[minmax(0,2.2fr)_90px_110px_150px_150px_110px_32px] md:items-start"
              >
                <Field label="الصنف" className="max-md:col-span-2">
                  <div className="flex gap-1.5">
                    <Select value={l.productId} onChange={e => pick(l.key, e.target.value)}>
                      <option value="">اختر الصنف...</option>
                      {db.products
                        .filter(p => p.active)
                        .map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.id}
                          </option>
                        ))}
                    </Select>
                    <IconButton
                      type="button"
                      label="صنف جديد"
                      className="!h-9 !w-9 shrink-0 border border-line-2 bg-white"
                      onClick={() => setNewProduct(l.key)}
                    >
                      <Plus className="h-4 w-4" />
                    </IconButton>
                  </div>
                </Field>
                <Field label="كراتين">
                  <NumberInput value={l.qty} onValue={v => set(l.key, { qty: v })} />
                </Field>
                <Field label="تكلفة الكرتونة">
                  <NumberInput value={l.unitCost} onValue={v => set(l.key, { unitCost: v })} />
                </Field>
                <Field label="تاريخ الإنتاج">
                  <Input
                    type="date"
                    max={date}
                    value={l.productionDate}
                    onChange={e =>
                      set(l.key, {
                        productionDate: e.target.value,
                        expiryDate: expiryFrom(db, l.productId, e.target.value) || l.expiryDate,
                      })
                    }
                  />
                </Field>
                <Field
                  label="تاريخ الانتهاء"
                  error={bad ? 'منتهية عند الاستلام' : undefined}
                  hint={l.expiryDate ? daysText(left) : 'مطلوب'}
                >
                  <Input
                    type="date"
                    className={cn(!l.expiryDate && !!l.productId && '!border-warn')}
                    value={l.expiryDate}
                    onChange={e => set(l.key, { expiryDate: e.target.value })}
                  />
                </Field>
                <Field label="رقم الدفعة">
                  <Input
                    dir="ltr"
                    className="text-right"
                    placeholder="تلقائي"
                    value={l.lot}
                    onChange={e => set(l.key, { lot: e.target.value })}
                  />
                </Field>
                <IconButton
                  type="button"
                  label="حذف السطر"
                  className="self-end text-bad disabled:opacity-30 md:mt-5 md:self-start"
                  disabled={lines.length === 1}
                  onClick={() => setLines(lines.filter(x => x.key !== l.key))}
                >
                  <Trash2 className="h-4 w-4" />
                </IconButton>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setLines([...lines, blankLine()])}>
            سطر
          </Button>
          <span className="ms-auto text-sm text-ink-3">
            {arItems(used.length)} · {arCartons(sumBy(used, l => Number(l.qty || 0)))} · الإجمالي{' '}
            <b className="text-base tabular-nums text-ink">{money(amount + vat)}</b> ر.س
          </span>
          <Button variant="primary" size="lg" disabled={!ok} onClick={save}>
            إدخال للمستودع وترحيل
          </Button>
        </div>
      </Card>
      {newProduct !== null && (
        <ProductForm onClose={() => setNewProduct(null)} onSaved={id => pick(newProduct, id, useStore.getState().db)} />
      )}
      {newSupplier && <SupplierForm onClose={() => setNewSupplier(false)} onSaved={setSid} />}
    </div>
  );
}

/** Opening quantities that came from the owner's file without an expiry date. They become stock as soon as the date is entered. */
function Pending({ db }: { db: DB }) {
  const act = useAct(),
    pm = productMap(db),
    list = db.pendingStock!,
    [dates, setDates] = useState<Record<string, string>>({}),
    [all, setAll] = useState('');
  const ready = list.filter(x => (dates[x.productId] ?? '') > TODAY);
  const save = () =>
    act('stockOpening', {
      lines: ready.map(x => ({ productId: x.productId, qty: x.qty, unitCost: x.unitCost, expiryDate: dates[x.productId] })),
    });
  return (
    <Card className="mb-4 !border-gold-400/50">
      <CardHeader
        icon={<CalendarClock className="h-4 w-4 text-gold-600" />}
        title="رصيد أول المدة ينتظر تاريخ الصلاحية"
        sub={`${arItems(list.length)}، ${arCartons(sumBy(list, x => x.qty))}. لا تظهر في المخزون المتاح حتى تُدخل تاريخ انتهائها`}
      />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="نفس التاريخ لكل الأصناف" className="w-48">
          <Input type="date" min={addDays(TODAY, 1)} value={all} onChange={e => setAll(e.target.value)} />
        </Field>
        <Button
          disabled={all <= TODAY}
          onClick={() => setDates(Object.fromEntries(list.map(x => [x.productId, dates[x.productId] || all])))}
        >
          تعبئة الفارغ
        </Button>
        <Button variant="primary" className="ms-auto" disabled={!ready.length} onClick={save}>
          إدخال {ready.length ? arItems(ready.length, 'of') : ''} للمخزون
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {list.map(x => {
          const p = pm.get(x.productId);
          return (
            p && (
              <div key={x.productId} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                <div className="min-w-0 flex-1">
                  <ProductCell p={p} sub={`${num(x.qty)} كرتونة × ${money(x.unitCost)} ر.س`} />
                </div>
                <Input
                  type="date"
                  aria-label={`تاريخ انتهاء ${p.name}`}
                  className="!h-8 !w-36 shrink-0"
                  min={addDays(TODAY, 1)}
                  value={dates[x.productId] ?? ''}
                  onChange={e => setDates({ ...dates, [x.productId]: e.target.value })}
                />
              </div>
            )
          );
        })}
      </div>
    </Card>
  );
}
