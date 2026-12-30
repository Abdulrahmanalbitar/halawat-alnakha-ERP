import { lazy, Suspense, useDeferredValue, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ClipboardList, PackageOpen, Route, Save, ShoppingCart, Truck as TruckIcon } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { useAct, useDB, useStore } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Empty,
  Field,
  Input,
  KV,
  NumberInput,
  PageHeader,
  Segmented,
  Textarea,
  cn,
  NotThere,
} from '../../components/ui';
import { LOADING_PLACES } from '../../data/geo/places';
import { arCartons, arDays, arItemsAlone } from '../../lib/ar';
import { addDays, diffDays, fmtDate } from '../../lib/dates';
import { money0 } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { productMap, supplierMap } from '../../lib/selectors';
import {
  formOf,
  freeOrders,
  loadChecks,
  newForm,
  palletsOf,
  problems,
  toDraft,
  tripDays,
  withOrders,
  type ShipForm,
} from '../../lib/shipForm';
import { TRUCK_CBM, TRUCK_KG, TRUCK_PALLETS, isLoading, loadOf } from '../../lib/shipments';
import { SupplierPick } from '../purchasing/SupplierPick';
import { LoadLines } from './LoadLines';
import { TruckFields } from './TruckFields';
import { Capacity, Checks, palletVis } from './shared';

const Truck3D = lazy(() => import('../../components/truck/Truck3D'));

/** Opens a shipment, or changes one that has not left the factory. */
export default function ShipmentEditor() {
  const db = useDB(),
    nav = useNavigate(),
    { id } = useParams(),
    s = db.shipments.find(x => x.id === id);
  if (id && !s)
    return <NotThere title="الشحنة غير موجودة" sub="قد تكون حُذفت قبل انطلاقها" list="كل الشحنات" to="/shipments/list" />;
  if (s && !isLoading(s))
    return (
      <Empty
        title="انطلقت الشاحنة"
        sub="تراجع عن الانطلاق من ملف الشحنة إذا كان في الحمولة أو أسعارها خطأ"
        action={<Button onClick={() => nav(`/shipments/${id}`)}>ملف الشحنة</Button>}
      />
    );
  return <Editor key={id} s={s} />;
}

function Editor({ s }: { s?: Shipment }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    [sp] = useSearchParams(),
    [f, setF] = useState<ShipForm>(() => {
      const free = freeOrders(db).map(o => o.id);
      return s
        ? formOf(s)
        : newForm(
            db,
            sp
              .get('po')
              ?.split(',')
              .filter(x => free.includes(x)) ?? [],
          );
    });
  const set = (x: Partial<ShipForm>) => setF({ ...f, ...x }),
    no = problems(f),
    city = db.company.city || db.warehouses[0].city,
    days = diffDays(f.eta, f.departDate);
  const supplier = (supplierId: string) => {
    const at = (x: string) => supplierMap(useStore.getState().db).get(x)?.city ?? '';
    set({ supplierId, origin: !f.origin || f.origin === at(f.supplierId) ? at(supplierId) || f.origin : f.origin });
  };
  const save = async () => {
    const r = await act('shipmentSave', { shipment: toDraft(db, f) });
    if (r.ok) nav(`/shipments/${r.ref}`, { replace: true });
  };
  return (
    <div>
      <PageHeader
        crumbs={['العمليات', 'الشحنات']}
        title={s ? `تعديل الشحنة ${s.id}` : 'شحنة جديدة'}
        sub="اكتب ما تعرفه الآن. اسم السائق وتواريخ الصلاحية والأسعار تُكمَّل في أي وقت قبل الانطلاق"
        actions={
          <>
            <Button onClick={() => nav(-1)}>إلغاء</Button>
            <Button variant="primary" icon={<Save className="h-4 w-4" />} disabled={no.length > 0} onClick={save}>
              حفظ الشحنة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_350px]">
        <div className="space-y-4">
          <Orders f={f} shipId={s?.id} onChange={ids => setF(withOrders(db, f, ids))} />
          <Card>
            <CardHeader
              icon={<Route className="h-4 w-4" />}
              title="الرحلة"
              sub={`من المصنع حتى المستودع${days > 0 ? `، ${arDays(days)}` : ''}`}
              actions={
                <Segmented
                  size="sm"
                  value={f.status}
                  onChange={status => set({ status })}
                  items={[
                    { value: 'planned', label: 'لم يبدأ التحميل' },
                    { value: 'loading', label: 'التحميل جارٍ' },
                  ]}
                />
              }
            />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="المورد" className="col-span-2">
                <SupplierPick value={f.supplierId} onChange={supplier} />
              </Field>
              <Field
                label="مكان التحميل"
                className="col-span-2"
                hint="المدينة أو المنطقة الصناعية، ومنها يُرسم الطريق على الخريطة"
              >
                <Input list="loading-places" value={f.origin} onChange={e => set({ origin: e.target.value })} />
                <datalist id="loading-places">
                  {LOADING_PLACES.map(x => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              </Field>
              <Field label="تاريخ الانطلاق">
                <Input
                  type="date"
                  value={f.departDate}
                  onChange={e =>
                    e.target.value &&
                    set({ departDate: e.target.value, eta: addDays(f.eta, diffDays(e.target.value, f.departDate)) })
                  }
                />
              </Field>
              <Field label="الساعة">
                <Input type="time" value={f.departTime} onChange={e => e.target.value && set({ departTime: e.target.value })} />
              </Field>
              <Field
                label={`الوصول إلى ${city}`}
                error={days < 0 ? 'قبل الانطلاق' : undefined}
                hint={
                  db.shipments.some(x => x.deliveredDate)
                    ? `رحلاتكم الأخيرة ${arDays(tripDays(db))} وسطياً`
                    : 'احسب انتظار المعابر، نصيب وحده قد يأخذ أياماً'
                }
              >
                <Input
                  type="date"
                  min={f.departDate}
                  value={f.eta}
                  onChange={e => e.target.value && set({ eta: e.target.value })}
                />
              </Field>
              <Field label="الساعة">
                <Input type="time" value={f.etaTime} onChange={e => e.target.value && set({ etaTime: e.target.value })} />
              </Field>
            </div>
          </Card>
          <Card>
            <CardHeader
              icon={<TruckIcon className="h-4 w-4" />}
              title="الشاحنة والسائق"
              sub="إذا كانت البضاعة ستنتقل إلى شاحنة ثانية في ساحة نصيب، فاختر شاحنتين"
            />
            <div className="mb-3 flex flex-wrap gap-x-6 gap-y-3">
              <Field label="المناقلة في نصيب">
                <Segmented
                  value={f.transship ? 'two' : 'one'}
                  onChange={v => set({ transship: v === 'two' })}
                  items={[
                    { value: 'two', label: 'شاحنتان' },
                    { value: 'one', label: 'شاحنة واحدة للطريق كله' },
                  ]}
                />
              </Field>
              <Field label="المقطورة">
                <div className="flex items-center gap-2">
                  <Segmented
                    value={f.cooled ? 'cool' : 'dry'}
                    onChange={v => set({ cooled: v === 'cool' })}
                    items={[
                      { value: 'cool', label: 'مبرّدة' },
                      { value: 'dry', label: 'عادية' },
                    ]}
                  />
                  {f.cooled && (
                    <span className="flex items-center gap-1.5 text-sm text-ink-3">
                      على
                      <NumberInput
                        signed
                        aria-label="درجة التبريد"
                        className="!h-8 !w-14 !px-2"
                        value={f.reeferSet}
                        onValue={reeferSet => set({ reeferSet })}
                      />
                      درجة
                    </span>
                  )}
                </div>
              </Field>
            </div>
            <div className={cn('grid gap-3', f.transship && 'lg:grid-cols-2')}>
              {f.transship && (
                <TruckFields
                  title="من المصنع إلى نصيب"
                  sub="الشاحنة السورية"
                  truck={f.truckSy}
                  onChange={truckSy => set({ truckSy })}
                />
              )}
              <TruckFields
                title={f.transship ? `من نصيب إلى ${city}` : `من المصنع إلى ${city}`}
                sub={f.transship ? 'تُكتب بياناتها عند المناقلة إذا لم تُعرف بعد' : undefined}
                truck={f.truckSa}
                onChange={truckSa => set({ truckSa })}
              />
            </div>
          </Card>
          <Card>
            <CardHeader
              icon={<PackageOpen className="h-4 w-4" />}
              title="الحمولة وتواريخ الصلاحية"
              sub="سطر لكل صنف. إذا كان للصنف تاريخا انتهاء، اضغط زر النسخ وقسّم الكمية على سطرين"
              actions={
                <Field label="سعر الدولار" className="!flex-row !items-center !gap-2">
                  <NumberInput className="!h-8 !w-20" value={f.rate} onValue={rate => set({ rate })} />
                </Field>
              }
            />
            <LoadLines
              lines={f.lines}
              onChange={lines => setF(x => ({ ...x, lines }))}
              supplierId={f.supplierId}
              eta={f.eta}
              rate={Number(f.rate)}
            />
            <Field label="ملاحظة على الشحنة" className="mt-4">
              <Textarea
                rows={2}
                placeholder="مثل: رقم المستودع في نصيب، أو طلب خاص من المخلص"
                value={f.note}
                onChange={e => set({ note: e.target.value })}
              />
            </Field>
          </Card>
        </div>
        <Side f={f} no={no} onSave={save} onCool={() => set({ cooled: true })} />
      </div>
    </div>
  );
}

/** Purchase orders that go on this truck. */
function Orders({ f, shipId, onChange }: { f: ShipForm; shipId?: string; onChange: (ids: string[]) => void }) {
  const db = useDB(),
    nav = useNavigate(),
    free = freeOrders(db, shipId),
    waiting = db.pos.filter(o => o.status === 'pending' || o.status === 'draft').length;
  return (
    <Card>
      <CardHeader
        icon={<ClipboardList className="h-4 w-4" />}
        title="أوامر الشراء على هذه الشاحنة"
        sub={
          free.length
            ? 'اختر أمراً أو أكثر، فتنتقل أصنافه وكمياته وأسعاره إلى الحمولة'
            : waiting
              ? 'لا يوجد أمر معتمد. اعتمد الأمر أولاً، أو اكتب الحمولة مباشرة'
              : 'لا يوجد أمر معتمد. تقدر تكتب الحمولة مباشرة، أو تبدأ من أمر شراء'
        }
        actions={
          <Button
            op="purchasing.view"
            size="sm"
            icon={<ShoppingCart className="h-3.5 w-3.5" />}
            onClick={() => nav('/purchasing/orders')}
          >
            أوامر الشراء
          </Button>
        }
      />
      {free.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {free.map(o => {
            const on = f.poIds.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? f.poIds.filter(x => x !== o.id) : [...f.poIds, o.id])}
                className={cn(
                  'rounded-xl border p-3 text-right transition-colors',
                  on ? 'border-plum-400 bg-plum-50/60' : 'border-line hover:border-plum-200',
                )}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="num text-sm font-semibold">{o.id}</span>
                  <Badge tone={on ? 'plum' : 'neutral'}>{on ? 'على الشاحنة' : 'معتمد'}</Badge>
                </span>
                <span className="mt-1 block truncate text-xs">{supplierMap(db).get(o.supplierId)?.name}</span>
                <span className="mt-0.5 block text-2xs text-ink-3">
                  {arItemsAlone(o.lines.length)}، {arCartons(sumBy(o.lines, l => l.qty))}، {fmtDate(o.date)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/** The truck filling up while the lines are written, and what the assistant makes of the load. */
function Side({ f: now, no, onSave, onCool }: { f: ShipForm; no: string[]; onSave: () => void; onCool: () => void }) {
  const db = useDB(),
    f = useDeferredValue(now),
    pallets = useMemo(() => palletsOf(db, f), [db, f]),
    pm = productMap(db),
    load = loadOf(pallets, pm),
    cbm = sumBy(pallets, p => p.cartons * (pm.get(p.productId)?.cartonCbm ?? 0)),
    items = new Set(pallets.map(p => p.productId)).size,
    unpriced = new Set(pallets.filter(p => p.priceUsd === undefined).map(p => p.productId)).size,
    first = pallets
      .map(p => p.expiryDate)
      .filter(Boolean)
      .sort()[0],
    checks = useMemo(
      () =>
        loadChecks(db, {
          pallets,
          eta: f.eta,
          weightKg: loadOf(pallets, productMap(db)).weightKg,
          reeferSet: f.cooled ? Number(f.reeferSet) : undefined,
        }),
      [db, pallets, f.eta, f.cooled, f.reeferSet],
    );
  return (
    <div className="space-y-4 self-start xl:sticky xl:top-4">
      <Card className="overflow-hidden bg-gradient-to-b from-white to-canvas/70">
        <div className="-mx-4 -mt-2">
          <Suspense fallback={<div className="h-[210px]" />}>
            <Truck3D
              height={210}
              view="side"
              xray
              interactive
              moving={false}
              degrees={f.cooled ? Number(f.reeferSet) : undefined}
              pallets={palletVis(db, pallets)}
            />
          </Suspense>
        </div>
        <Capacity label="الوزن" value={load.weightKg} max={TRUCK_KG} unit="كغ" />
        <Capacity className="mt-3" label="الطبليات" value={pallets.length} max={TRUCK_PALLETS} unit="طبلية" />
        {cbm > 0 && <Capacity className="mt-3" label="الحجم" value={cbm} max={TRUCK_CBM} unit="م³" />}
        <div className="mt-3 border-t border-line pt-2">
          <KV k="الحمولة" v={items ? `${arItemsAlone(items)}، ${arCartons(load.cartons)}` : '—'} />
          <KV
            k="ثمن البضاعة"
            v={
              load.goodsUsd ? (
                <>
                  {money0(load.goodsUsd)} ${' '}
                  <span className="font-normal text-ink-3">({money0(load.goodsUsd * Number(f.rate))} ر.س)</span>
                </>
              ) : (
                '—'
              )
            }
          />
          {unpriced > 0 && <KV k="بدون سعر بعد" v={<span className="text-warn">{arItemsAlone(unpriced)}</span>} />}
          <KV k="أقرب انتهاء" v={first ? fmtDate(first) : '—'} />
        </div>
      </Card>
      {items > 0 && (
        <Checks
          list={checks}
          sub={checks.length ? 'قبل إقفال المقطورة' : undefined}
          fine="الحمولة سليمة: الوزن والمساحة وتواريخ الصلاحية"
          actions={{ heat: { label: 'اختيار مقطورة مبرّدة', run: onCool } }}
        />
      )}
      <Card>
        {no.length > 0 && (
          <ul className="mb-3 list-inside list-disc space-y-1 text-xs text-ink-2 marker:text-warn">
            {no.map(x => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        <Button
          variant="primary"
          size="lg"
          className="w-full"
          icon={<Save className="h-4 w-4" />}
          disabled={no.length > 0}
          onClick={onSave}
        >
          حفظ الشحنة
        </Button>
        <p className="mt-2 text-2xs leading-5 text-ink-3">
          الحفظ لا يسجّل شيئاً في الحسابات. فاتورة المورد تُسجَّل عند انطلاق الشاحنة، والبضاعة تدخل المستودع عند الاستلام.
        </p>
      </Card>
    </div>
  );
}
