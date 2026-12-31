import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCheck, CheckCircle2, Circle, FileText, Printer, Replace, ScanBarcode, Undo2 } from 'lucide-react';
import type { OrderLine, Picked, SalesOrder } from '../../data/types';
import { freeOf } from '../../data/engine';
import { useAct, useDB, useMay, useStore } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  Empty,
  IconButton,
  Input,
  Modal,
  NotThere,
  NumberInput,
  PageHeader,
  Progress,
  cn,
} from '../../components/ui';
import { ProductCell } from '../../components/common';
import { ProductIcon } from '../../components/brand';
import { BackOrder, PostOrder } from '../../components/orders/dialogs';
import { DeliveryNote } from '../../components/orders/papers';
import { DueDate, OrderBadge } from '../../components/orders/parts';
import { PaperHead } from '../../components/print/PaperHead';
import { PaperFacts, PaperParty, PaperTable } from '../../components/print/parts';
import { SignLines } from '../../components/print/PrintSheet';
import { arCartons, arDays, cartonWord } from '../../lib/ar';
import { shelfRule } from '../../lib/customers';
import { TODAY, dayName, daysFromToday, fmtDate } from '../../lib/dates';
import { printPage } from '../../lib/export';
import { num } from '../../lib/format';
import { normalizeDigits, sumBy } from '../../lib/num';
import { cartonsIn, fillOf, orderBrief, partyOf, pickPlan, pickable, stoppedPicks } from '../../lib/salesOrders';
import { batchMap, productMap, repMap } from '../../lib/selectors';

export default function PickOrder() {
  const { id } = useParams(),
    o = useDB().orders.find(x => x.id === id);
  if (!o)
    return (
      <NotThere title="الطلب غير موجود" sub="تأكد من الرقم أو ابحث عنه في القائمة" list="طلبات التجهيز" to="/inventory/picking" />
    );
  return <Order key={o.id} o={o} />;
}

function Order({ o }: { o: SalesOrder }) {
  const nav = useNavigate(),
    db = useDB(),
    [dialog, setDialog] = useState<'back' | 'post'>(),
    party = partyOf(db, o),
    waits = o.status === 'new' || o.status === 'picking',
    stopped = o.status === 'ready' && stoppedPicks(db, o).length > 0,
    act = useAct(),
    may = useMay();
  /** Whoever holds the printed list has begun: from here on the seller cannot change the order under his hands. */
  const print = async () => {
    if (o.status === 'new' && may('orderPick') && !(await act('orderStart', { id: o.id })).ok) return;
    setTimeout(printPage, 100);
  };
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'تجهيز الطلبات']}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/inventory/picking')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{o.id}</span>
            <OrderBadge o={o} />
          </span>
        }
        sub={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <b className="font-semibold text-ink">{party?.name}</b>
            <span>{party?.place}</span>
            {o.status !== 'cancelled' && <DueDate o={o} />}
          </span>
        }
        actions={
          o.status !== 'cancelled' && (
            <>
              {(o.status === 'picking' || o.status === 'ready') && (
                <Button op="orderBack" icon={<Undo2 className="h-4 w-4" />} onClick={() => setDialog('back')}>
                  إرجاع للمبيعات
                </Button>
              )}
              <Button icon={<Printer className="h-4 w-4" />} onClick={print}>
                {waits ? 'طباعة القائمة' : 'طباعة سند التسليم'}
              </Button>
              {o.status === 'ready' && !stopped && (
                <Button
                  op="orderPost"
                  variant="primary"
                  icon={<FileText className="h-4 w-4" />}
                  onClick={() => setDialog('post')}
                >
                  إصدار الفاتورة
                </Button>
              )}
            </>
          )
        }
      />
      {o.note && waits && (
        <div className="no-print mb-3 rounded-xl bg-gold-50 px-3 py-2 text-sm leading-6 text-gold-700">
          ملاحظة المبيعات: {o.note}
        </div>
      )}
      {stopped && (
        <div className="no-print mb-3 rounded-xl bg-bad-bg px-3 py-2 text-sm leading-6 text-bad">
          دفعة من المجهز لم تعد صالحة لهذا العميل:{' '}
          {stoppedPicks(db, o)
            .map(x => batchMap(db).get(x.batchId)?.lot)
            .join('، ')}
          . أرجع الطلب ليُجهّز من دفعة أخرى.
        </div>
      )}
      {waits ? <Pick o={o} /> : <Done o={o} />}
      {dialog === 'back' && <BackOrder o={o} onClose={() => setDialog(undefined)} />}
      {dialog === 'post' && <PostOrder o={o} onClose={() => setDialog(undefined)} />}
    </div>
  );
}

/** What was prepared, as the paper that goes with it. */
function Done({ o }: { o: SalesOrder }) {
  const db = useDB(),
    nav = useNavigate(),
    inv = db.invoices.find(i => i.id === o.invoiceId),
    lines = inv?.lines.map(l => ({ productId: l.productId, batchId: l.batchId, qty: l.qty })) ?? o.picks;
  if (o.status === 'cancelled' || !lines?.length)
    return (
      <Card>
        <Empty
          title={o.status === 'cancelled' ? 'أُلغي هذا الطلب' : 'لا توجد دفعات مسجلة لهذا الطلب'}
          sub={o.status === 'cancelled' ? 'لا تجهّز منه شيئاً، وكراتينه رجعت للبيع' : undefined}
          action={<Button onClick={() => nav('/inventory/picking')}>طلبات التجهيز</Button>}
        />
      </Card>
    );
  return (
    <DeliveryNote
      party={partyOf(db, o)}
      lines={lines}
      note={o.note}
      facts={[
        ['رقم الطلب', <span className="num">{o.id}</span>],
        ['رقم الفاتورة', inv && <span className="num">{inv.id}</span>],
        ['التاريخ', fmtDate(inv?.date ?? (o.deliveryDate > TODAY ? o.deliveryDate : TODAY))],
        ['المندوب', repMap(db).get(o.repId)?.name],
      ]}
    />
  );
}

/** What is done of an order so far. It stays when the phone goes to another page or loads this one again. */
interface Work {
  /** Rows that lie in the cart: batch and cartons, so a row that changes has to be looked at again. */
  got: string[];
  /** Batches that were chosen by hand, by item. */
  own: Record<string, Picked[]>;
}
const spot = (id: string) => `hn-pick-${id}`;
function readWork(id: string): Work {
  try {
    const w = JSON.parse(sessionStorage.getItem(spot(id)) ?? '');
    if (Array.isArray(w.got) && w.own && typeof w.own === 'object') return w;
  } catch {
    // Nothing kept, or a window that keeps nothing
  }
  return { got: [], own: {} };
}
const keepWork = (id: string, w: Work | undefined) => {
  try {
    if (w) sessionStorage.setItem(spot(id), JSON.stringify(w));
    else sessionStorage.removeItem(spot(id));
  } catch {
    // It stays on this page only
  }
};
const tick = (x: Picked) => `${x.batchId}:${x.qty}`;

function Pick({ o }: { o: SalesOrder }) {
  const db = useDB(),
    act = useAct(),
    does = useMay()('orderPick'),
    bm = batchMap(db),
    pm = productMap(db),
    party = partyOf(db, o),
    [work, setWork] = useState(() => readWork(o.id)),
    [swap, setSwap] = useState<OrderLine>();
  useEffect(() => keepWork(o.id, work), [o.id, work]);
  const plan = useMemo(() => pickPlan(db, o), [db, o]);
  /** The plan with the batches that were chosen by hand, as long as they still have what was taken from them. */
  const rows = o.lines
      .flatMap(l => {
        const own = work.own[l.productId],
          good = own && cartonsIn(own) === l.qty && own.every(x => bm.has(x.batchId) && freeOf(bm.get(x.batchId)!) >= x.qty);
        return good ? own : plan.picks.filter(x => x.productId === l.productId);
      })
      .sort((a, b) => bm.get(a.batchId)!.location.localeCompare(bm.get(b.batchId)!.location)),
    short = o.lines.flatMap(l => {
      const have = sumBy(
        rows.filter(x => x.productId === l.productId),
        x => x.qty,
      );
      return have < l.qty ? [{ l, missing: l.qty - have }] : [];
    }),
    isGot = (x: Picked) => work.got.includes(tick(x)),
    got = rows.filter(isGot).length,
    all = rows.length > 0 && got === rows.length && !short.length,
    fill = fillOf(db, o);
  /** The seller sees that work has begun with the first carton. */
  const begin = async () => o.status !== 'new' || (await act('orderStart', { id: o.id })).ok;
  const mark = async (list: Picked[], on: boolean) => {
    if (on && !(await begin())) return;
    const keys = new Set(list.map(tick));
    setWork(w => ({ ...w, got: [...w.got.filter(k => !keys.has(k)), ...(on ? keys : [])] }));
  };
  const finish = async () => {
    const picks = rows.map(({ productId, batchId, qty }) => ({ productId, batchId, qty }));
    if ((await act('orderPick', { id: o.id, picks })).ok) keepWork(o.id, undefined);
  };
  return (
    <>
      <div className="no-print">
        {fill && fill.state !== 'here' && !short.length && (
          <div className="mb-3 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
            الكمية موجودة، لكن طلبات موعدها أقرب تحتاج منها أيضاً. جهّز الأقرب موعداً أولاً إذا لم يُطلب غير ذلك.
          </div>
        )}
        {!!party?.customer?.minShelfPct && (
          <div className="mb-3 rounded-xl bg-info-bg px-3 py-2 text-xs leading-5 text-info">
            هذا العميل يشترط صلاحية: {shelfRule(party.customer.minShelfPct)}، فالدفعات أدناه كلها ضمن شرطه.
          </div>
        )}
        {does && rows.length > 0 && <Scan rows={rows} isGot={isGot} onHit={x => mark([x], true)} />}
        <div className="space-y-2">
          {rows.map(x => {
            const b = bm.get(x.batchId)!,
              on = isGot(x),
              days = daysFromToday(b.expiryDate);
            return (
              <div
                key={x.batchId}
                className={cn(
                  'flex items-center gap-3 rounded-2xl border bg-white p-3',
                  on ? 'border-ok/40 bg-ok-bg/40' : 'border-line',
                )}
              >
                <button
                  type="button"
                  disabled={!does}
                  aria-pressed={on}
                  aria-label={`${on ? 'إلغاء' : 'أُخذ'} ${pm.get(x.productId)!.name} من ${b.location}`}
                  onClick={() => mark([x], !on)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-right"
                >
                  {on ? (
                    <CheckCircle2 className="h-7 w-7 shrink-0 text-ok" />
                  ) : (
                    <Circle className="h-7 w-7 shrink-0 text-ink-4" />
                  )}
                  <span className="w-[68px] shrink-0 rounded-lg bg-plum-800 py-1.5 text-center text-sm font-bold text-white">
                    <span className="num">{b.location}</span>
                  </span>
                  {/* On a phone the name, the batch and its date have a line each, and the picture makes room for them */}
                  <span className="max-sm:hidden">
                    <ProductIcon {...pm.get(x.productId)!} size={30} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium leading-5">{pm.get(x.productId)!.name}</span>
                    <span className="block text-2xs leading-4 text-ink-3">
                      <span className="num">{b.lot}</span>
                      <span className="max-sm:hidden"> · </span>
                      <span className="max-sm:block">
                        تنتهي <span className="font-medium text-ink-2">{fmtDate(b.expiryDate)}</span>
                      </span>
                    </span>
                    {days <= 60 && <Badge tone={days <= 30 ? 'bad' : 'warn'}>باقي {arDays(days)}</Badge>}
                  </span>
                  <span className="shrink-0 text-center">
                    <b className="block text-xl leading-6 tabular-nums">{num(x.qty)}</b>
                    <span className="text-2xs text-ink-3">{cartonWord(x.qty)}</span>
                  </span>
                </button>
                {does && (
                  <IconButton label="دفعة أخرى" onClick={() => setSwap(o.lines.find(l => l.productId === x.productId))}>
                    <Replace className="h-4 w-4" />
                  </IconButton>
                )}
              </div>
            );
          })}
          {short.map(({ l, missing }) => (
            <div key={l.productId} className="flex items-center gap-3 rounded-2xl border border-bad/30 bg-bad-bg/60 p-3">
              <div className="min-w-0 flex-1">
                <ProductCell p={pm.get(l.productId)!} size={30} sub={`المطلوب ${arCartons(l.qty)}`} />
              </div>
              <Badge tone="bad">ينقص {arCartons(missing)}</Badge>
            </div>
          ))}
        </div>
        {short.length > 0 && (
          <div className="mt-3 text-xs leading-5 text-ink-3">
            البضاعة لا تكفي الطلب. {o.status === 'picking' ? 'أرجعه للمبيعات' : 'أبلغ المبيعات'} ليقسّموه: الموجود يخرج الآن،
            والباقي بموعد ثانٍ.
          </div>
        )}
        {does && (
          <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex items-center gap-3 border-t border-line bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
            <div className="min-w-0 flex-1">
              <div className="mb-1 text-xs text-ink-2">
                أُخذ {num(got)} من {num(rows.length)}
              </div>
              <Progress value={rows.length ? got / rows.length : 0} tone={all ? 'ok' : 'plum'} />
            </div>
            {got < rows.length && (
              <Button icon={<CheckCheck className="h-4 w-4" />} onClick={() => mark(rows, true)}>
                الكل
              </Button>
            )}
            <Button variant="primary" size="lg" disabled={!all} onClick={finish}>
              تم التجهيز
            </Button>
          </div>
        )}
      </div>
      <PickList o={o} rows={rows} short={short} />
      {swap && (
        <Batches
          o={o}
          line={swap}
          now={rows.filter(x => x.productId === swap.productId)}
          onPick={list => {
            setWork(w => ({ ...w, own: { ...w.own, [swap.productId]: list } }));
            setSwap(undefined);
          }}
          onClose={() => setSwap(undefined)}
        />
      )}
    </>
  );
}

/** A barcode reader types the code and presses Enter: the row is ticked, and something that is not in this order is refused aloud. */
function Scan({ rows, isGot, onHit }: { rows: Picked[]; isGot: (x: Picked) => boolean; onHit: (x: Picked) => void }) {
  const db = useDB(),
    toast = useStore(s => s.toast),
    box = useRef<HTMLInputElement>(null),
    [code, setCode] = useState('');
  const look = () => {
    const c = normalizeDigits(code).trim().toLowerCase();
    if (!c) return;
    const hits = rows.filter(x => {
        const b = batchMap(db).get(x.batchId)!,
          p = productMap(db).get(x.productId)!;
        return [b.lot, b.id, p.id, p.barcode].some(y => y.toLowerCase() === c);
      }),
      next = hits.find(x => !isGot(x));
    if (next) onHit(next);
    else toast(hits.length ? 'هذا الصنف مأخوذ كاملاً' : `${code.trim()} ليس في هذا الطلب`, hits.length ? undefined : 'bad');
    setCode('');
    box.current?.focus();
  };
  return (
    <div className="mb-3 flex items-center gap-2 rounded-2xl border border-line bg-white p-2.5">
      <ScanBarcode className="h-5 w-5 shrink-0 text-ink-3" />
      <Input
        ref={box}
        aria-label="باركود الصنف أو رقم الدفعة"
        placeholder="امسح باركود الكرتونة أو اكتب رقم الدفعة"
        value={code}
        onChange={e => setCode(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && look()}
      />
    </div>
  );
}

/** Another batch than the one that expires first: because it stands in front, or because the first one is not where it should be. */
function Batches({
  o,
  line,
  now,
  onPick,
  onClose,
}: {
  o: SalesOrder;
  line: OrderLine;
  now: Picked[];
  onPick: (list: Picked[]) => void;
  onClose: () => void;
}) {
  const db = useDB(),
    list = pickable(db, o, line.productId),
    [n, setN] = useState<Record<string, number | ''>>(() => Object.fromEntries(now.map(x => [x.batchId, x.qty]))),
    sum = sumBy(list, b => Number(n[b.id] || 0)),
    over = list.some(b => Number(n[b.id] || 0) > freeOf(b)),
    // The first batch with cartons left over while a later one is taken
    skipped = list.find((b, i) => Number(n[b.id] || 0) < freeOf(b) && list.slice(i + 1).some(y => Number(n[y.id] || 0) > 0));
  return (
    <Modal
      open
      onClose={onClose}
      width={520}
      title={productMap(db).get(line.productId)!.name}
      sub={`المطلوب ${arCartons(line.qty)}`}
      footer={
        <>
          <span className={cn('me-auto text-xs', sum === line.qty ? 'text-ok' : 'text-warn')}>
            {sum === line.qty
              ? 'الكمية كاملة'
              : sum < line.qty
                ? `باقي ${arCartons(line.qty - sum)}`
                : `زيادة ${arCartons(sum - line.qty)}`}
          </span>
          <Button onClick={onClose}>رجوع</Button>
          <Button
            variant="primary"
            disabled={sum !== line.qty || over}
            onClick={() =>
              onPick(
                list
                  .filter(b => Number(n[b.id] || 0) > 0)
                  .map(b => ({ productId: line.productId, batchId: b.id, qty: Number(n[b.id]) })),
              )
            }
          >
            اعتماد
          </Button>
        </>
      }
    >
      <div className="divide-y divide-line rounded-xl border border-line">
        {list.map(b => (
          <div key={b.id} className="grid grid-cols-[64px_minmax(0,1fr)_92px] items-center gap-3 px-3 py-2.5">
            <span className="rounded-lg bg-canvas py-1.5 text-center text-xs font-bold">
              <span className="num">{b.location}</span>
            </span>
            <span className="min-w-0 text-xs">
              <span className="num font-medium">{b.lot}</span>
              <span className="block text-2xs text-ink-3">
                تنتهي {fmtDate(b.expiryDate)} · متاح {num(freeOf(b))}
              </span>
            </span>
            <NumberInput
              whole
              most={freeOf(b)}
              className="!h-8"
              aria-label={`كمية الدفعة ${b.lot}`}
              placeholder="0"
              value={n[b.id] ?? ''}
              onValue={v => setN({ ...n, [b.id]: v })}
            />
          </div>
        ))}
      </div>
      {skipped && (
        <div className="mt-3 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
          الدفعة {skipped.lot} تنتهي قبلها وما زال فيها كراتين. خذ منها أولاً إذا كانت على الرف.
        </div>
      )}
    </Modal>
  );
}

/** The same rows on paper, for a warehouse that works with a clipboard. */
function PickList({ o, rows, short }: { o: SalesOrder; rows: Picked[]; short: { l: OrderLine; missing: number }[] }) {
  const db = useDB(),
    bm = batchMap(db),
    pm = productMap(db),
    party = partyOf(db, o);
  return (
    <div className="print-only print-sheet print-goods">
      <PaperHead title="قائمة تجهيز" en="Picking List" />
      <div className="grid grid-cols-2 gap-6 py-4 text-sm">
        <PaperParty name={party?.name ?? '—'} place={party?.place ?? ''} />
        <PaperFacts
          rows={[
            ['رقم الطلب', <span className="num">{o.id}</span>],
            ['موعد التسليم', `${dayName(o.deliveryDate)} ${fmtDate(o.deliveryDate)}`],
            ['المندوب', repMap(db).get(o.repId)?.name],
            ['الطلب', orderBrief(o)],
          ]}
        />
      </div>
      {o.note && <div className="mb-3 rounded-xl border border-line-2 px-3 py-2 text-sm leading-6">ملاحظة: {o.note}</div>}
      <PaperTable words={5} heads={['✓', 'الموقع', 'الصنف', 'رقم الدفعة', 'تاريخ الانتهاء', 'كرتونة']}>
        {rows.map(x => {
          const b = bm.get(x.batchId)!;
          return (
            <tr key={x.batchId} className="border-b border-line">
              <td className="px-2 py-2.5">
                <span className="inline-block h-4 w-4 rounded border border-ink-3" />
              </td>
              <td className="px-2 text-base font-bold">
                <span className="num">{b.location}</span>
              </td>
              <td className="px-2 font-medium">{pm.get(x.productId)!.name}</td>
              <td className="px-2 text-xs">
                <span className="num">{b.lot}</span>
              </td>
              <td className="px-2">{fmtDate(b.expiryDate)}</td>
              <td className="px-2 text-left text-base font-bold tabular-nums">{num(x.qty)}</td>
            </tr>
          );
        })}
        {short.map(({ l, missing }) => (
          <tr key={l.productId} className="border-b border-line">
            <td className="px-2 py-2.5" />
            <td className="px-2" colSpan={4}>
              {pm.get(l.productId)!.name}: ينقص من المستودع
            </td>
            <td className="px-2 text-left font-bold tabular-nums">{num(missing)}</td>
          </tr>
        ))}
      </PaperTable>
      <div className="mt-3 text-sm">
        المجموع <b>{arCartons(cartonsIn(rows))}</b>
      </div>
      <SignLines names={['جهّزها', 'راجعها', 'التاريخ والساعة']} />
    </div>
  );
}
