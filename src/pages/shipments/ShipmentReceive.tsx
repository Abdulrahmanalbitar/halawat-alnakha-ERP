import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftRight, CalendarClock, CircleCheck, CopyPlus, PackageCheck, Printer, Receipt, Trash2 } from 'lucide-react';
import type { Shipment } from '../../data/types';
import { landedCost } from '../../data/engine';
import { useAct, useDB, useMay } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Empty,
  Field,
  IconButton,
  Input,
  KV,
  NotThere,
  NumberInput,
  PageHeader,
  Select,
  Textarea,
  cn,
} from '../../components/ui';
import { ProductCell, daysText } from '../../components/common';
import { arCartons, arItems } from '../../lib/ar';
import { daysFromToday, rightNow } from '../../lib/dates';
import { money, money0, num } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';
import { productMap, supplierMap } from '../../lib/selectors';
import { claimBills, countForm, countProblem, expiryFrom, lostOf, splitCount, toCount, type CountLine } from '../../lib/shipForm';
import { COSTS, isLoading, usualCosts } from '../../lib/shipments';
import { CostDialog } from './CostDialog';
import { PackingList } from './PackingList';
import { When } from './When';
import { expTone } from './shared';

/** The truck is at the warehouse: the cartons are counted in, each batch with the date that is printed on it. */
export default function ShipmentReceive() {
  const { id } = useParams(),
    db = useDB(),
    nav = useNavigate(),
    s = db.shipments.find(x => x.id === id),
    back = (label: string) => <Button onClick={() => nav(`/shipments/${id}`)}>{label}</Button>;
  if (!s) return <NotThere title="الشحنة غير موجودة" sub="قد تكون حُذفت قبل انطلاقها" list="كل الشحنات" to="/shipments/list" />;
  if (isLoading(s))
    return <Empty title="الشحنة لم تنطلق بعد" sub="سجّل انطلاق الشاحنة أولاً، ثم استلمها عند وصولها" action={back('ملف الشحنة')} />;
  if (s.status === 'delivered')
    return <Empty title="الشحنة مستلمة" sub="بضاعتها دخلت المستودع، ومحضر الاستلام في ملفها" action={back('ملف الشحنة')} />;
  return <Count key={s.id} s={s} />;
}

function Count({ s }: { s: Shipment }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    pm = productMap(db),
    [at, setAt] = useState(rightNow),
    [lines, setLines] = useState<CountLine[]>(() => countForm(s)),
    [made, setMade] = useState(''),
    [note, setNote] = useState(''),
    [billId, setBill] = useState(''),
    [asked, setAsked] = useState<number | ''>(''),
    [dialog, setDialog] = useState<'cost' | 'print' | null>(null);
  const date = at.slice(0, 10),
    bills = claimBills(db, s),
    open = bills.find(b => b.bill.id === billId)?.open ?? 0,
    plain = useMemo(() => toCount(db, s, lines), [db, s, lines]),
    good = sumBy(plain.lines, l => l.cartons),
    lost = sumBy(plain.lines, l => l.lost),
    more = Math.max(0, good + lost - s.cartons),
    most = r2(Math.min(open, plain.loss)),
    claim = billId ? Math.min(asked === '' ? most : asked, most) : 0,
    value = sumBy(plain.lines, l => l.cartons * l.unitCost),
    undated = lines.filter(l => Number(l.good) > 0 && !l.expiryDate).length,
    missing = usualCosts(s),
    set = (key: string, x: Partial<CountLine>) => setLines(lines.map(l => (l.key === key ? { ...l, ...x } : l))),
    ok = at <= rightNow() && lines.every(l => !countProblem(l, date));
  const save = async () => {
    // What the goods cost is worked out from the shipment when this is recorded, for the counter may not see it
    const r = await act('receiveShipment', {
      id: s.id,
      date,
      time: at.slice(11),
      form: lines,
      claim: claim ? { billId, amount: r2(claim) } : undefined,
      note,
    });
    if (r.ok) nav(`/shipments/${s.id}`, { replace: true });
  };
  return (
    <div>
      <PageHeader
        crumbs={['العمليات', 'الشحنات', s.id]}
        title={`استلام الشحنة ${s.id}`}
        sub="عُدّ الكراتين واقرأ تاريخ الانتهاء المطبوع عليها. ما تكتبه هنا يدخل المستودع"
        actions={
          <>
            <Button icon={<Printer className="h-4 w-4" />} onClick={() => setDialog('print')}>
              كشف العدّ للطباعة
            </Button>
            <Button onClick={() => nav(`/shipments/${s.id}`)}>رجوع</Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 self-start">
          <CardHeader
            icon={<PackageCheck className="h-4 w-4" />}
            title="البضاعة التي نزلت من الشاحنة"
            sub="الأعداد معبأة كما حُمّلت. عدّل ما وصل فعلاً، والفرق يُحسب ناقصاً أو تالفاً"
          />
          {undated > 1 && (
            <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl bg-gold-50 p-3">
              <CalendarClock className="mb-2 h-4 w-4 text-gold-600" />
              <Field label={`تاريخ إنتاج واحد لـ ${arItems(undated, 'of')} بدون تاريخ`} className="w-56">
                <Input type="date" max={date} value={made} onChange={e => setMade(e.target.value)} />
              </Field>
              <Button
                disabled={!made}
                onClick={() =>
                  setLines(
                    lines.map(l =>
                      l.expiryDate ? l : { ...l, productionDate: made, expiryDate: expiryFrom(pm.get(l.productId), made) },
                    ),
                  )
                }
              >
                تعبئة وحساب الانتهاء
              </Button>
              <span className="mb-1.5 text-2xs text-ink-3">راجع النتيجة على الكرتونة قبل الحفظ</span>
            </div>
          )}
          <div className="space-y-2.5">
            {lines.map(l => (
              <Row
                key={l.key}
                l={l}
                lines={lines}
                date={date}
                set={x => set(l.key, x)}
                onSplit={() => setLines(splitCount(lines, l))}
                onDrop={l.of ? () => setLines(lines.filter(x => x !== l)) : undefined}
              />
            ))}
          </div>
        </Card>
        <div className="min-w-0 space-y-4 self-start xl:sticky xl:top-4">
          <Card>
            <div className="grid grid-cols-2 gap-3">
              <When past label="يوم الاستلام" value={at} onChange={setAt} />
            </div>
            <div className="mt-3 border-t border-line pt-1.5">
              <KV k="حُمّل من المصنع" v={arCartons(s.cartons)} />
              <KV k="يدخل المستودع" v={<span className="text-ok">{arCartons(good)}</span>} />
              {more > 0 && <KV k="زيادة عن الفاتورة" v={arCartons(more)} />}
              {lost > 0 && <KV k="ناقص أو تالف" v={<span className="text-bad">{arCartons(lost)}</span>} />}
              <KV op="cost" k="قيمته بالتكلفة الواصلة" v={`${money0(value)} ر.س`} />
              {lost > 0 && <KV op="cost" k="خسارة النقص والتلف" v={<span className="text-bad">{money(plain.loss)} ر.س</span>} />}
            </div>
            {lost > 0 && (
              <div className="mt-3 space-y-2.5 rounded-xl bg-canvas p-3">
                {!may('cost') ? (
                  <p className="text-xs leading-5 text-ink-2">
                    النقص والتلف يُسجَّلان في محضر الاستلام، والمحاسبة تتابع التعويض مع المورد أو الناقل.
                  </p>
                ) : bills.length ? (
                  <>
                    <Field label="من يتحمل الخسارة؟" hint={billId ? undefined : 'تُسجَّل في مصروف بضاعة تالفة ومفقودة'}>
                      <Select
                        value={billId}
                        onChange={e => {
                          setBill(e.target.value);
                          setAsked('');
                        }}
                      >
                        <option value="">الشركة</option>
                        {bills.map(({ bill, open }) => (
                          <option key={bill.id} value={bill.id}>
                            خصم من فاتورة {supplierMap(db).get(bill.supplierId)?.name} ({money0(open)})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {billId && (
                      <Field label="مبلغ الخصم ر.س" hint={`حتى ${money(most)}. سجّله بعد موافقة صاحب الفاتورة`}>
                        <NumberInput placeholder={String(most)} value={asked} onValue={setAsked} />
                      </Field>
                    )}
                  </>
                ) : (
                  <p className="text-xs leading-5 text-ink-2">
                    لا توجد فاتورة مفتوحة لهذه الشحنة يُخصم منها التعويض. إذا عوّضك المورد أو الناقل لاحقاً، سجّله بسند قبض.
                  </p>
                )}
              </div>
            )}
            <Field label="ملاحظة المستودع" className="mt-3">
              <Textarea rows={2} placeholder="مثل: كراتين مبللة قرب الباب" value={note} onChange={e => setNote(e.target.value)} />
            </Field>
            <Button
              variant="primary"
              size="lg"
              className="mt-3 w-full"
              icon={<PackageCheck className="h-4 w-4" />}
              disabled={!ok}
              onClick={save}
            >
              إدخال إلى المستودع
            </Button>
            {!ok && undated > 0 && (
              <p className="mt-2 text-center text-2xs text-warn">بقي {arItems(undated)} بدون تاريخ انتهاء</p>
            )}
          </Card>
          {missing.length > 0 && may('cost') && (
            <Card className="!border-gold-400/50">
              <div className="text-sm font-semibold">لم تُسجَّل {missing.map(k => COSTS[k].label).join('، ولا ')}</div>
              <p className="mt-1 text-xs leading-5 text-ink-3">
                تكلفة الكرتونة ستظهر أقل من الحقيقية. سجّلها الآن، أو أضفها بعد الاستلام فتتوزع على البضاعة وحدها.
              </p>
              <Button
                op="shipmentCost"
                className="mt-2.5"
                size="sm"
                icon={<Receipt className="h-3.5 w-3.5" />}
                onClick={() => setDialog('cost')}
              >
                تسجيل مصروف
              </Button>
            </Card>
          )}
          {may('cost') && (
            <Card>
              <CardHeader title="تكلفة الكرتونة الواصلة" sub="بعد توزيع المصاريف المسجلة" />
              {landedCost(db, s).rows.map(r => (
                <KV key={r.productId} k={pm.get(r.productId)!.name} v={money(r.unitCost)} />
              ))}
            </Card>
          )}
        </div>
      </div>
      {dialog === 'cost' && <CostDialog s={s} onClose={() => setDialog(null)} />}
      {dialog === 'print' && <PackingList s={s} count onClose={() => setDialog(null)} />}
    </div>
  );
}

function Row({
  l,
  lines,
  date,
  set,
  onSplit,
  onDrop,
}: {
  l: CountLine;
  lines: CountLine[];
  date: string;
  set: (x: Partial<CountLine>) => void;
  onSplit: () => void;
  onDrop?: () => void;
}) {
  const db = useDB(),
    pm = productMap(db),
    [swap, setSwap] = useState(false),
    p = pm.get(l.productId)!,
    { loaded, good } = lostOf(lines, l),
    gap = loaded - good,
    no = countProblem(l, date),
    left = l.expiryDate ? daysFromToday(l.expiryDate) : 0;
  return (
    <div className={cn('rounded-xl bg-canvas p-3', l.of && 'ms-5 border-s-2 border-plum-200')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <ProductCell
            p={p}
            sub={
              l.of
                ? 'من نفس السطر بتاريخ آخر'
                : `حُمّل ${arCartons(l.loaded)}${l.productId === l.was ? '' : `، بدل ${pm.get(l.was)!.name}`}`
            }
          />
        </div>
        {!l.of &&
          (gap > 0 ? (
            <Badge tone="bad">{`ناقص ${num(gap)}`}</Badge>
          ) : gap < 0 ? (
            <Badge tone="gold">{`زيادة ${num(-gap)}`}</Badge>
          ) : (
            <Badge tone="ok">
              <CircleCheck className="h-3 w-3" />
              كاملة
            </Badge>
          ))}
        <div className="flex">
          <IconButton type="button" label="تاريخ انتهاء آخر لنفس الصنف" onClick={onSplit}>
            <CopyPlus className="h-4 w-4" />
          </IconButton>
          {onDrop ? (
            <IconButton type="button" label="حذف السطر" className="text-bad" onClick={onDrop}>
              <Trash2 className="h-4 w-4" />
            </IconButton>
          ) : (
            <IconButton type="button" label="وصل صنف آخر بدلاً منه" onClick={() => setSwap(!swap)}>
              <ArrowLeftRight className="h-4 w-4" />
            </IconButton>
          )}
        </div>
      </div>
      {swap && (
        <Field label="الصنف الذي وصل فعلاً" className="mt-2">
          <Select
            value={l.productId}
            onChange={e => {
              set({ productId: e.target.value, expiryDate: expiryFrom(pm.get(e.target.value), l.productionDate) });
              setSwap(false);
            }}
          >
            {db.products
              .filter(x => x.active || x.id === l.productId)
              .map(x => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.id}
                </option>
              ))}
          </Select>
        </Field>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-[110px_160px_160px_minmax(0,1fr)] md:items-start">
        <Field label="وصل سليماً">
          <NumberInput whole value={l.good} onValue={good => set({ good })} />
        </Field>
        <Field label="تاريخ الانتهاء" error={no || undefined} hint={l.expiryDate ? daysText(left) : undefined}>
          <Input
            type="date"
            className={cn(no && '!border-warn', !no && l.expiryDate && expTone(left) === 'bad' && '!border-bad')}
            value={l.expiryDate}
            onChange={e => set({ expiryDate: e.target.value })}
          />
        </Field>
        <Field label="تاريخ الإنتاج (إن وُجد)">
          <Input
            type="date"
            max={date}
            value={l.productionDate}
            onChange={e => set({ productionDate: e.target.value, expiryDate: l.expiryDate || expiryFrom(p, e.target.value) })}
          />
        </Field>
        <Field label="رقم التشغيلة">
          <Input
            dir="ltr"
            className="text-right"
            placeholder="تلقائي"
            value={l.lot}
            onChange={e => set({ lot: e.target.value })}
          />
        </Field>
      </div>
    </div>
  );
}
