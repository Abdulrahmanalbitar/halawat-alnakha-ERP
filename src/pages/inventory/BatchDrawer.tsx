import { arDays } from '../../lib/ar';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { useAct, useDB } from '../../data/store';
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
} from '../../components/ui';
import { BATCH_STATUS, Barcode, daysText, ProductCell, QR } from '../../components/common';
import { Logo } from '../../components/brand';
import { BUCKET_TONE, customerMap, expiryInfo, productMap, supplierMap, velocity } from '../../lib/selectors';
import { TODAY, addDays, fmtDate, fmtHijri } from '../../lib/dates';
import { money, money0, num } from '../../lib/format';
import { leftoverAtExpiry, whoReceived } from './shared';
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
      sub={`الدفعة ${batch.lot} · ${num(batch.qty)} كرتونة · ${daysText(e.days)}`}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!disc || !days}
            onClick={() => {
              const r = act('promoAdd', {
                id: `PR-${String(20 + db.promotions.length).padStart(3, '0')}`,
                name: `تصريف ${p.name} - ${batch.lot}`,
                productIds: [p.id],
                discPct: Number(disc),
                from: TODAY,
                to: addDays(TODAY, Number(days)),
                target,
                status: 'active',
                soldCartons: 0,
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
          <NumberInput value={disc} onValue={setDisc} />
        </Field>
        <Field label="مدة العرض (أيام)">
          <NumberInput value={days} onValue={setDays} />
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
        <KV k="التكلفة الواصلة للكرتونة" v={`${money(batch.unitCost)} ر.س`} />
        <KV k="الهامش بعد الخصم" v={<span className={margin < 0 ? 'text-bad' : 'text-ok'}>{(margin * 100).toFixed(1)}%</span>} />
        <KV k="الخسارة لو أُتلفت الدفعة" v={<span className="text-bad">{money0(batch.qty * batch.unitCost)} ر.س</span>} />
      </div>
    </Modal>
  );
}
export function DisposeModal({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const act = useAct();
  const [qty, setQty] = useState<number | ''>(batch.qty);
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
            disabled={!qty || Number(qty) > batch.qty || Number(qty) <= 0}
            onClick={() => {
              const r = act('dispose', { batchId: batch.id, qty: Number(qty), reason });
              if (r.ok) onClose();
            }}
          >
            ترحيل الإتلاف
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field
          label="الكمية (كرتونة)"
          hint={`المتوفر ${num(batch.qty)}`}
          error={Number(qty) > batch.qty ? 'أكبر من المتوفر' : undefined}
        >
          <NumberInput value={qty} onValue={setQty} />
        </Field>
        <Field label="السبب">
          <Input value={reason} onChange={e => setReason(e.target.value)} />
        </Field>
      </div>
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
    </Modal>
  );
}
export function LabelModal({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const p = productMap(useDB()).get(batch.productId)!;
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
      <div className="print-sheet rounded-xl border-2 border-ink p-4 print:mx-auto print:w-[100mm]">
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
          <span>
            الإنتاج: <b className="num">{batch.productionDate}</b>
          </span>
          <span className="text-sm font-bold">
            الانتهاء: <span className="num">{batch.expiryDate}</span>
          </span>
          <span className="col-span-2">بلد المنشأ: الجمهورية العربية السورية · الحفظ: {p.storage}</span>
        </div>
        <div className="mt-3 flex justify-center">
          <Barcode code={p.barcode} />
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
    act = useAct(),
    nav = useNavigate();
  const [tab, setTab] = useState<'info' | 'trace'>(initialTab);
  const [m, setM] = useState<'' | 'promo' | 'dispose' | 'label'>('');
  const p = productMap(db).get(batch.productId)!,
    e = expiryInfo(batch),
    st = BATCH_STATUS[batch.status];
  const ship = db.shipments.find(s => s.id === batch.shipmentId),
    sup = supplierMap(db).get(p.supplierId);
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
              size="sm"
              icon={<PauseCircle className="h-3.5 w-3.5" />}
              onClick={() => act('batchStatus', { id: batch.id, status: 'hold' })}
            >
              إيقاف البيع
            </Button>
          )}
          {(batch.status === 'hold' || batch.status === 'quarantine') && (
            <Button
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
            <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setM('dispose')}>
              إتلاف
            </Button>
          )}
          {batch.status === 'available' && e.days > 0 && batch.qty > 0 && (
            <Button size="sm" variant="primary" icon={<BadgePercent className="h-3.5 w-3.5" />} onClick={() => setM('promo')}>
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
          <span>الإنتاج {fmtDate(batch.productionDate)}</span>
          <span>
            مضى {Math.round(e.consumed * 100)}% من {arDays(e.shelfDays)}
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
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['المتبقي', num(batch.qty), 'كرتونة'],
              ['المستلم', num(batch.qtyReceived), 'كرتونة'],
              ['القيمة', money0(batch.qty * batch.unitCost), 'ر.س'],
            ].map(([a, b, c]) => (
              <div key={a} className="rounded-xl bg-canvas py-2.5">
                <div className="text-2xs text-ink-3">{a}</div>
                <div className="text-lg font-semibold tabular-nums">{b}</div>
                <div className="text-2xs text-ink-4">{c}</div>
              </div>
            ))}
          </div>
          <Section title="توقع التصريف">
            <div className="rounded-xl border border-line p-3 text-sm leading-6">
              {batch.qty === 0 ? (
                'لا يوجد رصيد من هذه الدفعة.'
              ) : e.days <= 0 ? (
                'الدفعة منتهية ولا يمكن بيعها. الخيار المتبقي هو الإتلاف بمحضر.'
              ) : left > 0 ? (
                <>
                  بمعدل البيع الحالي ({v.toFixed(1)} كرتونة يومياً) سيبقى <b className="text-bad">{num(left)} كرتونة</b> عند تاريخ
                  الانتهاء بقيمة <b>{money0(left * batch.unitCost)} ر.س</b>. فعّل عرض تصريف أو حمّلها أولاً على سيارات المناديب.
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
              <KV k="التكلفة الواصلة للكرتونة" v={`${money(batch.unitCost)} ر.س`} />
              <KV k="سعر الجملة" v={`${money(p.priceWholesale)} ر.س`} />
              <KV k="ظروف التخزين" v={p.storage} />
              <KV k="تسجيل الغذاء والدواء" v={<span className="num">{p.sfdaReg}</span>} />
              <KV k="شهادة الحلال" v={<span className="num">{p.halalCert}</span>} />
            </div>
          </Section>
        </div>
      ) : (
        <div className="mt-4">
          <div className="relative space-y-4 ps-9 before:absolute before:inset-y-3 before:start-[13px] before:w-px before:bg-line-2">
            {[
              {
                i: <Factory className="h-3.5 w-3.5" />,
                t: sup?.name,
                s: `إنتاج ${fmtDate(batch.productionDate)} · ${sup?.city}، ${sup?.country}`,
                go: '/purchasing/suppliers',
              },
              {
                i: <Truck className="h-3.5 w-3.5" />,
                t: `الشحنة ${batch.shipmentId}`,
                s: ship ? `غادرت ${fmtDate(ship.departDate)} · بيان جمركي ${ship.declarationNo ?? '—'}` : '',
                go: `/shipments/${batch.shipmentId}`,
              },
              {
                i: <WhIcon className="h-3.5 w-3.5" />,
                t: `المستودع الرئيسي، الموقع ${batch.location}`,
                s: `استلام ${fmtDate(batch.receivedDate)} · ${num(batch.qtyReceived)} كرتونة`,
                go: '/inventory/warehouse',
              },
            ].map(x => (
              <button key={x.t} onClick={() => nav(x.go)} className="relative block w-full text-right">
                <span className="absolute -start-9 flex h-7 w-7 items-center justify-center rounded-full bg-plum-50 text-plum-800">
                  {x.i}
                </span>
                <div className="text-sm font-semibold hover:underline">{x.t}</div>
                <div className="text-xs text-ink-3">{x.s}</div>
              </button>
            ))}
            <div className="relative">
              <span className="absolute -start-9 flex h-7 w-7 items-center justify-center rounded-full bg-plum-800 text-white">
                <Users className="h-3.5 w-3.5" />
              </span>
              <div className="text-sm font-semibold">
                {got.length} عميل استلموا {num(soldQty)} كرتونة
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
                <button
                  key={g.customerId}
                  onClick={() => nav(`/customers/${c.id}`)}
                  className="flex w-full items-center justify-between py-2 text-right text-sm hover:bg-canvas/60"
                >
                  <span>
                    <span className="font-medium">{c.name}</span>
                    <span className="ms-2 text-2xs text-ink-3">
                      {c.district} · {g.invoices.length} فاتورة · آخرها {fmtDate(g.last)}
                    </span>
                  </span>
                  <b className="tabular-nums">{num(g.qty)}</b>
                </button>
              );
            })}
            {!got.length && <div className="py-6 text-center text-xs text-ink-3">لم يُبع شيء من هذه الدفعة بعد</div>}
          </div>
        </div>
      )}
      {m === 'promo' && <PromoModal batch={batch} onClose={() => setM('')} />}
      {m === 'dispose' && <DisposeModal batch={batch} onClose={() => setM('')} />}
      {m === 'label' && <LabelModal batch={batch} onClose={() => setM('')} />}
    </Drawer>
  );
}
