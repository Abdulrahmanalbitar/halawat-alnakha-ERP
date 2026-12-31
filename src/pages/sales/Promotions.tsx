import { useState } from 'react';
import { CalendarRange, Pencil, Plus, Target } from 'lucide-react';
import type { DB, Product, Promotion } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Empty,
  Field,
  Input,
  Modal,
  NumberInput,
  PageHeader,
  Progress,
  Segmented,
  Select,
  Tabs,
  cn,
} from '../../components/ui';
import { ProductCell } from '../../components/common';
import { ProductIcon } from '../../components/brand';
import { productMap } from '../../lib/selectors';
import { productCosts } from '../../lib/stock';
import { offerLabel, offerResults } from '../../lib/offers';
import { TODAY, addDays, daysFromToday, diffDays, fmtDateShort } from '../../lib/dates';
import { compact, money, num, pct } from '../../lib/format';
import { arCartons, arCustomers, arDays } from '../../lib/ar';
import { OfferDrawer } from './OfferDrawer';

const ST = {
  active: { label: 'فعّال', tone: 'ok' },
  scheduled: { label: 'مجدول', tone: 'info' },
  ended: { label: 'منتهٍ', tone: 'neutral' },
} as const;
const ORD = { active: 0, scheduled: 1, ended: 2 };
function PriceModal({ p, cost, onClose }: { p: Product; cost: number; onClose: () => void }) {
  const act = useAct(),
    costly = useMay()('cost');
  const [k, setK] = useState<number | ''>(p.priceKey),
    [w, setW] = useState<number | ''>(p.priceWholesale),
    [r, setR] = useState<number | ''>(p.priceRetail);
  const m = (x: number | '') => (x ? 1 - cost / Number(x) : 0);
  return (
    <Modal
      open
      onClose={onClose}
      title={`أسعار ${p.name}`}
      sub={costly ? `التكلفة الواصلة ${money(cost)} ر.س` : undefined}
      width={460}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!k || !w || !r}
            onClick={() => {
              act('priceUpdate', { id: p.id, priceKey: k, priceWholesale: w, priceRetail: r });
              onClose();
            }}
          >
            حفظ الأسعار
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {(
          [
            ['سعر الهايبر والجملة', k, setK],
            ['سعر الجملة', w, setW],
            ['سعر التجزئة', r, setR],
          ] as const
        ).map(([l, v, set]) => (
          <div key={l} className={cn('grid items-end gap-3', costly && 'grid-cols-[1fr_90px]')}>
            <Field label={l}>
              <NumberInput value={v} onValue={set} />
            </Field>
            {costly && (
              <Badge className="mb-2 justify-center" tone={m(v) < 0.1 ? 'bad' : m(v) < 0.2 ? 'warn' : 'ok'}>
                هامش {pct(m(v))}
              </Badge>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
const costOf = (db: DB, p: Product) => productCosts(db).get(p.id)!;
const TARGETS = [
  'كل العملاء',
  'البقالات والتموينات',
  'السوبرماركت والهايبر',
  'تجار الجملة',
  'معارض الحلويات',
  'المقاصف المدرسية',
];

export function NewOffer({
  onClose,
  products = [],
  reason = 'عرض يدوي',
}: {
  onClose: () => void;
  products?: string[];
  reason?: string;
}) {
  const db = useDB(),
    act = useAct(),
    costly = useMay()('cost');
  const [kind, setKind] = useState<'price' | 'bonus'>('price'),
    [name, setName] = useState(''),
    [ids, setIds] = useState<string[]>(products),
    [disc, setDisc] = useState<number | ''>(10),
    [buy, setBuy] = useState<number | ''>(10),
    [free, setFree] = useState<number | ''>(1),
    [days, setDays] = useState<number | ''>(14),
    [target, setTarget] = useState(TARGETS[0]);
  const b = Number(buy),
    f = Number(free),
    off = kind === 'price' ? Number(disc) : b && f ? (100 * f) / (b + f) : 0;
  const label = kind === 'price' ? `خصم ${Number(disc)}%` : `${b} + ${f} مجاناً`;
  const valid = ids.length > 0 && Number(days) > 0 && off > 0 && off < 100;
  return (
    <Modal
      open
      onClose={onClose}
      title="عرض جديد"
      width={580}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={async () => {
              const r = await act('promoAdd', {
                id: `PR-${String(20 + db.promotions.length).padStart(3, '0')}`,
                name: name.trim() || label,
                productIds: ids,
                discPct: kind === 'price' ? Number(disc) : 0,
                ...(kind === 'bonus' ? { bonus: { buy: b, free: f } } : {}),
                from: TODAY,
                to: addDays(TODAY, Number(days)),
                target,
                status: 'active',
                replies: [],
                reason,
              });
              if (r.ok) onClose();
            }}
          >
            تفعيل العرض
          </Button>
        </>
      }
    >
      <Segmented
        value={kind}
        onChange={setKind}
        items={[
          { value: 'price', label: 'خصم على السعر' },
          { value: 'bonus', label: 'كراتين مجانية' },
        ]}
      />
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="اسم العرض" className="col-span-2 sm:col-span-4">
          <Input value={name} onChange={e => setName(e.target.value)} placeholder={label} />
        </Field>
        {kind === 'price' ? (
          <Field label="الخصم %">
            <NumberInput most={100} value={disc} onValue={setDisc} />
          </Field>
        ) : (
          <>
            <Field label="يشتري (كرتونة)">
              <NumberInput whole value={buy} onValue={setBuy} />
            </Field>
            <Field label="يأخذ مجاناً">
              <NumberInput whole value={free} onValue={setFree} />
            </Field>
          </>
        )}
        <Field label="المدة (أيام)">
          <NumberInput whole value={days} onValue={setDays} />
        </Field>
        <Field label="الفئة" className={kind === 'price' ? 'col-span-2' : undefined}>
          <Select value={target} onChange={e => setTarget(e.target.value)}>
            {TARGETS.map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
      </div>
      {kind === 'bonus' && off > 0 && (
        <div className="mt-3 rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">
          يعادل خصم {off.toFixed(1)}% على كامل الكمية. تظهر الكراتين المجانية في الفاتورة ضمن نفس الصنف كخصم، حتى تُحسب الضريبة على
          المبلغ المدفوع فقط.
        </div>
      )}
      <div className="mt-3 text-xs font-medium text-ink-2">الأصناف ({ids.length})</div>
      <div className="mt-1.5 grid max-h-56 grid-cols-1 gap-1.5 overflow-auto sm:grid-cols-2">
        {db.products.map(p => {
          const margin = 1 - costOf(db, p) / (p.priceWholesale * (1 - off / 100));
          return (
            <button
              key={p.id}
              onClick={() => setIds(ids.includes(p.id) ? ids.filter(x => x !== p.id) : [...ids, p.id])}
              className={cn(
                'rounded-xl border p-1.5 text-right',
                ids.includes(p.id) ? 'border-plum-800 bg-plum-50' : 'border-line',
              )}
            >
              <ProductCell
                p={p}
                size={26}
                sub={
                  costly ? (
                    <span className={margin < 0.1 ? 'text-bad' : ''}>هامش بعد العرض {pct(margin, 0)}</span>
                  ) : (
                    `${money(p.priceWholesale)} ر.س`
                  )
                }
              />
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

function OfferCard({ p, onOpen }: { p: Promotion; onOpen: () => void }) {
  const db = useDB(),
    act = useAct(),
    pm = productMap(db),
    res = offerResults(db).get(p.id);
  const len = Math.max(1, diffDays(p.to, p.from)),
    gone = Math.min(1, Math.max(0, diffDays(TODAY, p.from) / len));
  return (
    <Card className={cn('flex flex-col', p.status === 'ended' && 'opacity-70')}>
      <div className="flex items-start justify-between">
        <Badge tone={ST[p.status].tone} dot>
          {ST[p.status].label}
        </Badge>
        <span className="rounded-xl bg-gold-50 px-3 py-1 text-base font-bold text-gold-700">{offerLabel(p)}</span>
      </div>
      <button className="mt-1 text-right text-base font-semibold hover:text-plum-700" onClick={onOpen}>
        {p.name}
      </button>
      <div className="mt-0.5 text-xs text-ink-3">{p.reason}</div>
      <div className="mt-3 flex -space-x-2 space-x-reverse">
        {p.productIds.map(i => (
          <span key={i} title={pm.get(i)!.name} className="rounded-xl ring-2 ring-white">
            <ProductIcon icon={pm.get(i)!.icon} color={pm.get(i)!.color} color2={pm.get(i)!.color2} size={36} />
          </span>
        ))}
      </div>
      <div className="mt-3 space-y-1 text-xs text-ink-2">
        <div className="flex items-center gap-1.5">
          <Target className="h-3.5 w-3.5 text-ink-4" />
          {p.target}
        </div>
        <div className="flex items-center gap-1.5">
          <CalendarRange className="h-3.5 w-3.5 text-ink-4" />
          {fmtDateShort(p.from)} - {fmtDateShort(p.to)}
          {p.status === 'active' && <span className="text-ink-3">(باقي {arDays(daysFromToday(p.to))})</span>}
        </div>
      </div>
      <Progress className="mt-3" height={4} value={gone} />
      <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-canvas p-2.5 text-center">
        {(
          [
            [num(res?.cartons ?? 0), p.bonus ? `كرتونة، منها ${num(res?.free ?? 0)} مجاناً` : 'كرتونة'],
            [compact(res?.net ?? 0), 'صافي المبيعات'],
            [num(res?.customers ?? 0), 'عميل اشترى'],
          ] as const
        ).map(([v, l]) => (
          <div key={l}>
            <div className="text-sm font-semibold tabular-nums">{v}</div>
            <div className="text-2xs leading-4 text-ink-3">{l}</div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between pt-1">
        <Button size="sm" onClick={onOpen}>
          النتائج وردود العملاء
        </Button>
        {p.status === 'active' && (
          <Button op="promoEnd" size="sm" variant="danger" onClick={() => act('promoEnd', { id: p.id })}>
            إيقاف
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function Promotions() {
  const db = useDB(),
    may = useMay(),
    pm = productMap(db);
  const [tab, setTab] = useState<'promo' | 'prices'>('promo'),
    [add, setAdd] = useState(false),
    [open, setOpen] = useState<string | null>(null),
    [edit, setEdit] = useState<string | null>(null);
  const cost = (p: Product) => costOf(db, p);
  const ep = edit ? pm.get(edit) : undefined,
    cur = db.promotions.find(p => p.id === open);
  const live = db.promotions.filter(p => p.status === 'active'),
    res = offerResults(db),
    replies = live.flatMap(p => p.replies);
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'العروض']}
        title="العروض وتنشيط المبيعات"
        sub={
          live.length
            ? `${arCartons(live.reduce((s, p) => s + (res.get(p.id)?.cartons ?? 0), 0))} بيعت بالعروض الفعّالة، ورد عليها ${arCustomers(replies.length)}`
            : 'العرض الفعّال يُطبق تلقائياً في الفاتورة ونقطة البيع وتطبيق المندوب'
        }
        actions={
          <Button op="promoAdd" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdd(true)}>
            عرض
          </Button>
        }
      />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'promo', label: 'العروض', count: live.length },
          { value: 'prices', label: 'قوائم الأسعار' },
        ]}
      />
      {tab === 'promo' ? (
        db.promotions.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {db.promotions
              .slice()
              .sort((a, b) => ORD[a.status] - ORD[b.status] || b.from.localeCompare(a.from))
              .map(p => (
                <OfferCard key={p.id} p={p} onOpen={() => setOpen(p.id)} />
              ))}
          </div>
        ) : (
          <Card>
            <Empty title="لا توجد عروض بعد" sub="أنشئ عرض خصم أو كراتين مجانية ليظهر هنا مع نتائجه" />
          </Card>
        )
      ) : (
        <DataTable
          rows={db.products}
          rowKey={p => p.id}
          pageSize={24}
          search={p => p.name}
          columns={[
            { key: 'p', header: 'الصنف', cell: p => <ProductCell p={p} /> },
            { key: 'c', op: 'cost', header: 'تكلفة الكرتونة', align: 'end', cell: p => money(cost(p)), sort: cost },
            ...(
              [
                ['priceKey', 'الهايبر والجملة'],
                ['priceWholesale', 'الجملة'],
                ['priceRetail', 'التجزئة'],
              ] as const
            ).map(([k, l]) => ({
              key: k,
              header: l,
              align: 'end' as const,
              cell: (p: Product) => (
                <span>
                  {money(p[k])}{' '}
                  {may('cost') && (
                    <span className={cn('text-2xs', 1 - cost(p) / p[k] < 0.15 ? 'text-bad' : 'text-ink-4')}>
                      {pct(1 - cost(p) / p[k], 0)}
                    </span>
                  )}
                </span>
              ),
              sort: (p: Product) => p[k],
            })),
            { key: 'u', header: 'الحبة بالتجزئة', align: 'end', cell: p => money((p.priceRetail * 1.15) / p.unitsPerCarton) },
            {
              key: 'e',
              header: '',
              cell: p => (
                <Button op="priceUpdate" size="sm" icon={<Pencil className="h-3 w-3" />} onClick={() => setEdit(p.id)}>
                  تعديل
                </Button>
              ),
            },
          ]}
        />
      )}
      {ep && <PriceModal p={ep} cost={cost(ep)} onClose={() => setEdit(null)} />}
      {add && <NewOffer onClose={() => setAdd(false)} />}
      {cur && <OfferDrawer p={cur} onClose={() => setOpen(null)} />}
    </div>
  );
}
