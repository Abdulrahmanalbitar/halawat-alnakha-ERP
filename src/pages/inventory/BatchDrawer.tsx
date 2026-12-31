import { useState } from 'react';
import {
  BadgePercent,
  Trash2,
  PauseCircle,
  CheckCircle2,
  Factory,
  Truck,
  Warehouse as WhIcon,
  Users,
  Siren,
  Printer,
} from 'lucide-react';
import type { Batch } from '../../data/types';
import { freeOf } from '../../data/engine';
import { useAct, useDB, useMay } from '../../data/store';
import {
  Badge,
  Button,
  Drawer,
  Field,
  Input,
  KV,
  Modal,
  NumberInput,
  Progress,
  Section,
  Select,
  Tabs,
  PageLink,
} from '../../components/ui';
import { BATCH_STATUS, Barcode, daysText, ProductCell, QR } from '../../components/common';
import { Logo } from '../../components/brand';
import { BatchHolds } from '../../components/orders/History';
import { BUCKET_TONE, customerMap, expiryInfo, madeOn, productMap, velocity } from '../../lib/selectors';
import { TODAY, addDays, fmtDate, fmtHijri } from '../../lib/dates';
import { money, money0, num } from '../../lib/format';
import { arCartons, arCustomers, arDays, arInvoices, cartonWord } from '../../lib/ar';
import { batchOrigin, batchSupplier } from '../../lib/stock';
import { leftoverAtExpiry, paceKnown, whoReceived } from './shared';
import { printPage } from '../../lib/export';

export function PromoModal({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const db = useDB(),
    act = useAct();
  const p = productMap(db).get(batch.productId)!,
    e = expiryInfo(batch);
  const [disc, setDisc] = useState<number | ''>(e.days <= 30 ? 20 : e.days <= 60 ? 12 : 8);
  const [days, setDays] = useState<number | ''>(Math.max(3, Math.min(21, e.days - 5)));
  const [target, setTarget] = useState('البقالات والتموينات');
  const price = p.priceWholesale * (1 - Number(disc || 0) / 100),
    margin = price ? (price - batch.unitCost) / price : 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={`عرض تصريف: ${p.name}`}
      sub={`الدفعة ${batch.lot} · ${arCartons(batch.qty)} · ${daysText(e.days)}`}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!disc || !days}
            onClick={async () => {
              const r = await act('promoAdd', {
                id: `PR-${String(20 + db.promotions.length).padStart(3, '0')}`,
                name: `تصريف ${p.name} - ${batch.lot}`,
                productIds: [p.id],
                discPct: Number(disc),
                from: TODAY,
                to: addDays(TODAY, Number(days)),
                target,
                status: 'active',
                replies: [],
                reason: `قرب انتهاء الدفعة ${batch.lot}`,
              });
              if (r.ok) onClose();
            }}
          >
            تفعيل العرض
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="نسبة الخصم %">
          <NumberInput most={100} value={disc} onValue={setDisc} />
        </Field>
        <Field label="مدة العرض (أيام)">
          <NumberInput whole value={days} onValue={setDays} />
        </Field>
        <Field label="الفئة المستهدفة" className="col-span-2">
          <Select value={target} onChange={x => setTarget(x.target.value)}>
            {['البقالات والتموينات', 'السوبرماركت والهايبر', 'تجار الجملة', 'المقاصف المدرسية', 'كل العملاء'].map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="mt-4 rounded-xl bg-canvas px-3 py-1.5">
        <KV k="السعر بعد الخصم" v={`${money(price)} ر.س`} />
        <KV op="cost" k="التكلفة الواصلة للكرتونة" v={`${money(batch.unitCost)} ر.س`} />
        <KV
          op="cost"
          k="الهامش بعد الخصم"
          v={<span className={margin < 0 ? 'text-bad' : 'text-ok'}>{(margin * 100).toFixed(1)}%</span>}
        />
        <KV
          op="cost"
          k="الخسارة لو أُتلفت الدفعة"
          v={<span className="text-bad">{money0(batch.qty * batch.unitCost)} ر.س</span>}
        />
      </div>
    </Modal>
  );
}
export function DisposeModal({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const act = useAct(),
    may = useMay(),
    free = freeOf(batch);
  const [qty, setQty] = useState<number | ''>(free);
  const [reason, setReason] = useState('انتهاء الصلاحية - محضر إتلاف');
  const value = Number(qty || 0) * batch.unitCost;
  return (
    <Modal
      open
      onClose={onClose}
      title="محضر إتلاف بضاعة"
      sub={`الدفعة ${batch.lot} · الموقع ${batch.location}`}
      width={500}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="danger"
            icon={<Trash2 className="h-4 w-4" />}
            disabled={!qty || Number(qty) > free || Number(qty) <= 0}
            onClick={async () => {
              const r = await act('dispose', { batchId: batch.id, qty: Number(qty), reason });
              if (r.ok) onClose();
            }}
          >
            ترحيل الإتلاف
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="الكمية (كرتونة)" hint={`المتوفر ${num(free)}`} error={Number(qty) > free ? 'أكبر من المتوفر' : undefined}>
          <NumberInput whole value={qty} onValue={setQty} />
        </Field>
        <Field label="السبب">
          <Input value={reason} onChange={e => setReason(e.target.value)} />
        </Field>
      </div>
      {!!batch.held && (
        <div className="mt-3 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
          محجوز من الدفعة {arCartons(batch.held)} لطلب جاهز. إذا كانت ستُتلف أيضاً فأرجع الطلب للتعديل أولاً.
        </div>
      )}
      {may('cost') && (
        <>
          <div className="mt-4 text-2xs font-semibold text-ink-3">القيد الذي سيترحّل</div>
          <table className="mt-1 w-full text-sm">
            <tbody>
              <tr className="border-t border-line">
                <td className="py-1.5">
                  من حـ/ تالف وإتلاف بضاعة منتهية <span className="num text-2xs text-ink-4">5102</span>
                </td>
                <td className="text-left tabular-nums">{money(value)}</td>
              </tr>
              <tr className="border-t border-line">
                <td className="py-1.5 ps-5">
                  إلى حـ/ مخزون البضاعة <span className="num text-2xs text-ink-4">1301</span>
                </td>
                <td className="text-left tabular-nums">{money(value)}</td>
              </tr>
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}
/** Fixes a date that was typed wrong. The reason and the old date go to the activity log. */
function DatesModal({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const db = useDB(),
    act = useAct();
  const p = productMap(db).get(batch.productId)!,
    got = whoReceived(db, batch.id);
  const [made, setMade] = useState(batch.productionUnknown ? '' : batch.productionDate),
    [exp, setExp] = useState(batch.expiryDate),
    [reason, setReason] = useState('');
  const bad = !!made && !!exp && made >= exp,
    same = exp === batch.expiryDate && made === (batch.productionUnknown ? '' : batch.productionDate);
  return (
    <Modal
      open
      onClose={onClose}
      title="تصحيح تواريخ الدفعة"
      sub={`${p.name} · الدفعة ${batch.lot}`}
      width={480}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!exp || bad || same || !reason.trim() || made > TODAY}
            onClick={async () =>
              (await act('batchDates', { id: batch.id, expiryDate: exp, productionDate: made || undefined, reason })).ok &&
              onClose()
            }
          >
            حفظ التصحيح
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="تاريخ الإنتاج"
          hint={made ? undefined : 'اتركه فارغاً إذا لم يكن على الكرتونة'}
          error={bad ? 'يجب أن يسبق الانتهاء' : made > TODAY ? 'لم يأت بعد' : undefined}
        >
          <Input type="date" max={TODAY} value={made} onChange={e => setMade(e.target.value)} />
        </Field>
        <Field label="تاريخ الانتهاء" hint={exp && exp <= TODAY ? 'منتهية: لن تُباع' : undefined}>
          <Input type="date" value={exp} onChange={e => setExp(e.target.value)} />
        </Field>
        <Field label="سبب التصحيح" className="col-span-2">
          <Input
            value={reason}
            onChange={e => setReason(e.target.value)}
            placeholder="مثال: خطأ في الإدخال، التاريخ من الكرتونة"
          />
        </Field>
      </div>
      {got.length > 0 && (
        <div className="mt-3 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
          خرج من هذه الدفعة {arCartons(got.reduce((a, x) => a + x.qty, 0))} إلى {arCustomers(got.length, 'of')}. أبلغهم بالتاريخ
          الصحيح من صفحة التتبع.
        </div>
      )}
    </Modal>
  );
}
export function LabelModal({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const db = useDB(),
    p = productMap(db).get(batch.productId)!,
    from = batchSupplier(db, batch)?.country;
  return (
    <Modal
      open
      onClose={onClose}
      title="ملصق الكرتونة"
      sub="عربي وإنجليزي مع رمز يفتح تتبع الدفعة"
      width={460}
      footer={
        <>
          <Button onClick={onClose}>إغلاق</Button>
          <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
            طباعة
          </Button>
        </>
      }
    >
      <div className="print-sheet print-goods rounded-xl border-2 border-ink p-4 print:mx-auto print:w-[100mm]">
        <div className="flex items-start justify-between">
          <Logo />
          <QR text={`HN|${p.id}|${batch.lot}|${batch.expiryDate}`} size={76} />
        </div>
        <div className="mt-3 text-lg font-bold">{p.name}</div>
        <div className="text-xs text-ink-3" dir="ltr" style={{ textAlign: 'right' }}>
          {p.nameEn}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <span>
            رقم الدفعة: <b className="num">{batch.lot}</b>
          </span>
          <span>
            العبوة: <b>{p.pack}</b>
          </span>
          <span>الإنتاج: {batch.productionUnknown ? <b>غير مسجل</b> : <b className="num">{batch.productionDate}</b>}</span>
          <span className="text-sm font-bold">
            الانتهاء: <span className="num">{batch.expiryDate}</span>
          </span>
          <span className="col-span-2">{[from && `بلد المنشأ: ${from}`, `الحفظ: ${p.storage}`].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="mt-3 flex justify-center">
          <Barcode code={p.barcode || p.id} />
        </div>
      </div>
    </Modal>
  );
}

/** Full story of one batch: dates, stock, projected leftover, where it came from and who received it. */
export function BatchDrawer({
  batch,
  onClose,
  initialTab = 'info',
}: {
  batch: Batch;
  onClose: () => void;
  initialTab?: 'info' | 'trace';
}) {
  const db = useDB(),
    may = useMay(),
    act = useAct();
  const [tab, setTab] = useState<'info' | 'trace'>(initialTab);
  const [m, setM] = useState<'' | 'promo' | 'dispose' | 'label' | 'dates'>('');
  const p = productMap(db).get(batch.productId)!,
    e = expiryInfo(batch),
    st = BATCH_STATUS[batch.status];
  const ship = db.shipments.find(s => s.id === batch.shipmentId),
    origin = batchOrigin(batch.shipmentId),
    sup = batchSupplier(db, batch);
  const got = whoReceived(db, batch.id),
    left = leftoverAtExpiry(db).get(batch.id) ?? 0,
    v = velocity(db).get(p.id) ?? 0;
  const soldQty = got.reduce((a, x) => a + x.qty, 0);
  return (
    <Drawer
      open
      onClose={onClose}
      width={600}
      title={p.name}
      sub={
        <span>
          الدفعة <span className="num">{batch.lot}</span> · الموقع <span className="num">{batch.location}</span>
        </span>
      }
      footer={
        <>
          <Button size="sm" icon={<Printer className="h-3.5 w-3.5" />} onClick={() => setM('label')}>
            ملصق
          </Button>
          <div className="flex-1" />
          {batch.status === 'available' && batch.qty > 0 && (
            <Button
              op="batchStatus"
              size="sm"
              icon={<PauseCircle className="h-3.5 w-3.5" />}
              onClick={() => act('batchStatus', { id: batch.id, status: 'hold' })}
            >
              إيقاف البيع
            </Button>
          )}
          {(batch.status === 'hold' || batch.status === 'quarantine') && (
            <Button
              op="batchStatus"
              size="sm"
              variant="soft"
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={() => act('batchStatus', { id: batch.id, status: 'available' })}
            >
              فسح للبيع
            </Button>
          )}
          {batch.status !== 'recalled' && soldQty > 0 && (
            <Button
              op="batchStatus"
              size="sm"
              icon={<Siren className="h-3.5 w-3.5" />}
              onClick={() => {
                act('batchStatus', { id: batch.id, status: 'recalled' });
                setTab('trace');
              }}
            >
              استدعاء
            </Button>
          )}
          {batch.qty > 0 && (
            <Button
              op="dispose"
              size="sm"
              variant="danger"
              icon={<Trash2 className="h-3.5 w-3.5" />}
              onClick={() => setM('dispose')}
            >
              إتلاف
            </Button>
          )}
          {batch.status === 'available' && e.days > 0 && batch.qty > 0 && (
            <Button
              op="promoAdd"
              size="sm"
              variant="primary"
              icon={<BadgePercent className="h-3.5 w-3.5" />}
              onClick={() => setM('promo')}
            >
              عرض تصريف
            </Button>
          )}
        </>
      }
    >
      <div className="flex items-center justify-between">
        <ProductCell p={p} size={44} sub={p.pack} />
        <Badge tone={st.tone} dot>
          {st.label}
        </Badge>
      </div>
      <div
        className={`mt-4 rounded-2xl p-4 ${e.days <= 30 ? 'bg-bad-bg' : e.days <= 60 ? 'bg-warn-bg' : e.days <= 90 ? 'bg-gold-50' : 'bg-ok-bg'}`}
      >
        <div className="flex items-end justify-between">
          <div>
            <div className="text-2xs text-ink-2">تاريخ الانتهاء</div>
            <div className="mt-0.5 text-xl font-semibold">{fmtDate(batch.expiryDate)}</div>
            <div className="text-xs text-ink-3">{fmtHijri(batch.expiryDate)}</div>
          </div>
          <div className="text-left">
            <div className="text-3xl font-semibold tabular-nums">{Math.abs(e.days)}</div>
            <div className="text-xs">{e.days <= 0 ? 'يوماً منذ الانتهاء' : 'يوماً باقية'}</div>
          </div>
        </div>
        <Progress className="mt-3 !bg-white/70" value={e.consumed} tone={BUCKET_TONE[e.bucket] as 'bad'} height={8} />
        <div className="mt-1.5 flex justify-between text-2xs text-ink-3">
          <span>
            الإنتاج {madeOn(batch)}
            {may('batchDates') && (
              <>
                {' · '}
                <button
                  type="button"
                  className="font-medium underline underline-offset-2 hover:text-ink"
                  onClick={() => setM('dates')}
                >
                  تصحيح التواريخ
                </button>
              </>
            )}
          </span>
          <span>
            مضى {Math.round(e.consumed * 100)}% من {arDays(e.shelfDays)}
            {batch.productionUnknown ? ' (تقدير)' : ''}
          </span>
        </div>
      </div>
      <Tabs
        className="mt-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'info', label: 'المخزون والتوقع' },
          { value: 'trace', label: 'التتبع والاستدعاء', count: got.length },
        ]}
      />
      {tab === 'info' ? (
        <div className="mt-3">
          <div className={`grid gap-2 text-center ${may('cost') ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {[
              ['المتبقي', num(batch.qty), cartonWord(batch.qty)],
              ['المستلم', num(batch.qtyReceived), cartonWord(batch.qtyReceived)],
              ...(may('cost') ? [['القيمة', money0(batch.qty * batch.unitCost), 'ر.س']] : []),
            ].map(([a, b, c]) => (
              <div key={a} className="rounded-xl bg-canvas py-2.5">
                <div className="text-2xs text-ink-3">{a}</div>
                <div className="text-lg font-semibold tabular-nums">{b}</div>
                <div className="text-2xs text-ink-4">{c}</div>
              </div>
            ))}
          </div>
          {!!batch.held && (
            <div className="mt-3">
              <BatchHolds b={batch} />
            </div>
          )}
          <Section title="توقع التصريف">
            <div className="rounded-xl border border-line p-3 text-sm leading-6">
              {batch.qty === 0 ? (
                'لا يوجد رصيد من هذه الدفعة.'
              ) : e.days <= 0 ? (
                'الدفعة منتهية ولا يمكن بيعها. الخيار المتبقي هو الإتلاف بمحضر.'
              ) : !paceKnown(db) ? (
                'يبدأ التوقع بعد أسبوعين من المبيعات، عندما تُعرف سرعة بيع الصنف.'
              ) : left > 0 ? (
                <>
                  بمعدل البيع الحالي ({v.toFixed(1)} كرتونة يومياً) سيبقى <b className="text-bad">{arCartons(left)}</b> عند تاريخ
                  الانتهاء
                  {may('cost') && (
                    <>
                      {' '}
                      بقيمة <b>{money0(left * batch.unitCost)} ر.س</b>
                    </>
                  )}
                  . فعّل عرض تصريف أو حمّلها أولاً على سيارات المناديب.
                </>
              ) : (
                <>بمعدل البيع الحالي ({v.toFixed(1)} كرتونة يومياً) ستُباع الدفعة كاملة قبل تاريخ الانتهاء.</>
              )}
            </div>
          </Section>
          <Section title="التفاصيل">
            <div className="divide-y divide-line">
              <KV k="رقم الصنف" v={<span className="num">{p.id}</span>} />
              <KV k="تاريخ الاستلام" v={fmtDate(batch.receivedDate)} />
              <KV op="cost" k="التكلفة الواصلة للكرتونة" v={`${money(batch.unitCost)} ر.س`} />
              <KV k="سعر الجملة" v={`${money(p.priceWholesale)} ر.س`} />
              <KV k="ظروف التخزين" v={p.storage} />
              <KV k="تسجيل الغذاء والدواء" v={<span className="num">{p.sfdaReg || '—'}</span>} />
              <KV k="شهادة الحلال" v={<span className="num">{p.halalCert || '—'}</span>} />
            </div>
          </Section>
        </div>
      ) : (
        <div className="mt-4">
          <div className="relative space-y-4 ps-9 before:absolute before:inset-y-3 before:start-[13px] before:w-px before:bg-line-2">
            {[
              {
                i: <Factory className="h-3.5 w-3.5" />,
                t: sup?.name ?? 'المصنع غير محدد',
                s: [`الإنتاج: ${madeOn(batch)}`, sup && [sup.city, sup.country].filter(Boolean).join('، ')]
                  .filter(Boolean)
                  .join(' · '),
                go: '/purchasing/suppliers',
              },
              {
                i: <Truck className="h-3.5 w-3.5" />,
                t: ship ? `الشحنة ${origin.label}` : origin.label,
                s: ship ? `غادرت ${fmtDate(ship.departDate)} · بيان جمركي ${ship.declarationNo ?? '—'}` : '',
                go: origin.to,
              },
              {
                i: <WhIcon className="h-3.5 w-3.5" />,
                t: `المستودع الرئيسي، الموقع ${batch.location}`,
                s: `استلام ${fmtDate(batch.receivedDate)} · ${arCartons(batch.qtyReceived)}`,
                go: '/inventory/warehouse',
              },
            ].map(x => (
              <PageLink key={x.t} to={x.go} className="relative block w-full text-right" look="group">
                <span className="absolute -start-9 flex h-7 w-7 items-center justify-center rounded-full bg-plum-50 text-plum-800">
                  {x.i}
                </span>
                <div className="text-sm font-semibold group-hover:underline">{x.t}</div>
                <div className="text-xs text-ink-3">{x.s}</div>
              </PageLink>
            ))}
            <div className="relative">
              <span className="absolute -start-9 flex h-7 w-7 items-center justify-center rounded-full bg-plum-800 text-white">
                <Users className="h-3.5 w-3.5" />
              </span>
              <div className="text-sm font-semibold">
                {got.length ? `وصل منها ${arCartons(soldQty)} إلى ${arCustomers(got.length, 'of')}` : 'لم تصل لأي عميل بعد'}
              </div>
              {batch.status === 'recalled' && (
                <div className="mt-1 rounded-lg bg-bad-bg px-2 py-1.5 text-xs text-bad">
                  الدفعة مستدعاة. تواصل مع العملاء أدناه وأصدر إشعارات دائنة للمرتجع.
                </div>
              )}
            </div>
          </div>
          <div className="mt-3 max-h-80 divide-y divide-line overflow-auto rounded-xl border border-line px-3">
            {got.map(g => {
              const c = customerMap(db).get(g.customerId)!;
              return (
                <PageLink
                  key={g.customerId}
                  to={`/customers/${c.id}`}
                  className="flex w-full items-center justify-between py-2 text-right text-sm"
                  look="hover:bg-canvas/60"
                >
                  <span>
                    <span className="font-medium">{c.name}</span>
                    <span className="ms-2 text-2xs text-ink-3">
                      {c.district || c.city} · {arInvoices(g.invoices.length)} · آخرها {fmtDate(g.last)}
                    </span>
                  </span>
                  <b className="tabular-nums">{num(g.qty)}</b>
                </PageLink>
              );
            })}
            {!got.length && <div className="py-6 text-center text-xs text-ink-3">لم يُبع شيء من هذه الدفعة بعد</div>}
          </div>
        </div>
      )}
      {m === 'promo' && <PromoModal batch={batch} onClose={() => setM('')} />}
      {m === 'dispose' && <DisposeModal batch={batch} onClose={() => setM('')} />}
      {m === 'label' && <LabelModal batch={batch} onClose={() => setM('')} />}
      {m === 'dates' && <DatesModal batch={batch} onClose={() => setM('')} />}
    </Drawer>
  );
}
