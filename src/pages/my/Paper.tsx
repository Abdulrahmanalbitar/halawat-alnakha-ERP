import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  Banknote,
  CreditCard,
  FileText,
  HandCoins,
  NotebookPen,
  PackageCheck,
  Pencil,
  Plus,
  Receipt,
  ShoppingCart,
  UserPlus,
  UserRound,
} from 'lucide-react';
import type { Quote, SalesOrder } from '../../data/types';
import { invoiceTotals } from '../../data/engine';
import { itemsOf } from '../../data/orderOps';
import { useAct, useDB, useOpens } from '../../data/store';
import { CoverHint, OrderSteps } from '../../components/orders/parts';
import { Badge, NotThere, cn } from '../../components/ui';
import { Chat, Fresh, Lines, Reasons, Track } from '../../components/my/doc';
import { Sheet, useRep } from '../../components/my/Frame';
import { Act, Block, Page, Row, RowIcon } from '../../components/my/parts';
import { arCartons } from '../../lib/ar';
import { TODAY, dayName, diffDays, fmtDate, fmtDateShort, relDays } from '../../lib/dates';
import { taxGaps } from '../../lib/einvoice/paper';
import { money, money0 } from '../../lib/format';
import { isOpenLead } from '../../lib/plan';
import {
  QUOTE_STATE,
  allocate,
  cartonsIn,
  fillText,
  isOpen,
  orderMessage,
  partyOf,
  quoteMessage,
  quoteState,
} from '../../lib/salesOrders';
import { custBalances, customerMap } from '../../lib/selectors';
import { useFresh } from './fresh';

/** An order or a quote of his: how far it is, and the one button that takes it further. */
export default function Paper() {
  const db = useDB(),
    { id } = useParams(),
    order = db.orders.find(o => o.id === id),
    quote = db.quotes.find(q => q.id === id);
  if (order) return <Order key={order.id} o={order} />;
  if (quote) return <Offer key={quote.id} q={quote} />;
  return (
    <Page title="الطلب" parent="/my/orders">
      <NotThere title="هذا المستند غير موجود" list="رجوع إلى الطلبات" to="/my/orders" />
    </Page>
  );
}
const FileButton = ({ to }: { to: string }) => {
  const nav = useNavigate();
  return (
    <button
      aria-label="ملف العميل"
      onClick={() => nav(to)}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-plum-800 shadow-card active:bg-plum-50"
    >
      <UserRound className="h-5 w-5" />
    </button>
  );
};
const Note = ({ children }: { children: ReactNode }) => (
  <div className="mt-3 flex items-start gap-2.5 rounded-[20px] bg-gold-50 px-4 py-3 text-sm leading-6 text-gold-700">
    <NotebookPen className="mt-0.5 h-5 w-5 shrink-0" />
    {children}
  </div>
);
const Warn = ({ children, bad }: { children: ReactNode; bad?: boolean }) => (
  <div
    className={cn(
      'mt-3 flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm leading-6',
      bad ? 'bg-bad-bg text-bad' : 'bg-warn-bg text-warn',
    )}
  >
    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
    <span className="min-w-0">{children}</span>
  </div>
);

// ---------- an order ----------
const STAGES = ['سُجّل', 'التجهيز', 'جاهز', 'سُلّم'],
  AT = { new: 0, picking: 1, ready: 2, delivered: 3, cancelled: 0 };
function Order({ o }: { o: SalesOrder }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    opens = useOpens(),
    rep = useRep(),
    fresh = useFresh(),
    [sheet, setSheet] = useState<'deliver' | 'cancel'>(),
    [handed, setHanded] = useState(false),
    party = partyOf(db, o),
    covers = allocate(db).covers.get(o.id),
    fill = fillText(db, o),
    open = isOpen(o),
    back = o.status === 'new' ? o.steps?.at(-1) : undefined,
    inv = db.invoices.find(i => i.id === o.invoiceId),
    left = party?.customer ? (custBalances(db).get(party.id) ?? 0) : 0,
    links = [
      o.quoteId && { label: 'من عرض السعر', id: o.quoteId, to: `/my/orders/${o.quoteId}` },
      o.restOf && { label: 'باقي الطلب', id: o.restOf, to: `/my/orders/${o.restOf}` },
      ...db.orders.filter(x => x.restOf === o.id).map(x => ({ label: 'الباقي بالطلب', id: x.id, to: `/my/orders/${x.id}` })),
    ].filter(x => !!x);
  return (
    <Page
      title={party?.name ?? 'الطلب'}
      sub={
        <>
          الطلب <span className="num">{o.id}</span>
        </>
      }
      parent="/my/orders"
      action={party && <FileButton to={`/my/customers/${o.customerId}`} />}
      footer={
        o.status === 'cancelled' ? undefined : (
          <div className="flex gap-2">
            {o.status === 'ready' && fill?.tone === 'ok' && (
              <Act
                op="orderPost"
                look="ok"
                className="flex-1"
                icon={<PackageCheck className="h-5 w-5" />}
                onClick={() => setSheet('deliver')}
              >
                سلّمته للعميل
              </Act>
            )}
            {inv && opens(`/sales/invoices/${inv.id}`) && (
              <Act className="flex-1" icon={<Receipt className="h-5 w-5" />} onClick={() => nav(`/sales/invoices/${inv.id}`)}>
                الفاتورة
              </Act>
            )}
            {o.status === 'new' && (
              <Act
                op="orderSave"
                look="soft"
                className="flex-1"
                icon={<Pencil className="h-[18px] w-[18px]" />}
                onClick={() => nav(`/my/order?id=${o.id}`)}
              >
                تعديل
              </Act>
            )}
            {open ? (
              <Chat
                phone={party?.phone}
                text={orderMessage(db, o)}
                look={o.status === 'ready' ? 'soft' : 'main'}
                className={o.status === 'ready' ? '' : 'flex-1'}
              >
                {o.status === 'ready' ? 'واتساب' : 'أرسله للعميل'}
              </Chat>
            ) : (
              left > 0.5 && (
                <Act
                  op="repCollect"
                  look="ok"
                  className="flex-1"
                  icon={<HandCoins className="h-5 w-5" />}
                  onClick={() => nav(`/my/collect?customer=${o.customerId}`)}
                >
                  تحصيل
                </Act>
              )
            )}
          </div>
        )
      }
    >
      {handed && inv ? (
        <Fresh
          title="تم التسليم"
          sub={
            <>
              الفاتورة <span className="num">{inv.id}</span>
              {inv.payment === 'cash' && `، ومعك ${money(inv.total)} ر.س نقداً`}
            </>
          }
        />
      ) : (
        fresh &&
        o.status === 'new' && (
          <Fresh
            title="تم تسجيل الطلب"
            sub={`وصل المستودع ليجهّزه، والتسليم ${dayName(o.deliveryDate)} ${fmtDateShort(o.deliveryDate)}`}
          />
        )
      )}
      <Block>
        {o.status === 'cancelled' ? (
          <div className="flex items-center gap-3">
            <RowIcon tone="neutral">
              <Ban />
            </RowIcon>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold">أُلغي الطلب</div>
              <div className="text-[13px] leading-5 text-ink-3">{o.steps?.findLast(s => s.what === 'cancelled')?.note}</div>
            </div>
          </div>
        ) : (
          <>
            <Track steps={STAGES} at={AT[o.status]} />
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              {open ? (
                <>
                  <span className="text-ink-2">
                    التسليم {dayName(o.deliveryDate)} {fmtDateShort(o.deliveryDate)}
                    {o.deliveryDate < TODAY && <span className="font-semibold text-bad"> (متأخر)</span>}
                  </span>
                  {fill && (
                    <Badge tone={fill.tone} className="!text-xs">
                      {fill.text}
                    </Badge>
                  )}
                </>
              ) : (
                <span className="text-ink-2">
                  {inv && (
                    <>
                      الفاتورة <span className="num">{inv.id}</span>، {fmtDate(inv.date)}
                    </>
                  )}
                </span>
              )}
            </div>
          </>
        )}
        {back?.what === 'back' && (
          <Warn>
            <b className="font-semibold">أرجعه المستودع:</b> {back.note}
          </Warn>
        )}
        {fill?.tone === 'bad' && o.status === 'ready' && (
          <Warn bad>دفعة من كراتينه توقفت. لا يخرج الطلب قبل أن يبدّلها المستودع.</Warn>
        )}
      </Block>
      {o.note && <Note>{o.note}</Note>}
      <Lines lines={o.lines} hint={covers && open ? (_, i) => <CoverHint cover={covers[i]} day={o.deliveryDate} /> : undefined} />
      {links.length > 0 && (
        <Block flush className="mt-3 divide-y divide-line overflow-hidden">
          {links.map(x => (
            <Row key={x.id} title={x.label} end={<span className="num text-sm">{x.id}</span>} onClick={() => nav(x.to)} />
          ))}
        </Block>
      )}
      {!!o.steps?.length && (
        <Block className="mt-3" title="مسار الطلب">
          <OrderSteps o={o} />
        </Block>
      )}
      {open && (
        <Act
          op="orderCancel"
          look="bad"
          className="mt-4 w-full !border-0 !bg-transparent"
          icon={<Ban className="h-[18px] w-[18px]" />}
          onClick={() => setSheet('cancel')}
        >
          إلغاء الطلب
        </Act>
      )}
      {!open && (
        <Act
          op="orderSave"
          look="plain"
          className="mt-4 w-full"
          icon={<Plus className="h-5 w-5 text-plum-700" />}
          onClick={() => nav(`/my/order?customer=${o.customerId}`)}
        >
          طلب جديد لهذا العميل
        </Act>
      )}
      {sheet === 'deliver' && (
        <Deliver
          o={o}
          mine={o.repId === rep.id}
          onDone={() => {
            setHanded(true);
            setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet === 'cancel' && (
        <Reasons
          title="إلغاء الطلب؟"
          sub={o.status === 'ready' ? 'كراتينه المحجوزة ترجع للبيع' : 'يبقى في السجل مع سبب إلغائه'}
          reasons={['العميل ألغى الطلب', 'البضاعة غير متوفرة', 'لم نتفق على الدفع', 'سُجّل بالخطأ']}
          yes="إلغاء الطلب"
          onYes={async reason => {
            if ((await act('orderCancel', { id: o.id, reason })).ok) setSheet(undefined);
          }}
          onClose={() => setSheet(undefined)}
        />
      )}
    </Page>
  );
}

/** The goods change hands: how he pays, and the invoice for exactly the cartons that were prepared. */
function Deliver({ o, mine, onDone, onClose }: { o: SalesOrder; mine: boolean; onDone: () => void; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    c = customerMap(db).get(o.customerId)!,
    t = invoiceTotals(itemsOf(o)),
    lends = c.creditLimit > 0 && c.status === 'active',
    left = c.creditLimit - (custBalances(db).get(c.id) ?? 0),
    fits = lends && t.total <= left + 0.5,
    ways = [
      ...(fits
        ? [{ id: 'credit', label: 'على الحساب', sub: `يبقى من حده ${money0(left - t.total)} ر.س`, icon: <NotebookPen /> }]
        : []),
      ...(mine ? [{ id: 'cash', label: 'نقداً', sub: 'تستلمه أنت، ويبقى معك حتى تسلّمه للصندوق', icon: <Banknote /> }] : []),
      { id: 'mada', label: 'مدى', sub: 'على جهاز الشركة', icon: <CreditCard /> },
    ],
    gaps = taxGaps(db, c),
    [pay, setPay] = useState(fits ? 'credit' : ''),
    [busy, setBusy] = useState(false);
  return (
    <Sheet
      title="كيف يدفع العميل؟"
      sub={c.name}
      onClose={onClose}
      footer={
        <Act
          look="ok"
          className="w-full"
          disabled={!pay || gaps.length > 0}
          busy={busy}
          onClick={async () => {
            setBusy(true);
            const r = await act('orderPost', { id: o.id, payment: pay, channel: pay === 'cash' ? 'van' : 'warehouse' });
            setBusy(false);
            if (r.ok) onDone();
          }}
        >
          سلّمته، أصدر الفاتورة
        </Act>
      }
    >
      <div className="flex items-center justify-between rounded-2xl bg-canvas px-4 py-3">
        <span className="text-sm text-ink-2">{arCartons(cartonsIn(o.picks ?? []))}</span>
        <span className="text-lg font-semibold tabular-nums">{money(t.total)} ر.س</span>
      </div>
      <div className="mt-3 space-y-2">
        {ways.map(w => (
          <button
            key={w.id}
            aria-pressed={pay === w.id}
            onClick={() => setPay(w.id)}
            className={cn(
              'flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-right',
              pay === w.id ? 'border-plum-700 bg-plum-50 ring-1 ring-plum-700' : 'border-line-2 active:bg-canvas',
            )}
          >
            <RowIcon>{w.icon}</RowIcon>
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold">{w.label}</span>
              <span className="block text-[13px] leading-5 text-ink-3">{w.sub}</span>
            </span>
          </button>
        ))}
      </div>
      {lends && !fits && (
        <Warn>المتبقي من حد الائتمان {money0(Math.max(0, left))} ر.س فقط. حصّل دفعة منه أولاً، أو يدفع هذه الفاتورة.</Warn>
      )}
      {!lends && c.creditLimit > 0 && <Warn>البيع الآجل غير مفتوح لهذا العميل الآن، فيدفع عند التسليم.</Warn>}
      {gaps.length > 0 && <Warn bad>لا تصدر فاتورته الضريبية قبل أن يكمل المكتب بطاقته. ينقصها: {gaps.join('، ')}.</Warn>}
    </Sheet>
  );
}

// ---------- a quote ----------
function Offer({ q }: { q: Quote }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    fresh = useFresh(),
    [close, setClose] = useState(false),
    [busy, setBusy] = useState(false),
    party = partyOf(db, q),
    state = quoteState(db, q),
    going = q.status === 'draft' || q.status === 'sent',
    // A lead who has an account by now gets his order, and no second quote under his old name
    editable = going && (!q.leadId || (party?.lead ? isOpenLead(party.lead) : false)),
    days = diffDays(q.validTo, TODAY),
    text = {
      draft: 'مسودة. أرسله للعميل ليثبت له السعر.',
      approval: 'فيه سعر أقل من قائمة هذا العميل، فينتظر موافقة المدير. بعدها ترسله من هنا.',
      sent: `السعر ثابت للعميل حتى ${dayName(q.validTo)} ${fmtDate(q.validTo)}${days <= 3 ? `، أي ${relDays(days)}` : ''}.`,
      expired: 'انتهت مدة العرض. جدّده إذا كان العميل ما زال مهتماً.',
      accepted: 'وافق العميل وصار العرض طلباً.',
      refused: q.reason ?? 'لم يتم.',
    }[state];
  const release = async () => {
    setBusy(true);
    const { id, customerId, leadId, repId, lines, validTo, note } = q;
    await act('quoteSave', { quote: { id, customerId, leadId, repId, lines, validTo, note }, send: true });
    setBusy(false);
  };
  return (
    <Page
      title={party?.name ?? 'عرض السعر'}
      sub={
        <>
          عرض السعر <span className="num">{q.id}</span>
        </>
      }
      parent="/my/orders?tab=quotes"
      action={party && <FileButton to={party.lead ? `/my/leads/${party.id}` : `/my/customers/${party.id}`} />}
      footer={
        state === 'sent' ? (
          <div className="flex gap-2">
            <Act
              op={party?.customer ? 'orderSave' : 'leadConvert'}
              className="flex-1"
              icon={party?.customer ? <ShoppingCart className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
              onClick={() => nav(party?.customer ? `/my/order?from=${q.id}` : `/my/new?lead=${q.leadId}&quote=${q.id}`)}
            >
              {party?.customer ? 'وافق، حوّله لطلب' : 'وافق، افتح له حساباً'}
            </Act>
            <Chat phone={party?.phone} text={quoteMessage(db, q)} />
          </div>
        ) : state === 'draft' && editable ? (
          <Act op="quoteSave" className="w-full" busy={busy} onClick={release}>
            اعتمده وأرسله للعميل
          </Act>
        ) : state === 'expired' && editable ? (
          <Act op="quoteSave" className="w-full" onClick={() => nav(`/my/order?quote=${q.id}`)}>
            جدّد العرض
          </Act>
        ) : q.orderId ? (
          <Act className="w-full" icon={<ShoppingCart className="h-5 w-5" />} onClick={() => nav(`/my/orders/${q.orderId}`)}>
            افتح الطلب <span className="num">{q.orderId}</span>
          </Act>
        ) : undefined
      }
    >
      {fresh && going && (
        <Fresh
          title={state === 'approval' ? 'وصل العرض للمدير' : 'عرض السعر جاهز'}
          sub={state === 'approval' ? 'يظهر عنده ليوافق على السعر' : 'أرسله للعميل بالواتساب'}
        />
      )}
      <Block>
        <div className="flex items-start gap-3">
          <RowIcon tone="ai">
            <FileText />
          </RowIcon>
          <div className="min-w-0 flex-1">
            <Badge tone={QUOTE_STATE[state].tone} dot className="!text-xs">
              {QUOTE_STATE[state].label}
            </Badge>
            <p className="mt-1.5 text-sm leading-6 text-ink-2">{text}</p>
          </div>
        </div>
      </Block>
      {q.note && <Note>{q.note}</Note>}
      <Lines lines={q.lines} />
      <div className="mt-4 flex gap-2">
        {editable && state !== 'expired' && (
          <Act
            op="quoteSave"
            look="plain"
            className="flex-1"
            icon={<Pencil className="h-[18px] w-[18px] text-ink-3" />}
            onClick={() => nav(`/my/order?quote=${q.id}`)}
          >
            تعديل
          </Act>
        )}
        {going && (
          <Act
            op="quoteClose"
            look="bad"
            className="flex-1"
            icon={<Ban className="h-[18px] w-[18px]" />}
            onClick={() => setClose(true)}
          >
            لم يتم
          </Act>
        )}
      </div>
      {close && (
        <Reasons
          title="لماذا لم يتم؟"
          sub="السبب يظهر في تقارير المبيعات، فاختر الأقرب للحقيقة"
          reasons={['السعر أعلى من غيرنا', 'لا يحتاج البضاعة الآن', 'لم يرد على العرض', 'الصنف غير متوفر', 'شروط الدفع']}
          yes="إغلاق العرض"
          onYes={async reason => {
            if ((await act('quoteClose', { id: q.id, reason })).ok) setClose(false);
          }}
          onClose={() => setClose(false)}
        />
      )}
    </Page>
  );
}
