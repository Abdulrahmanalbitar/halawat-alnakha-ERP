import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Gift, History, Info, Plus, RotateCcw } from 'lucide-react';
import type { OrderLine, Product } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { ProductIcon } from '../../components/brand';
import { CoverHint } from '../../components/orders/parts';
import { Badge, Empty, NotThere, NumberInput, cn } from '../../components/ui';
import { Sheet, sheetGone, useBack, useRep } from '../../components/my/Frame';
import { Act, Block, Chip, ChipRow, Find, Group, Page, Stepper } from '../../components/my/parts';
import { PickDay, PickParty } from '../../components/my/pick';
import { special, offered } from '../../lib/access';
import { arCartons, arItems } from '../../lib/ar';
import { draftFor, keepDraft, lineOf, listPrice, setQty, wantOf, type Want } from '../../lib/basket';
import { PRICE_LIST, shelfRule } from '../../lib/customers';
import { TODAY, addDays, diffDays, fmtDate, rightNow } from '../../lib/dates';
import { dayOf } from '../../lib/day';
import { money, money0 } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { offerLabel, runningOffer, toNextBonus } from '../../lib/offers';
import {
  QUOTE_DAYS,
  canPromise,
  cartonsIn,
  coverFor,
  freeCartons,
  habits,
  isOpen,
  nextDelivery,
  partyOf,
  termsFor,
  totalsOf,
  type Party,
} from '../../lib/salesOrders';
import { custBalances, productMap } from '../../lib/selectors';
import { finds } from '../../lib/words';

/**
 * An order at the customer's counter, or a quote: what he usually takes stands in front, one press adds a carton, and the total is
 * always in view. `?customer=` or `?lead=`, `?visit=` for the visit on which it is taken, `?id=` changes an order, `?quote=` a quote,
 * and `?from=` makes an order out of a quote.
 */
export default function Order() {
  const db = useDB(),
    nav = useNavigate(),
    [params] = useSearchParams(),
    [busy, setBusy] = useState(false),
    get = (k: string) => params.get(k) ?? undefined,
    order = db.orders.find(o => o.id === get('id')),
    quote = db.quotes.find(q => q.id === (get('quote') ?? get('from') ?? order?.quoteId)),
    asQuote = get('kind') === 'quote' || !!get('quote'),
    asked = get('id') ?? get('quote') ?? get('from'),
    source = order ?? (asked ? quote : undefined),
    who: { customerId?: string; leadId?: string } = source ?? { customerId: get('customer'), leadId: get('lead') },
    party = who.customerId || who.leadId ? partyOf(db, who) : undefined,
    title = asQuote ? 'عرض سعر' : 'طلب جديد';
  if (asked && !source)
    return (
      <Page title={title} parent="/my/orders">
        <NotThere title="هذا المستند غير موجود" list="رجوع إلى الطلبات" to="/my/orders" />
      </Page>
    );
  // It has moved on since this page was opened, and not because of what is being saved here
  if (!busy && ((order && order.status !== 'new') || (!order && source && quote!.status !== 'draft' && quote!.status !== 'sent')))
    return <Navigate to={`/my/orders/${source!.id}`} replace />;
  if (!party)
    return (
      <Page title={title} sub="لمن؟" parent="/my">
        <PickParty
          leads={asQuote}
          onPick={x =>
            nav(`/my/order?${asQuote ? 'kind=quote&' : ''}${x.leadId ? `lead=${x.leadId}` : `customer=${x.customerId}`}`, {
              replace: true,
            })
          }
        />
      </Page>
    );
  // An order takes the name of a customer: a lead gets his account first
  if (!asQuote && !party.customer)
    return <Navigate to={`/my/new?lead=${party.id}${quote ? `&quote=${quote.id}` : ''}`} replace />;
  return <Form key={`${asQuote}-${asked}-${party.id}`} {...{ party, asQuote, source, busy, setBusy }} visitId={get('visit')} />;
}

function Form({
  party,
  asQuote,
  source,
  visitId,
  busy,
  setBusy,
}: {
  party: Party;
  asQuote: boolean;
  source?: { id: string; quoteId?: string; lines: OrderLine[]; note?: string; deliveryDate?: string; validTo?: string };
  visitId?: string;
  busy: boolean;
  setBusy: (on: boolean) => void;
}) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    back = useBack(),
    rep = useRep(),
    pm = productMap(db),
    terms = termsFor(party),
    c = party.customer,
    order = db.orders.find(o => o.id === source?.id),
    quote = db.quotes.find(q => q.id === (order ? order.quoteId : source?.id)),
    was = asQuote ? quote : order,
    whose = { kind: asQuote ? ('quote' as const) : ('order' as const), customerId: c?.id, leadId: party.lead?.id };
  // What was interrupted comes back, but never into a document that has its own lines
  const [left, setLeft] = useState(() => (source ? undefined : draftFor(db, rep.id, whose))),
    [wants, setWants] = useState<Want[]>(() => left?.wants ?? source?.lines.map(l => wantOf(db, l)) ?? []),
    [day, setDay] = useState(() => {
      const first = asQuote ? addDays(TODAY, QUOTE_DAYS) : nextDelivery(),
        given = left?.day ?? (asQuote ? was && source?.validTo : order?.deliveryDate);
      return given && given >= TODAY ? given : first;
    }),
    [note, setNote] = useState(left?.note ?? was?.note ?? ''),
    [q, setQ] = useState(''),
    [review, setReview] = useState(false);
  useEffect(() => {
    if (!source) keepDraft(db, rep.id, whose, { wants, day, note, at: rightNow() });
  }, [wants, day, note]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = c ? habits(db, c.id) : undefined,
    usual = (mine?.usual ?? []).filter(id => pm.get(id)?.active),
    onOffer = db.products.filter(p => p.active && runningOffer(db, p.id)),
    kinds = [...new Set(db.products.filter(p => p.active).map(p => p.category))],
    first = usual.length ? 'usual' : 'all',
    [picked, setTab] = useState(wants.length ? 'chosen' : first),
    // The list of what is in the order goes with its last item
    tab = picked === 'chosen' && !wants.length ? first : picked;
  const lines = wants.map(w => lineOf(db, terms, w, asQuote)),
    t = totalsOf(lines),
    chosen = new Map(wants.map((w, i) => [w.productId, { w, line: lines[i] }])),
    wanted = asQuote ? TODAY : day,
    has = finds(q),
    rank = new Map(usual.map((id, i) => [id, i])),
    stock = (p: Product) => canPromise(db, p, { terms, day: wanted, except: order?.id }),
    list = db.products
      .filter(
        p =>
          (p.active || chosen.has(p.id)) &&
          (q
            ? has(`${p.name} ${p.nameEn} ${p.id} ${p.barcode} ${p.category}`)
            : tab === 'usual'
              ? rank.has(p.id)
              : tab === 'offers'
                ? onOffer.includes(p)
                : tab === 'chosen'
                  ? chosen.has(p.id)
                  : tab === 'all' || p.category === tab),
      )
      .map(p => ({ p, s: stock(p) }))
      .sort(
        (a, b) =>
          (rank.get(a.p.id) ?? 1e6) - (rank.get(b.p.id) ?? 1e6) ||
          Number(!a.s.here) - Number(!b.s.here) ||
          a.p.name.localeCompare(b.p.name, 'ar'),
      );
  const bal = c ? (custBalances(db).get(c.id) ?? 0) : 0,
    put = (id: string, qty: number) => setWants(setQty(wants, id, qty)),
    again = () =>
      setWants(
        mine!
          .last!.lines.filter(l => pm.get(l.productId)?.active && l.qty > 0)
          .reduce((all, l) => (all.some(w => w.productId === l.productId) ? all : setQty(all, l.productId, l.qty)), wants),
      );

  // A price below the list can only be asked for: it waits for the one who approves prices
  const low = special(db, { customerId: c?.id, leadId: party.lead?.id, lines }, asQuote || !order ? offered(quote) : order.lines),
    waits = low.length > 0 && !may('sales.approve'),
    stuck = waits && (!asQuote || quote?.status === 'sent');
  // He stands at this customer's, whichever way he came to this page
  const at = dayOf(db, rep).here,
    here = at && c && at.customerId === c.id ? at.id : undefined;
  const save = async () => {
    setBusy(true);
    const words = note.trim() || undefined,
      r = asQuote
        ? await act('quoteSave', {
            quote: {
              id: quote?.id ?? '',
              customerId: c?.id ?? '',
              ...(party.lead && { leadId: party.lead.id }),
              repId: rep.id,
              lines,
              validTo: day,
              note: words,
            },
            send: !waits,
          })
        : await act('orderSave', {
            order: {
              id: order?.id ?? '',
              customerId: c!.id,
              repId: rep.id,
              lines,
              deliveryDate: day,
              note: words,
              quoteId: order ? order.quoteId : quote?.id,
            },
            visitId: visitId ?? here,
          });
    if (!r.ok) return setBusy(false);
    keepDraft(db, rep.id, whose);
    await sheetGone();
    if (was) back(`/my/orders/${r.ref}`);
    else nav(`/my/orders/${r.ref}`, { replace: true, state: { fresh: 'new' } });
  };
  const chip = (id: string, label: string, count?: number) => (
    <Chip key={id} on={!q && tab === id} count={count} onClick={() => (setQ(''), setTab(id))}>
      {label}
    </Chip>
  );
  return (
    <Page
      title={party.name}
      sub={
        <>
          {asQuote ? (quote ? `عرض السعر ${quote.id}` : 'عرض سعر') : order ? `تعديل الطلب ${order.id}` : 'طلب جديد'} · أسعار{' '}
          {PRICE_LIST[terms!.priceList]}
          {bal > 0.5 && ` · عليه ${money0(bal)}`}
        </>
      }
      parent={visitId ? `/my/visits/${visitId}` : '/my'}
      top={
        <>
          <Find value={q} onChange={setQ} placeholder="اسم الصنف أو كوده" />
          <ChipRow>
            {usual.length > 0 && chip('usual', 'المعتاد')}
            {wants.length > 0 && chip('chosen', asQuote ? 'في العرض' : 'في الطلب', wants.length)}
            {chip('all', 'كل الأصناف')}
            {onOffer.length > 0 && chip('offers', 'عليها عرض')}
            {kinds.length > 1 && kinds.map(k => chip(k, k))}
          </ChipRow>
        </>
      }
      footer={
        <Act className="w-full !justify-between !px-5" disabled={!wants.length} onClick={() => setReview(true)}>
          <span className="flex items-center gap-2">
            {wants.length ? 'مراجعة' : 'اختر الأصناف'}
            {wants.length > 0 && <span className="font-normal opacity-75">{arCartons(cartonsIn(lines))}</span>}
          </span>
          <span className="tabular-nums">{money(t.total)} ر.س</span>
        </Act>
      }
    >
      {left && (
        <div className="mb-3 flex items-center gap-3 rounded-2xl bg-info-bg px-4 py-2.5 text-sm leading-6 text-info">
          <span className="flex-1">رجّعنا ما كتبته قبل قليل ولم تسجله</span>
          <button
            className="flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 font-medium"
            onClick={() => (setWants([]), setNote(''), setLeft(undefined))}
          >
            <RotateCcw className="h-4 w-4" />
            ابدأ من جديد
          </button>
        </div>
      )}
      {mine?.last && !source && !wants.length && !q && (
        <button
          onClick={again}
          className="mb-3 flex w-full items-center gap-3 rounded-[20px] bg-plum-50 px-4 py-3 text-right active:bg-plum-100"
        >
          <History className="h-6 w-6 shrink-0 text-plum-700" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-plum-800">كرر آخر طلب</span>
            <span className="block truncate text-[13px] text-ink-2">
              {fmtDate(mine.last.date)} · {arItems(mine.last.lines.length)} · {arCartons(cartonsIn(mine.last.lines))}
            </span>
          </span>
          <Plus className="h-5 w-5 text-plum-700" />
        </button>
      )}
      <div className="space-y-2.5">
        {list.map(({ p, s }) => (
          <Item
            key={p.id}
            p={p}
            s={s}
            price={chosen.get(p.id)?.line.price ?? listPrice(db, terms, p.id)}
            chosen={chosen.get(p.id)}
            last={mine?.last?.lines.find(l => l.productId === p.id)?.qty}
            onQty={n => put(p.id, n)}
          />
        ))}
      </div>
      {!list.length && (
        <Empty
          title={q ? 'لا يوجد صنف بهذا الاسم' : db.products.length ? 'لا توجد أصناف هنا' : 'لا توجد أصناف بعد'}
          sub={q ? 'جرّب جزءاً من الاسم أو الكود' : undefined}
        />
      )}
      {list.length > 0 && <p className="mt-4 text-center text-xs text-ink-3">الأسعار للكرتونة قبل الضريبة</p>}

      {review && (
        <Sheet
          title={asQuote ? 'مراجعة عرض السعر' : 'مراجعة الطلب'}
          sub={party.name}
          onClose={() => setReview(false)}
          footer={
            <Act
              className="w-full"
              busy={busy}
              disabled={!lines.length || stuck || lines.some(l => !(l.price > 0))}
              onClick={save}
            >
              {asQuote
                ? waits
                  ? 'أرسله لموافقة المدير'
                  : quote?.status === 'sent'
                    ? 'احفظ التعديل'
                    : 'احفظ العرض'
                : order
                  ? 'احفظ التعديل'
                  : 'سجّل الطلب'}{' '}
              <span className="font-normal tabular-nums opacity-80">{money(t.total)} ر.س</span>
            </Act>
          }
        >
          <div className="divide-y divide-line">
            {wants.map((w, i) => {
              const p = pm.get(w.productId)!,
                l = lines[i],
                free = freeCartons(db, l),
                usualPrice = listPrice(db, terms, p.id),
                // Agreed for another quantity than this one
                agreed = !asQuote && w.was && l.price > w.was.price + 0.005 ? w.was : undefined;
              return (
                <div key={p.id} className="py-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium leading-6">{p.name}</div>
                      <div className="text-[13px] text-ink-3">
                        <span className="tabular-nums">{money(l.price)}</span> ر.س
                        {free > 0 ? (
                          <span className="text-gold-700"> · ومعها {arCartons(free)} مجاناً</span>
                        ) : (
                          !!l.discPct && <span className="text-gold-700"> · خصم {+l.discPct.toFixed(2)}%</span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-left">
                      <div className="font-semibold tabular-nums">{money(l.qty * l.price * (1 - (l.discPct ?? 0) / 100))}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <Stepper small label={`كمية ${p.name}`} value={w.qty} onValue={n => put(p.id, n)} />
                    {asQuote ? (
                      <label className="flex items-center gap-2 text-[13px] text-ink-3">
                        سعر الكرتونة
                        <NumberInput
                          aria-label={`سعر ${p.name}`}
                          className="!h-10 !w-24 text-center"
                          value={w.price ?? l.price}
                          onValue={v => setWants(wants.map(x => (x === w ? { ...x, price: v === '' ? 0 : v } : x)))}
                        />
                      </label>
                    ) : (
                      <CoverHint cover={coverFor(db, { productId: p.id, qty: l.qty, day, terms, except: order?.id })} day={day} />
                    )}
                  </div>
                  {agreed && (
                    <Badge tone="warn" className="mt-2">
                      السعر المتفق عليه ({money(agreed.price)}) لكمية {arCartons(agreed.qty)}
                    </Badge>
                  )}
                  {low.some(x => x.productId === p.id) && l.price < usualPrice && (
                    <Badge tone={waits ? 'warn' : 'plum'} className="mt-2">
                      أقل من قائمته ({money(usualPrice)})
                    </Badge>
                  )}
                </div>
              );
            })}
          </div>
          <Group className="!mt-2 !px-0">{asQuote ? 'العرض صالح حتى' : 'متى يستلم؟'}</Group>
          {asQuote ? (
            <ChipRow className="!-mx-5 !px-5">
              {[7, 14, 30].map(n => (
                <Chip key={n} on={diffDays(day, TODAY) === n} onClick={() => setDay(addDays(TODAY, n))}>
                  {n === 7 ? 'أسبوع' : n === 14 ? 'أسبوعين' : 'شهر'}
                </Chip>
              ))}
              {![7, 14, 30].includes(diffDays(day, TODAY)) && (
                <Chip on onClick={() => undefined}>
                  {fmtDate(day)}
                </Chip>
              )}
            </ChipRow>
          ) : (
            <PickDay value={day} onChange={setDay} from={1} />
          )}
          <input
            aria-label="ملاحظة"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={asQuote ? 'ملاحظة تظهر للعميل' : 'ملاحظة لمن يجهّز ويوصّل'}
            className="mt-4 h-12 w-full rounded-2xl border border-line-2 px-4 outline-none placeholder:text-ink-4 focus:border-plum-400"
          />
          <div className="mt-4 space-y-1.5 rounded-2xl bg-canvas p-4 text-sm">
            <Sum label="قبل الضريبة" value={money(t.net)} />
            <Sum label="ضريبة القيمة المضافة 15%" value={money(t.vat)} />
            <Sum strong label="الإجمالي" value={`${money(t.total)} ر.س`} />
          </div>
          <Notes party={party} total={t.total} asQuote={asQuote} except={order?.id} waits={waits} stuck={stuck} />
        </Sheet>
      )}
    </Page>
  );
}
const Sum = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className={cn('flex justify-between gap-3', strong ? 'pt-1 text-[17px] font-semibold' : 'text-ink-2')}>
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
);

/** What he should tell the customer now, and not on the day of the delivery. */
function Notes({
  party,
  total,
  asQuote,
  except,
  waits,
  stuck,
}: {
  party: Party;
  total: number;
  asQuote: boolean;
  except?: string;
  waits: boolean;
  stuck: boolean;
}) {
  const db = useDB(),
    c = party.customer,
    credit = !!c && c.creditLimit > 0 && c.status === 'active',
    others = c ? db.orders.filter(o => o.customerId === c.id && o.id !== except && isOpen(o)) : [],
    over = credit ? (custBalances(db).get(c.id) ?? 0) + sumBy(others, o => totalsOf(o.lines).total) + total - c.creditLimit : 0,
    text = waits
      ? !asQuote
        ? 'السعر أقل من قائمة هذا العميل. اعمل له عرض سعر، وبعد موافقة المدير يصير طلباً بنفس السعر.'
        : stuck
          ? 'العرض وصل للعميل، والسعر الجديد أقل من قائمته. يعدّله المدير.'
          : 'السعر أقل من قائمة هذا العميل. يُحفظ العرض ويظهر للمدير، وترسله للعميل بعد موافقته.'
      : asQuote
        ? undefined
        : over > 0.5
          ? `مع هذا الطلب يتجاوز العميل حد الائتمان بـ ${money0(over)} ر.س. يُسجّل الطلب، وعند التسليم يدفع نقداً أو يسدد دفعة.`
          : undefined;
  return (
    <>
      {text && (
        <div className="mt-3 flex items-start gap-2.5 rounded-2xl bg-warn-bg px-4 py-3 text-sm leading-6 text-warn">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          {text}
        </div>
      )}
      {!asQuote && c && !credit && (
        <div className="mt-3 flex items-start gap-2.5 px-1 text-[13px] leading-6 text-ink-3">
          <Info className="mt-1 h-4 w-4 shrink-0" />
          يدفع نقداً عند الاستلام، لأن حسابه بلا حد ائتمان.
        </div>
      )}
      {!!c?.minShelfPct && (
        <div className="mt-2 flex items-start gap-2.5 px-1 text-[13px] leading-6 text-ink-3">
          <Info className="mt-1 h-4 w-4 shrink-0" />
          يشترط في الصلاحية {shelfRule(c.minShelfPct)}.
        </div>
      )}
    </>
  );
}

/** One item of the list. Once it is in the basket, its quantity stands under it with what makes it larger. */
function Item({
  p,
  s,
  price,
  chosen,
  last,
  onQty,
}: {
  p: Product;
  s: ReturnType<typeof canPromise>;
  price: number;
  chosen?: { w: Want; line: OrderLine };
  last?: number;
  onQty: (n: number) => void;
}) {
  const db = useDB(),
    offer = runningOffer(db, p.id),
    n = chosen?.w.qty ?? 0,
    line = chosen?.line,
    free = line ? freeCartons(db, line) : 0,
    step = n && !chosen!.w.was ? toNextBonus(db, p.id, n) : undefined,
    short = !!line && line.qty > s.here;
  return (
    <Block flush className={cn('overflow-hidden', n > 0 && '!border-plum-300 ring-1 ring-plum-200')}>
      <div className="flex items-start gap-3 p-3">
        <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={46} />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-medium leading-6">{p.name}</div>
          <div className="text-[13px] leading-5 text-ink-3">
            <b className="font-semibold tabular-nums text-ink">{money(price)}</b> ر.س{p.pack && ` · ${p.pack}`}
          </div>
          <div className={cn('text-[13px] leading-5', short || !s.here ? (s.road ? 'text-info' : 'text-bad') : 'text-ink-3')}>
            {s.here
              ? `متاح ${arCartons(s.here)}${s.expiry ? `، تنتهي ${fmtDate(s.expiry)}` : ''}`
              : s.old
                ? `${arCartons(s.old)} صلاحيتها لا تكفيه`
                : s.road
                  ? 'غير متوفر الآن'
                  : 'غير متوفر'}
            {(short || !s.here) &&
              s.road > 0 &&
              `، و${arCartons(s.road)} مع الشاحنة${s.eta && s.eta >= TODAY ? ` (${fmtDate(s.eta)})` : ''}`}
          </div>
          {offer && !n && (
            <Badge tone="gold" className="mt-1.5 !text-xs">
              <Gift className="h-3 w-3" />
              {offerLabel(offer)}
            </Badge>
          )}
        </div>
        {n ? (
          <div className="shrink-0 text-left text-[15px] font-semibold tabular-nums">
            {money0(line!.qty * line!.price * (1 - (line!.discPct ?? 0) / 100))}
          </div>
        ) : (
          <button
            aria-label={`أضف ${p.name}`}
            onClick={() => onQty(1)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-plum-50 text-plum-800 active:bg-plum-100"
          >
            <Plus className="h-6 w-6" />
          </button>
        )}
      </div>
      {n > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5">
          <Stepper label={`كمية ${p.name}`} value={n} onValue={onQty} />
          {/* Two beside the number, so that they stay on one line of a phone */}
          {last !== undefined && last !== n && last > 0 ? (
            <Quick onClick={() => onQty(last)}>
              مثل آخر مرة <b className="font-semibold">{last}</b>
            </Quick>
          ) : (
            <Quick onClick={() => onQty(n === 1 ? 10 : n + 10)}>{n === 1 ? '10' : '+10'}</Quick>
          )}
          <Quick onClick={() => onQty(n === 1 ? 5 : n + 5)}>{n === 1 ? '5' : '+5'}</Quick>
          {free > 0 && (
            <span className="flex h-10 items-center gap-1.5 rounded-full bg-gold-50 px-3.5 text-[13px] font-medium text-gold-700">
              <Gift className="h-4 w-4" />
              ومعها {arCartons(free)} مجاناً
            </span>
          )}
          {step && step.missing <= 5 && (
            <button
              onClick={() => onQty(n + step.missing)}
              className="flex h-10 items-center gap-1.5 rounded-full border border-dashed border-gold-400 px-3.5 text-[13px] font-medium text-gold-700 active:bg-gold-50"
            >
              <Gift className="h-4 w-4" />
              أضف {arCartons(step.missing)} ليأخذ {arCartons(step.free)} مجاناً
            </button>
          )}
        </div>
      )}
    </Block>
  );
}
const Quick = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button
    onClick={onClick}
    className="flex h-10 items-center gap-1 rounded-full border border-line-2 px-3.5 text-[13px] font-medium tabular-nums text-ink-2 active:bg-canvas"
  >
    {children}
  </button>
);
