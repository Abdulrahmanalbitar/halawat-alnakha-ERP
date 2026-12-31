import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  Ban,
  FileText,
  MessageCircle,
  PackageCheck,
  PackageOpen,
  Pencil,
  Printer,
  Scissors,
  ShoppingCart,
  Undo2,
} from 'lucide-react';
import type { SalesOrder } from '../../data/types';
import { useDB, useMay, useOpens } from '../../data/store';
import { Badge, Button, Card, CardHeader, IconButton, KV, NotThere, PageHeader, PageLink, Segmented } from '../../components/ui';
import { SendText } from '../../components/common';
import { BackOrder, CancelOrder, PostOrder, SplitOrder } from '../../components/orders/dialogs';
import { OrderEditor } from '../../components/orders/OrderEditor';
import { DeliveryNote, SalesPaper } from '../../components/orders/papers';
import { CoverHint, DueDate, OrderBadge, OrderSteps, arrival } from '../../components/orders/parts';
import { arCartons, arItems } from '../../lib/ar';
import { shelfRule } from '../../lib/customers';
import { TODAY, dayName, fmtDate, fmtDateShort } from '../../lib/dates';
import { printPage } from '../../lib/export';
import { money, money0, num } from '../../lib/format';
import { allocate, fillOf, isOpen, orderMessage, partyOf, stoppedPicks } from '../../lib/salesOrders';
import { batchMap, custBalances, productMap, repMap } from '../../lib/selectors';

export default function OrderDetail() {
  const { id } = useParams(),
    o = useDB().orders.find(x => x.id === id);
  if (!o)
    return (
      <NotThere
        title="الطلب غير موجود"
        sub="تأكد من الرقم أو ابحث عنه في القائمة"
        list="كل الطلبات"
        to="/sales/orders?tab=list"
      />
    );
  // Another order starts with its own paper and no open window
  return <Order key={o.id} o={o} />;
}

type Dialog = 'edit' | 'cancel' | 'split' | 'post' | 'send' | 'back';
function Order({ o }: { o: SalesOrder }) {
  const db = useDB(),
    may = useMay(),
    nav = useNavigate(),
    [dialog, setDialog] = useState<Dialog>(),
    [paper, setPaper] = useState<'order' | 'note'>('order');
  const party = partyOf(db, o),
    rep = repMap(db).get(o.repId)?.name,
    inv = db.invoices.find(i => i.id === o.invoiceId),
    covers = allocate(db).covers.get(o.id),
    open = isOpen(o),
    // The invoice may name other batches than the order did: what it says is what left
    gone = inv?.lines.map(l => ({ productId: l.productId, batchId: l.batchId, qty: l.qty })) ?? o.picks,
    note = paper === 'note' && !!gone?.length && o.status !== 'cancelled',
    close = () => setDialog(undefined);
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الطلبات']}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/sales/orders')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{o.id}</span>
            <OrderBadge o={o} />
            {open && <DueDate o={o} className="text-xs font-normal" />}
          </span>
        }
        actions={
          <>
            {open && (
              <Button op="orderCancel" variant="danger" icon={<Ban className="h-4 w-4" />} onClick={() => setDialog('cancel')}>
                إلغاء الطلب
              </Button>
            )}
            {o.status === 'new' && (
              <Button op="orderSave" icon={<Pencil className="h-4 w-4" />} onClick={() => setDialog('edit')}>
                تعديل
              </Button>
            )}
            {open && (
              <Button icon={<MessageCircle className="h-4 w-4" />} onClick={() => setDialog('send')}>
                إرسال للعميل
              </Button>
            )}
            <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
              طباعة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        {/* On a phone the next step comes first, and the paper after it */}
        <div className="no-print space-y-4 xl:order-last">
          <Next o={o} open={setDialog} />
          <Goods o={o} />
          {party && <Buyer o={o} />}
          <Papers o={o} />
          {!!o.steps?.length && (
            <Card>
              <CardHeader title="مسار الطلب" />
              <OrderSteps o={o} />
            </Card>
          )}
        </div>
        <div className="min-w-0">
          {!!gone?.length && o.status !== 'cancelled' && (
            <div className="no-print mb-3">
              <Segmented
                value={paper}
                onChange={setPaper}
                items={[
                  { value: 'order', label: 'تأكيد الطلب' },
                  { value: 'note', label: 'سند التسليم' },
                ]}
              />
            </div>
          )}
          {note ? (
            <DeliveryNote
              party={party}
              lines={gone!}
              note={o.note}
              facts={[
                ['رقم الطلب', <span className="num">{o.id}</span>],
                ['رقم الفاتورة', inv && <span className="num">{inv.id}</span>],
                ['التاريخ', fmtDate(inv?.date ?? (o.deliveryDate > TODAY ? o.deliveryDate : TODAY))],
                ['المندوب', rep],
              ]}
            />
          ) : (
            <SalesPaper
              title="تأكيد طلب"
              en="Order Confirmation"
              party={party}
              lines={o.lines}
              facts={[
                ['رقم الطلب', <span className="num">{o.id}</span>],
                ['التاريخ', fmtDate(o.date)],
                ['موعد التسليم', `${dayName(o.deliveryDate)} ${fmtDate(o.deliveryDate)}`],
                ['المندوب', rep],
              ]}
              small="هذا تأكيد طلب وليس فاتورة ضريبية. تصدر الفاتورة مع البضاعة عند خروجها من المستودع."
              hint={covers && ((_, i) => <CoverHint cover={covers[i]} day={o.deliveryDate} />)}
            />
          )}
          {o.note && !note && (
            <Card className="no-print mt-3 text-sm leading-6">
              <span className="text-xs text-ink-3">ملاحظة لمن يجهّز ويوصّل، ولا تظهر في تأكيد الطلب: </span>
              {o.note}
            </Card>
          )}
        </div>
      </div>
      {dialog === 'edit' && <OrderEditor kind="order" order={o} onClose={close} />}
      {dialog === 'cancel' && <CancelOrder o={o} onClose={close} />}
      {dialog === 'back' && <BackOrder o={o} onClose={close} />}
      {dialog === 'split' && <SplitOrder o={o} onClose={close} />}
      {dialog === 'post' && may('orderPost') && <PostOrder o={o} onClose={close} />}
      {dialog === 'send' && (
        <SendText title="رسالة للعميل" sub={party?.name} phone={party?.phone} text={orderMessage(db, o)} onClose={close} />
      )}
    </div>
  );
}

/** What has to happen now for the goods to reach the customer, and the button for it. */
function Next({ o, open }: { o: SalesOrder; open: (d: Dialog) => void }) {
  const db = useDB(),
    nav = useNavigate(),
    may = useMay(),
    opens = useOpens(),
    f = fillOf(db, o),
    prepares = may('orderPick') && opens('/inventory/picking'),
    toPick = (
      <Button
        variant={f?.state === 'here' ? 'primary' : 'outline'}
        icon={<PackageOpen className="h-4 w-4" />}
        onClick={() => nav(`/inventory/picking/${o.id}`)}
      >
        {o.status === 'new' ? 'تجهيز الطلب' : 'متابعة التجهيز'}
      </Button>
    );
  if (!f) {
    if (o.status !== 'cancelled') return null;
    const s = o.steps?.findLast(x => x.what === 'cancelled');
    return (
      <Card>
        <CardHeader title="أُلغي الطلب" sub={s && `${fmtDateShort(s.at.slice(0, 10))} · ${s.by}`} />
        {s?.note && <div className="text-sm leading-6 text-ink-2">{s.note}</div>}
      </Card>
    );
  }
  const coming = f.all - f.here - f.missing,
    text: Record<typeof f.state, ReactNode> = {
      held: 'جُهّز الطلب وكراتينه محجوزة باسم العميل. أصدر الفاتورة عندما تخرج البضاعة، أو اطبع سند التسليم مع السائق.',
      stopped: 'دفعة من الدفعات المجهزة لم تعد صالحة للتسليم لهذا العميل. أرجع الطلب ليُجهّز من دفعة أخرى.',
      here: prepares ? 'كل البضاعة في المستودع.' : 'كل البضاعة في المستودع، والطلب عند أمين المستودع ليجهّزه.',
      road: (
        <>
          {f.here > 0 ? `${arCartons(f.here)} في المستودع، و` : ''}
          {arCartons(f.all - f.here)} مع الشاحنة، {arrival(f.arrives!)}.{f.late && ' هذا بعد موعد التسليم المكتوب.'}
        </>
      ),
      short: (
        <>
          ينقص <b className="text-bad">{arCartons(f.missing)}</b> ليست في المستودع ولا مع شاحنة قادمة.
          {f.here > 0 && ` الموجود ${arCartons(f.here)}.`}
          {coming > 0 && ` ومع الشاحنات القادمة ${arCartons(coming)}.`}
        </>
      ),
    },
    part = o.status === 'new' && (f.state === 'road' || f.state === 'short') && f.here > 0;
  return (
    <Card className="border-plum-200 bg-plum-50/40">
      <div className="text-2xs font-semibold text-plum-700">الخطوة التالية</div>
      <div className="mt-1 text-sm leading-6">{text[f.state]}</div>
      <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
        {f.state === 'held' && (
          <Button op="orderPost" variant="primary" icon={<FileText className="h-4 w-4" />} onClick={() => open('post')}>
            إصدار الفاتورة
          </Button>
        )}
        {f.state === 'stopped' && (
          <Button op="orderBack" variant="primary" icon={<Undo2 className="h-4 w-4" />} onClick={() => open('back')}>
            إرجاع للتجهيز
          </Button>
        )}
        {f.state === 'here' && prepares && toPick}
        {part && (
          <Button op="orderSplit" variant="primary" icon={<Scissors className="h-4 w-4" />} onClick={() => open('split')}>
            تسليم الموجود وتأجيل الباقي
          </Button>
        )}
        {f.state === 'short' && opens('/purchasing/orders') && (
          <Button op="poAdd" icon={<ShoppingCart className="h-4 w-4" />} onClick={() => nav('/purchasing/orders?new=1')}>
            أمر شراء
          </Button>
        )}
        {(o.status === 'picking' || o.status === 'ready') && f.state !== 'stopped' && (
          <Button op="orderBack" icon={<Undo2 className="h-4 w-4" />} onClick={() => open('back')}>
            إرجاع للتعديل
          </Button>
        )}
      </div>
    </Card>
  );
}

/** The cartons that stand aside: which batch, from which shelf, and until when they are good. */
function Goods({ o }: { o: SalesOrder }) {
  const db = useDB(),
    bm = batchMap(db),
    pm = productMap(db);
  if (o.status !== 'ready' || !o.picks?.length) return null;
  const stopped = new Set(stoppedPicks(db, o).map(x => x.batchId));
  return (
    <Card>
      <CardHeader icon={<PackageCheck className="h-4 w-4" />} title="الكراتين المحجوزة" sub={arItems(o.lines.length)} />
      <div className="divide-y divide-line">
        {o.picks.map(x => {
          const b = bm.get(x.batchId);
          return (
            <div key={x.batchId} className="flex items-center justify-between gap-3 py-2 text-xs">
              <span className="min-w-0">
                <span className="block truncate font-medium">{pm.get(x.productId)?.name}</span>
                <span className="block text-2xs text-ink-3">
                  <span className="num">{b?.lot}</span> · تنتهي {fmtDate(b?.expiryDate)}
                </span>
                {stopped.has(x.batchId) && <Badge tone="bad">لا تُسلّم لهذا العميل</Badge>}
              </span>
              <span className="shrink-0 text-left">
                <b className="block tabular-nums">{num(x.qty)}</b>
                <span className="num text-2xs text-ink-3">{b?.location}</span>
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Buyer({ o }: { o: SalesOrder }) {
  const db = useDB(),
    p = partyOf(db, o)!,
    c = p.customer,
    bal = custBalances(db).get(p.id) ?? 0;
  return (
    <Card>
      <CardHeader
        title={
          <PageLink to={p.to} look="hover:underline">
            {p.name}
          </PageLink>
        }
        sub={p.place}
      />
      <div className="divide-y divide-line">
        {p.contact && <KV k="المسؤول" v={p.contact} />}
        {p.phone && <KV k="الجوال" v={<span className="num">{p.phone}</span>} />}
        {c && <KV k="عليه الآن" v={`${money(bal)} ر.س`} />}
        {c && (
          <KV k="حد الائتمان" v={c.creditLimit > 0 && c.status === 'active' ? `${money0(c.creditLimit)} ر.س` : 'يشتري نقداً'} />
        )}
        {!!c?.minShelfPct && <KV k="شرط الصلاحية" v={shelfRule(c.minShelfPct)} />}
      </div>
    </Card>
  );
}

/** Where the order came from and what came out of it. */
function Papers({ o }: { o: SalesOrder }) {
  const db = useDB(),
    rest = db.orders.filter(x => x.restOf === o.id),
    rows: [string, string, string][] = [
      ...(o.quoteId ? [['عرض السعر', o.quoteId, `/sales/quotes/${o.quoteId}`] as [string, string, string]] : []),
      ...(o.restOf ? [['باقي الطلب', o.restOf, `/sales/orders/${o.restOf}`] as [string, string, string]] : []),
      ...rest.map((x): [string, string, string] => ['الباقي بالطلب', x.id, `/sales/orders/${x.id}`]),
      ...(o.invoiceId ? [['الفاتورة', o.invoiceId, `/sales/invoices/${o.invoiceId}`] as [string, string, string]] : []),
    ];
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader title="أوراق مرتبطة" />
      <div className="divide-y divide-line">
        {rows.map(([k, id, to]) => (
          <KV
            key={id}
            k={k}
            v={
              <PageLink to={to} className="num font-semibold">
                {id}
              </PageLink>
            }
          />
        ))}
      </div>
    </Card>
  );
}
