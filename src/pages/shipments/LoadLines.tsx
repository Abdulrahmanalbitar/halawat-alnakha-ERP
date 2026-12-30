import { useState } from 'react';
import { CalendarClock, CopyPlus, Plus, Trash2 } from 'lucide-react';
import type { DB, Product } from '../../data/types';
import { useDB, useStore } from '../../data/store';
import { Badge, Button, Field, IconButton, Input, NumberInput, Select, cn } from '../../components/ui';
import { daysText } from '../../components/common';
import { blankLoad, expiryFrom, priceOf, type FormLine } from '../../lib/shipForm';
import { lifeLeft, palletsFor } from '../../lib/shipments';
import { productMap } from '../../lib/selectors';
import { TODAY, daysFromToday } from '../../lib/dates';
import { arItems } from '../../lib/ar';
import { money, num, pct } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { ProductForm } from '../inventory/ProductForm';

const whole = (v: number | '') => (v === '' ? '' : Math.max(0, Math.round(v)));

/** The goods on the truck, batch by batch, each with its expiry date. */
export function LoadLines({
  lines,
  onChange,
  supplierId,
  eta,
  rate,
}: {
  lines: FormLine[];
  onChange: (l: FormLine[]) => void;
  supplierId: string;
  eta: string;
  rate: number;
}) {
  const db = useDB(),
    [newProduct, setNewProduct] = useState<number | null>(null),
    [made, setMade] = useState(''),
    undated = lines.filter(l => l.productId && !l.expiryDate).length;
  const set = (key: number, x: Partial<FormLine>) => onChange(lines.map(l => (l.key === key ? { ...l, ...x } : l))),
    pick = (key: number, id: string, from: DB = db) => {
      const l = lines.find(x => x.key === key)!,
        p = productMap(from).get(id);
      set(key, {
        productId: id,
        priceUsd: l.priceUsd === '' && p ? priceOf(from, p) || '' : l.priceUsd,
        expiryDate: l.expiryDate || expiryFrom(p, l.productionDate),
      });
    },
    /** The same item from another batch, with its own expiry date. */
    split = (l: FormLine) => {
      const i = lines.indexOf(l);
      onChange([
        ...lines.slice(0, i + 1),
        blankLoad({ productId: l.productId, priceUsd: l.priceUsd, poId: l.poId }),
        ...lines.slice(i + 1),
      ]);
    };
  return (
    <div>
      {undated > 1 && (
        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl bg-gold-50 p-3">
          <CalendarClock className="mb-2 h-4 w-4 text-gold-600" />
          <Field label={`تاريخ إنتاج واحد لـ ${arItems(undated, 'of')} بدون تاريخ`} className="w-56">
            <Input type="date" max={eta} value={made} onChange={e => setMade(e.target.value)} />
          </Field>
          <Button
            disabled={!made}
            onClick={() =>
              onChange(
                lines.map(l =>
                  l.productId && !l.expiryDate
                    ? { ...l, productionDate: made, expiryDate: expiryFrom(productMap(db).get(l.productId), made) }
                    : l,
                ),
              )
            }
          >
            تعبئة وحساب الانتهاء
          </Button>
          <span className="mb-1.5 text-2xs text-ink-3">الانتهاء = الإنتاج + مدة صلاحية الصنف، وراجعه على الكرتونة</span>
        </div>
      )}
      <div className="space-y-2.5">
        {lines.map(l => (
          <Line
            key={l.key}
            l={l}
            p={productMap(db).get(l.productId)}
            supplierId={supplierId}
            eta={eta}
            rate={rate}
            set={x => set(l.key, x)}
            pick={id => pick(l.key, id)}
            onNew={() => setNewProduct(l.key)}
            onSplit={() => split(l)}
            onDrop={lines.length > 1 ? () => onChange(lines.filter(x => x !== l)) : undefined}
          />
        ))}
      </div>
      <Button className="mt-3" icon={<Plus className="h-4 w-4" />} onClick={() => onChange([...lines, blankLoad()])}>
        صنف آخر
      </Button>
      {newProduct !== null && (
        <ProductForm onClose={() => setNewProduct(null)} onSaved={id => pick(newProduct, id, useStore.getState().db)} />
      )}
    </div>
  );
}

function Line({
  l,
  p,
  supplierId,
  eta,
  rate,
  set,
  pick,
  onNew,
  onSplit,
  onDrop,
}: {
  l: FormLine;
  p?: Product;
  supplierId: string;
  eta: string;
  rate: number;
  set: (x: Partial<FormLine>) => void;
  pick: (id: string) => void;
  onNew: () => void;
  onSplit: () => void;
  onDrop?: () => void;
}) {
  const db = useDB(),
    items = db.products.filter(x => x.active || x.id === l.productId),
    [own, others] = [items.filter(x => x.supplierId === supplierId), items.filter(x => x.supplierId !== supplierId)],
    options = (list: Product[]) =>
      list.map(x => (
        <option key={x.id} value={x.id}>
          {x.name} · {x.id}
        </option>
      )),
    cartons = Number(l.cartons),
    order = db.pos.find(o => o.id === l.poId),
    ordered = sumBy(order?.lines.filter(x => x.productId === l.productId) ?? [], x => x.qty),
    life = p && l.expiryDate ? lifeLeft(p, l.expiryDate, l.productionDate || undefined, eta) : 0,
    left = l.expiryDate ? daysFromToday(l.expiryDate) : 0,
    dead = !!l.expiryDate && l.expiryDate <= eta,
    wrong = !!l.expiryDate && !!l.productionDate && l.expiryDate <= l.productionDate;
  return (
    <div className="rounded-xl bg-canvas p-3">
      <div className="grid grid-cols-6 gap-2 md:grid-cols-[minmax(0,1fr)_88px_88px_104px_auto] md:items-start">
        <Field
          label="الصنف"
          className="col-span-6 md:col-span-1"
          hint={
            order && ordered > 0
              ? `من الأمر ${order.id}، المطلوب ${num(ordered)}`
              : p && `${num(p.unitsPerCarton)} قطعة في الكرتونة${p.cartonKg ? `، ${p.cartonKg} كغ` : ''}`
          }
        >
          <div className="flex gap-1.5">
            <Select value={l.productId} onChange={e => pick(e.target.value)}>
              <option value="">اختر الصنف...</option>
              {own.length > 0 && others.length > 0 ? (
                <>
                  <optgroup label="أصناف هذا المورد">{options(own)}</optgroup>
                  <optgroup label="أصناف أخرى">{options(others)}</optgroup>
                </>
              ) : (
                options(items)
              )}
            </Select>
            <IconButton
              op="purchasing.create|sales.approve"
              type="button"
              label="صنف جديد"
              className="!h-9 !w-9 shrink-0 border border-line-2 bg-white"
              onClick={onNew}
            >
              <Plus className="h-4 w-4" />
            </IconButton>
          </div>
        </Field>
        <Field label="كراتين" className="col-span-2 md:col-span-1">
          <NumberInput
            className={cn(!cartons && !!l.productId && '!border-warn')}
            value={l.cartons}
            onValue={v => set({ cartons: whole(v) })}
          />
        </Field>
        <Field label="طبليات" className="col-span-2 md:col-span-1">
          <NumberInput
            placeholder={cartons ? String(palletsFor(p, cartons)) : 'تلقائي'}
            value={l.pallets}
            onValue={v => set({ pallets: whole(v) || '' })}
          />
        </Field>
        <Field
          label="سعر الكرتونة $"
          className="col-span-2 md:col-span-1"
          hint={l.priceUsd === '' ? (l.productId ? 'غير معروف بعد' : undefined) : `${money(Number(l.priceUsd) * rate)} ر.س`}
        >
          <NumberInput value={l.priceUsd} onValue={v => set({ priceUsd: v })} />
        </Field>
        <div className="col-span-6 flex justify-end md:col-span-1 md:mt-5">
          <IconButton type="button" label="دفعة أخرى من نفس الصنف" disabled={!l.productId} onClick={onSplit}>
            <CopyPlus className="h-4 w-4" />
          </IconButton>
          <IconButton
            type="button"
            label="حذف السطر"
            className="text-bad disabled:opacity-30"
            disabled={!onDrop}
            onClick={onDrop}
          >
            <Trash2 className="h-4 w-4" />
          </IconButton>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-[150px_150px_minmax(0,1fr)_minmax(0,1.2fr)] md:items-start">
        <Field label="تاريخ الإنتاج">
          <Input
            type="date"
            max={eta}
            value={l.productionDate}
            onChange={e => set({ productionDate: e.target.value, expiryDate: expiryFrom(p, e.target.value) || l.expiryDate })}
          />
        </Field>
        <Field label="تاريخ الانتهاء" error={wrong ? 'قبل تاريخ الإنتاج' : undefined}>
          <Input
            type="date"
            className={cn(!l.expiryDate && !!l.productId && '!border-warn')}
            value={l.expiryDate}
            onChange={e => set({ expiryDate: e.target.value })}
          />
        </Field>
        <Field label="رقم التشغيلة (الدفعة)" className="max-md:col-span-2">
          <Input
            dir="ltr"
            className="text-right"
            placeholder="كما هو على الكرتونة"
            value={l.lot}
            onChange={e => set({ lot: e.target.value })}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-1.5 text-2xs text-ink-3 max-md:col-span-2 md:mt-7">
          {!l.productId ? null : !l.expiryDate ? (
            <span className="text-warn">تاريخ الانتهاء يُكتب الآن أو قبل الاستلام</span>
          ) : dead ? (
            <Badge tone="bad">{l.expiryDate <= TODAY ? 'منتهية' : 'تنتهي قبل الوصول'}</Badge>
          ) : (
            <>
              <Badge tone={life >= 0.66 ? 'ok' : life >= 0.4 ? 'warn' : 'bad'}>عند الوصول {pct(life, 0)} من العمر</Badge>
              {daysText(left)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
