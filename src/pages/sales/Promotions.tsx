import { arDays } from '../../lib/ar';
import { useState } from 'react';
import { CalendarRange, Pencil, Plus, Target } from 'lucide-react';
import type { Product } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  Modal,
  NumberInput,
  PageHeader,
  Progress,
  Select,
  Tabs,
  cn,
} from '../../components/ui';
import { ProductCell } from '../../components/common';
import { ProductIcon } from '../../components/brand';
import { productMap, stockByProduct } from '../../lib/selectors';
import { TODAY, addDays, daysFromToday, diffDays, fmtDateShort } from '../../lib/dates';
import { money, num, pct } from '../../lib/format';

const ST = {
  active: { label: 'فعّال', tone: 'ok' },
  scheduled: { label: 'مجدول', tone: 'info' },
  ended: { label: 'منتهٍ', tone: 'neutral' },
} as const;
const ORD = { active: 0, scheduled: 1, ended: 2 };
function PriceModal({ p, cost, onClose }: { p: Product; cost: number; onClose: () => void }) {
  const act = useAct();
  const [k, setK] = useState<number | ''>(p.priceKey),
    [w, setW] = useState<number | ''>(p.priceWholesale),
    [r, setR] = useState<number | ''>(p.priceRetail);
  const m = (x: number | '') => (x ? 1 - cost / Number(x) : 0);
  return (
    <Modal
      open
      onClose={onClose}
      title={`أسعار ${p.name}`}
      sub={`التكلفة الواصلة ${money(cost)} ر.س`}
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
          <div key={l} className="grid grid-cols-[1fr_90px] items-end gap-3">
            <Field label={l}>
              <NumberInput value={v} onValue={set} />
            </Field>
            <Badge className="mb-2 justify-center" tone={m(v) < 0.1 ? 'bad' : m(v) < 0.2 ? 'warn' : 'ok'}>
              هامش {pct(m(v))}
            </Badge>
          </div>
        ))}
      </div>
    </Modal>
  );
}
export default function Promotions() {
  const db = useDB(),
    act = useAct(),
    pm = productMap(db),
    stock = stockByProduct(db);
  const [tab, setTab] = useState<'promo' | 'prices'>('promo'),
    [add, setAdd] = useState(false),
    [edit, setEdit] = useState<string | null>(null);
  const [name, setName] = useState(''),
    [ids, setIds] = useState<string[]>([]),
    [disc, setDisc] = useState<number | ''>(10),
    [days, setDays] = useState<number | ''>(14),
    [target, setTarget] = useState('كل العملاء');
  const cost = (p: Product) => {
    const s = stock.get(p.id)!;
    return s.qty ? s.value / s.qty : (db.batches.filter(b => b.productId === p.id).pop()?.unitCost ?? 0);
  };
  const ep = edit ? pm.get(edit) : undefined;
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'العروض']}
        title="العروض والأسعار"
        sub="العرض الفعّال يُطبق تلقائياً في الفاتورة ونقطة البيع وتطبيق المندوب"
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdd(true)}>
            عرض
          </Button>
        }
      />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'promo', label: 'العروض', count: db.promotions.filter(p => p.status === 'active').length },
          { value: 'prices', label: 'قوائم الأسعار' },
        ]}
      />
      {tab === 'promo' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {db.promotions
            .slice()
            .sort((a, b) => ORD[a.status] - ORD[b.status])
            .map(p => {
              const len = Math.max(1, diffDays(p.to, p.from)),
                gone = Math.min(1, Math.max(0, diffDays(TODAY, p.from) / len));
              return (
                <Card key={p.id} className={cn(p.status === 'ended' && 'opacity-60')}>
                  <div className="flex items-start justify-between">
                    <Badge tone={ST[p.status].tone} dot>
                      {ST[p.status].label}
                    </Badge>
                    <span className="rounded-xl bg-gold-50 px-3 py-1 text-lg font-bold text-gold-700">
                      <span dir="ltr">-{p.discPct}%</span>
                    </span>
                  </div>
                  <div className="mt-1 text-base font-semibold">{p.name}</div>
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
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-xs text-ink-3">
                      بيع <b className="text-ink">{num(p.soldCartons)}</b> كرتونة
                    </span>
                    {p.status === 'active' && (
                      <Button size="sm" variant="danger" onClick={() => act('promoEnd', { id: p.id })}>
                        إيقاف
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
        </div>
      ) : (
        <DataTable
          rows={db.products}
          rowKey={p => p.id}
          pageSize={24}
          search={p => p.name}
          columns={[
            { key: 'p', header: 'الصنف', cell: p => <ProductCell p={p} /> },
            { key: 'c', header: 'التكلفة الواصلة', align: 'end', cell: p => money(cost(p)), sort: cost },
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
                  <span className={cn('text-2xs', 1 - cost(p) / p[k] < 0.15 ? 'text-bad' : 'text-ink-4')}>
                    {pct(1 - cost(p) / p[k], 0)}
                  </span>
                </span>
              ),
              sort: (p: Product) => p[k],
            })),
            { key: 'u', header: 'الحبة بالتجزئة', align: 'end', cell: p => money((p.priceRetail * 1.15) / p.unitsPerCarton) },
            {
              key: 'e',
              header: '',
              cell: p => (
                <Button size="sm" icon={<Pencil className="h-3 w-3" />} onClick={() => setEdit(p.id)}>
                  تعديل
                </Button>
              ),
            },
          ]}
        />
      )}
      {ep && <PriceModal p={ep} cost={cost(ep)} onClose={() => setEdit(null)} />}
      {add && (
        <Modal
          open
          onClose={() => setAdd(false)}
          title="عرض جديد"
          width={560}
          footer={
            <>
              <Button onClick={() => setAdd(false)}>إلغاء</Button>
              <Button
                variant="primary"
                disabled={!name || !ids.length || !disc || !days}
                onClick={() => {
                  const r = act('promoAdd', {
                    id: `PR-${String(20 + db.promotions.length).padStart(3, '0')}`,
                    name,
                    productIds: ids,
                    discPct: Number(disc),
                    from: TODAY,
                    to: addDays(TODAY, Number(days)),
                    target,
                    status: 'active',
                    soldCartons: 0,
                    reason: 'عرض يدوي',
                  });
                  if (r.ok) {
                    setAdd(false);
                    setName('');
                    setIds([]);
                  }
                }}
              >
                تفعيل
              </Button>
            </>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="اسم العرض" className="col-span-2">
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="مثال: عرض نهاية الأسبوع" />
            </Field>
            <Field label="الخصم %">
              <NumberInput value={disc} onValue={setDisc} />
            </Field>
            <Field label="المدة (أيام)">
              <NumberInput value={days} onValue={setDays} />
            </Field>
            <Field label="الفئة" className="col-span-2">
              <Select value={target} onChange={e => setTarget(e.target.value)}>
                {['كل العملاء', 'البقالات والتموينات', 'السوبرماركت والهايبر', 'تجار الجملة', 'المقاصف المدرسية'].map(t => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-3 text-xs font-medium text-ink-2">الأصناف ({ids.length})</div>
          <div className="mt-1.5 grid max-h-56 grid-cols-2 gap-1.5 overflow-auto">
            {db.products.map(p => (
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
                  sub={`هامش بعد الخصم ${pct(1 - cost(p) / (p.priceWholesale * (1 - Number(disc || 0) / 100)))}`}
                />
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
