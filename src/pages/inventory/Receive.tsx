import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarClock, CopyPlus, PackageCheck, PackagePlus, Plus, Trash2, Truck } from 'lucide-react';
import type { DB, PurchaseOrder, Shipment } from '../../data/types';
import { VAT } from '../../data/engine';
import { useAct, useDB, useMay, useStore } from '../../data/store';
import {
  Button,
  Card,
  CardHeader,
  Empty,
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
import { expiryFrom } from '../../lib/shipForm';
import { arrivesIn, isLoading, whereIs } from '../../lib/shipments';
import { productCosts } from '../../lib/stock';
import { TODAY, addDays, daysFromToday } from '../../lib/dates';
import { arCartons, arItems, arItemsAlone } from '../../lib/ar';
import { money, num } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';
import { ProductForm } from './ProductForm';
import { SupplierPick } from '../purchasing/SupplierPick';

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
/** Everything that is waiting to come onto the shelves: trucks on the road, the goods of the first day, and goods from a supplier. */
export default function Receive() {
  const db = useDB(),
    may = useMay(),
    [sp] = useSearchParams(),
    po = db.pos.find(p => p.id === sp.get('po') && p.status !== 'received'),
    trucks = po || !may('receiveShipment') ? [] : db.shipments.filter(s => s.status !== 'delivered' && !isLoading(s)),
    pending = !po && !!db.pendingStock?.length,
    bills = may('stockIn');
  return (
    <div>
      <PageHeader
        crumbs={['المخزون']}
        title="استلام بضاعة"
        sub={
          bills
            ? 'تدخل كل كمية المستودع مع تاريخ صلاحيتها، وتُسجل فاتورة المورد في نفس الخطوة'
            : 'كل كمية تدخل المستودع مع تاريخ صلاحيتها'
        }
      />
      {trucks.length > 0 && <Trucks list={trucks} />}
      {pending && <Pending db={db} />}
      {bills ? (
        <Goods po={po} first={sp.has('open')} />
      ) : (
        !trucks.length &&
        !pending && (
          <Card>
            <Empty title="لا توجد بضاعة تنتظر الاستلام" sub="تظهر الشاحنة هنا بعد خروجها من المصنع، فتعدّ كراتينها عند وصولها" />
          </Card>
        )
      )}
    </div>
  );
}

/** A truck is counted in from its own page, where what was loaded is already written down. */
function Trucks({ list }: { list: Shipment[] }) {
  const nav = useNavigate();
  return (
    <Card className="mb-4">
      <CardHeader
        icon={<Truck className="h-4 w-4" />}
        title="شاحنات في الطريق"
        sub="عند وصول الشاحنة عُدّ كراتينها من هنا، فتدخل المستودع بتواريخها"
      />
      <div className="divide-y divide-line">
        {[...list]
          .sort((a, b) => a.eta.localeCompare(b.eta))
          .map(s => (
            <div key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-52">
                <div className="num text-sm font-medium">{s.id}</div>
                <div className="text-2xs text-ink-3">
                  {arCartons(s.cartons)} · {whereIs(s)}، {arrivesIn(s)}
                </div>
              </div>
              <Button size="sm" icon={<PackageCheck className="h-4 w-4" />} onClick={() => nav(`/shipments/${s.id}/receive`)}>
                استلام في المستودع
              </Button>
            </div>
          ))}
      </div>
    </Card>
  );
}

/** Goods with the bill of the supplier who sent them, or the ones that were on the shelves on the first day. */
function Goods({ po, first }: { po?: PurchaseOrder; first: boolean }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    // Goods without a bill count as the owner's capital, so they are for a company of one's own and for whoever approves stock
    opens = !po && db.mode === 'company' && may(['stockOpening', 'inventory.approve']),
    [open, setOpen] = useState(first && opens);
  const [sid, setSid] = useState(() => po?.supplierId ?? db.suppliers.find(s => s.kind === 'goods')?.id ?? ''),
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
    [newProduct, setNewProduct] = useState<number | null>(null);
  const set = (key: number, x: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...x } : l))),
    pick = (key: number, id: string, from = db) => {
      const l = lines.find(x => x.key === key)!,
        cost = r2(productCosts(from).get(id) ?? 0);
      set(key, {
        productId: id,
        unitCost: l.unitCost || cost || '',
        expiryDate: l.expiryDate || expiryFrom(productMap(from).get(id), l.productionDate),
      });
    };
  const used = lines.filter(l => l.productId || l.qty),
    day = open ? TODAY : date,
    ready = (l: Line) => l.productId && Number(l.qty) > 0 && Number(l.unitCost) > 0 && l.expiryDate > day,
    amount = r2(sumBy(used, l => Number(l.qty || 0) * Number(l.unitCost || 0))),
    vat = tax === 'vat' && !open ? r2(amount * VAT) : 0,
    ok = (open || (!!sid && !!ref.trim())) && used.length > 0 && used.every(ready);
  const save = async () => {
    const list = used.map(l => ({
      productId: l.productId,
      qty: Number(l.qty),
      unitCost: Number(l.unitCost),
      expiryDate: l.expiryDate,
      productionDate: l.productionDate || undefined,
      lot: l.lot.trim() || undefined,
    }));
    const r = open
      ? await act('stockOpening', { lines: list })
      : await act('stockIn', {
          supplierId: sid,
          ref: ref.trim(),
          date,
          dueDate: due < date ? date : due,
          vat,
          poId: po?.id,
          lines: list,
        });
    if (r.ok) nav('/inventory/batches');
  };
  return (
    <>
      <Card>
        <CardHeader
          title={po ? `استلام أمر الشراء ${po.id}` : open ? 'بضاعة موجودة يوم بدء العمل' : 'بضاعة واردة من مورد'}
          sub={
            po
              ? `الأصناف والكميات من الأمر، والتكلفة سعره بالدولار × ${po.rate}. عدّل ما وصل فعلاً واكتب تواريخ الصلاحية.`
              : open
                ? 'ما في المستودع قبل النظام، بتكلفته وتاريخ صلاحيته. قيمته تُضاف إلى رأس المال، ولا فاتورة مورد له.'
                : undefined
          }
          icon={<PackagePlus className="h-4 w-4" />}
          actions={
            opens && (
              <Segmented
                value={open ? 'open' : 'bill'}
                onChange={v => setOpen(v === 'open')}
                items={[
                  { value: 'bill', label: 'من مورد' },
                  { value: 'open', label: 'رصيد أول المدة' },
                ]}
              />
            )
          }
        />
        {!open && (
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="المورد" className="col-span-2">
              <SupplierPick value={sid} onChange={setSid} />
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
        )}
        <div className="space-y-2">
          {lines.map(l => {
            const bad = !!l.expiryDate && l.expiryDate <= day,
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
                      op="purchasing.create|sales.approve"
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
                  <NumberInput whole value={l.qty} onValue={v => set(l.key, { qty: v })} />
                </Field>
                <Field label="تكلفة الكرتونة">
                  <NumberInput value={l.unitCost} onValue={v => set(l.key, { unitCost: v })} />
                </Field>
                <Field label="تاريخ الإنتاج">
                  <Input
                    type="date"
                    max={day}
                    value={l.productionDate}
                    onChange={e =>
                      set(l.key, {
                        productionDate: e.target.value,
                        expiryDate: expiryFrom(productMap(db).get(l.productId), e.target.value) || l.expiryDate,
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
            {arItemsAlone(used.length)} · {arCartons(sumBy(used, l => Number(l.qty || 0)))} · الإجمالي{' '}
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
    </>
  );
}

interface Shelf {
  qty: number | '';
  date: string;
}
/** Opening quantities that came from the owner's file without an expiry date. They become stock as soon as the date is entered. */
function Pending({ db }: { db: DB }) {
  const act = useAct(),
    may = useMay(),
    pm = productMap(db),
    list = db.pendingStock!,
    [shelves, setShelves] = useState<Record<string, Shelf[]>>({}),
    [all, setAll] = useState('');
  const of = (x: (typeof list)[number]): Shelf[] => shelves[x.productId] ?? [{ qty: x.qty, date: '' }],
    counted = (x: (typeof list)[number]) => sumBy(of(x), s => Number(s.qty || 0)),
    // More than the file says did not come from the owner, so it takes someone who approves stock
    over = (x: (typeof list)[number]) => counted(x) > x.qty && !may('inventory.approve'),
    set = (id: string, to: Shelf[]) => setShelves(s => ({ ...s, [id]: to })),
    ready = list.filter(x => !over(x) && of(x).every(s => Number(s.qty) > 0 && s.date > TODAY));
  const save = async () => {
    const r = await act('stockOpening', {
      lines: ready.flatMap(x =>
        of(x).map(s => ({ productId: x.productId, qty: Number(s.qty), unitCost: x.unitCost, expiryDate: s.date })),
      ),
    });
    if (r.ok) setShelves({});
  };
  return (
    <Card className="mb-4 !border-gold-400/50">
      <CardHeader
        icon={<CalendarClock className="h-4 w-4 text-gold-600" />}
        title="رصيد أول المدة ينتظر تاريخ الصلاحية"
        sub={`${arItemsAlone(list.length)}، ${arCartons(sumBy(list, x => x.qty))}. عُدّ الموجود واكتب التاريخ المطبوع على الكرتونة، فيدخل المخزون`}
      />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="نفس التاريخ لكل الأصناف" className="w-48">
          <Input type="date" min={addDays(TODAY, 1)} value={all} onChange={e => setAll(e.target.value)} />
        </Field>
        <Button
          disabled={all <= TODAY}
          onClick={() =>
            setShelves(Object.fromEntries(list.map(x => [x.productId, of(x).map(s => ({ ...s, date: s.date || all }))])))
          }
        >
          تعبئة الفارغ
        </Button>
        <Button variant="primary" className="ms-auto" disabled={!ready.length} onClick={save}>
          إدخال {ready.length ? arItems(ready.length, 'of') : ''} للمخزون
        </Button>
      </div>
      <div className="grid grid-cols-1 items-start gap-2 md:grid-cols-2 xl:grid-cols-3">
        {list.map(x => {
          const p = pm.get(x.productId),
            rows = of(x),
            n = counted(x);
          return (
            p && (
              <div key={x.productId} className="rounded-xl border border-line px-3 py-2.5">
                <ProductCell p={p} sub={`في الملف ${arCartons(x.qty)}${may('cost') ? ` × ${money(x.unitCost)} ر.س` : ''}`} />
                {rows.map((s, i) => {
                  const put = (y: Partial<Shelf>) =>
                    set(
                      x.productId,
                      rows.map((z, k) => (k === i ? { ...z, ...y } : z)),
                    );
                  return (
                    <div key={i} className="mt-2 flex items-center gap-1.5">
                      <NumberInput
                        whole
                        aria-label={`عدد كراتين ${p.name}`}
                        className="!h-9 !w-20 shrink-0"
                        value={s.qty}
                        onValue={qty => put({ qty })}
                      />
                      <Input
                        type="date"
                        aria-label={`تاريخ انتهاء ${p.name}`}
                        className="!h-9 min-w-0 flex-1"
                        min={addDays(TODAY, 1)}
                        value={s.date}
                        onChange={e => put({ date: e.target.value })}
                      />
                      {i ? (
                        <IconButton
                          type="button"
                          label="حذف السطر"
                          className="text-bad"
                          onClick={() =>
                            set(
                              x.productId,
                              rows.filter((_, k) => k !== i),
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </IconButton>
                      ) : (
                        <IconButton
                          type="button"
                          label="تاريخ انتهاء آخر لنفس الصنف"
                          onClick={() => set(x.productId, [...rows, { qty: Math.max(0, x.qty - n) || '', date: '' }])}
                        >
                          <CopyPlus className="h-4 w-4" />
                        </IconButton>
                      )}
                    </div>
                  );
                })}
                {n !== x.qty && (
                  <div className={cn('mt-1.5 text-2xs', over(x) ? 'text-bad' : 'text-warn')}>
                    {over(x)
                      ? `أكثر من الملف بـ ${num(n - x.qty)}. الزيادة يُدخلها من يعتمد المخزون`
                      : `كتبت ${num(n)}، والملف يقول ${num(x.qty)}. يُعتمد ما كتبته`}
                  </div>
                )}
              </div>
            )
          );
        })}
      </div>
    </Card>
  );
}
