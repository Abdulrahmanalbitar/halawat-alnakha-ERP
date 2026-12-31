import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, History, Info, Trash2 } from 'lucide-react';
import type { OrderLine, Quote, SalesOrder } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Badge, Button, Field, IconButton, Input, Modal, NumberInput, Select, Textarea } from '../ui';
import { ProductCell } from '../common';
import { offered, special } from '../../lib/access';
import { arCartons, arCount, arItems } from '../../lib/ar';
import { PRICE_LIST, customerLabel, priceFor, shelfRule } from '../../lib/customers';
import { TODAY, addDays, dayName, fmtDateShort } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { bestOffer, offerLabel, runningOffer, toNextBonus, type OfferLine } from '../../lib/offers';
import { isOpenLead } from '../../lib/plan';
import {
  QUOTE_DAYS,
  buyers,
  cartonsIn,
  coverFor,
  freeCartons,
  habits,
  isOpen,
  nextDelivery,
  partyOf,
  termsFor,
  totalsOf,
} from '../../lib/salesOrders';
import { custBalances, productMap } from '../../lib/selectors';
import { AddItem } from './AddItem';
import { CoverHint } from './parts';

interface L {
  productId: string;
  /** Cartons the customer pays for; free ones come from the offer. */
  qty: number | '';
  price: number | '';
  /** null follows the running offers, a number is the seller's own discount. */
  disc: number | '' | null;
  /** The line as it was agreed before. While nobody changes it, it keeps its terms, whatever offers run today. */
  was?: OrderLine;
}
export interface OrderInput {
  kind: 'quote' | 'order';
  /** The quote to change, or the one that becomes an order. */
  quote?: Quote;
  /** The order to change. */
  order?: SalesOrder;
  customerId?: string;
  leadId?: string;
  /** The visit on which the order is taken. */
  visitId?: string;
}

/** One form for a quote and for an order: who, what, at which price, and whether the goods are there. */
export function OrderEditor({ kind, quote, order, visitId, onClose, ...given }: OrderInput & { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    may = useMay(),
    pricing = may('sales.approve'),
    pm = productMap(db),
    asQuote = kind === 'quote',
    old = asQuote ? quote : order,
    source = order ?? quote;
  const free = (l: OrderLine) => freeCartons(db, l),
    ownDisc = (l: OrderLine) => (l.promoId || !l.discPct ? null : l.discPct);
  const [who, setWho] = useState(() => {
      // A lead that became a customer meanwhile is written under the account
      const lead = source ? quote?.leadId : given.leadId,
        c = (source ?? given).customerId || partyOf(db, { leadId: lead })?.customer?.id;
      return c ? `c:${c}` : lead ? `l:${lead}` : '';
    }),
    [lines, setLines] = useState<L[]>(() =>
      (source?.lines ?? []).map(l => ({
        productId: l.productId,
        qty: l.qty - free(l),
        price: l.price,
        disc: ownDisc(l),
        was: l,
      })),
    ),
    [day, setDay] = useState(order?.deliveryDate ?? nextDelivery()),
    [validTo, setValidTo] = useState(asQuote && quote && quote.validTo >= TODAY ? quote.validTo : addDays(TODAY, QUOTE_DAYS)),
    [rep, setRep] = useState(source?.repId),
    [note, setNote] = useState(old?.note ?? ''),
    sheet = useRef<HTMLDivElement>(null);
  const customerId = who.startsWith('c:') ? who.slice(2) : '',
    leadId = who.startsWith('l:') ? who.slice(2) : undefined,
    party = partyOf(db, { customerId, leadId }),
    c = party?.customer,
    terms = termsFor(party),
    // An order from a quote is for the customer of that quote
    fixed = !!source || !!given.customerId || !!given.leadId,
    repId = rep ?? c?.repId ?? party?.lead?.repId ?? '',
    wanted = asQuote ? TODAY : day;
  const list = (id: string) => priceFor(pm.get(id), terms);
  /** Another customer can have another price list: prices the seller did not touch follow it. */
  const pickWho = (to: string) => {
    const next = termsFor(partyOf(db, to.startsWith('c:') ? { customerId: to.slice(2) } : { leadId: to.slice(2) }));
    setLines(lines.map(l => (l.price === list(l.productId) ? { ...l, price: priceFor(pm.get(l.productId), next) } : l)));
    setWho(to);
    setRep(undefined);
  };
  const agreed = (l: L) => !!l.was && l.qty === l.was.qty - free(l.was) && l.price === l.was.price && l.disc === ownDisc(l.was),
    deal = (l: L): OfferLine =>
      agreed(l)
        ? { qty: l.was!.qty, free: free(l.was!), discPct: l.was!.discPct ?? 0, promoId: l.was!.promoId }
        : l.disc === null
          ? bestOffer(db, l.productId, Number(l.qty))
          : { qty: Number(l.qty), free: 0, discPct: Math.min(100, Number(l.disc)) };
  const good = lines.filter(l => Number(l.qty) > 0),
    items: OrderLine[] = good.map(l => {
      const x = deal(l);
      return {
        productId: l.productId,
        qty: x.qty,
        price: Number(l.price),
        ...(x.discPct ? { discPct: x.discPct } : {}),
        ...(x.promoId ? { promoId: x.promoId } : {}),
      };
    }),
    t = totalsOf(items);
  const set = (i: number, x: Partial<L>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  /** A price that was agreed for a quantity counts for that quantity. Another one is sold at the list price, unless a seller may price. */
  const setQty = (i: number, qty: number | '') => {
    const l = lines[i];
    if (pricing || asQuote || !l.was) return set(i, { qty });
    set(
      i,
      qty === l.was.qty - free(l.was)
        ? { qty, price: l.was.price, disc: ownDisc(l.was) }
        : { qty, price: list(l.productId), disc: null },
    );
  };
  const focusOn = (selector: string) =>
    setTimeout(() => {
      const all = sheet.current?.querySelectorAll<HTMLInputElement>(selector);
      all?.[all.length - 1]?.focus();
    });
  const add = (id: string, qty: number | '' = '') => ({ productId: id, qty, price: list(id), disc: null });
  const mine = customerId ? habits(db, customerId) : undefined,
    again = () => {
      const taken = new Set(lines.map(l => l.productId));
      setLines([
        ...lines,
        ...mine!
          .last!.lines.filter(l => !taken.has(l.productId) && pm.get(l.productId)?.active)
          .map(l => add(l.productId, l.qty)),
      ]);
    };

  // ---------- what it asks for ----------
  const low = special(db, { customerId, leadId, lines: items }, asQuote || !order ? offered(quote) : order.lines),
    // Someone who may not give such a price can still write it down as a draft for the one who may
    waits = low.length > 0 && !pricing,
    stuck = waits && (!asQuote || quote?.status === 'sent'),
    bal = c ? (custBalances(db).get(c.id) ?? 0) : 0,
    others = c ? db.orders.filter(o => o.customerId === c.id && o.id !== order?.id && isOpen(o)) : [],
    pending = sumBy(others, o => totalsOf(o.lines).total),
    credit = !!c && c.creditLimit > 0 && c.status === 'active',
    over = credit ? bal + pending + t.total - c.creditLimit : 0,
    priced = items.every(l => l.price > 0),
    ok =
      !!party &&
      items.length > 0 &&
      priced &&
      !stuck &&
      (asQuote ? validTo >= TODAY : !!c && (day >= TODAY || day === order?.deliveryDate));
  const save = async (send: boolean) => {
    const words = note.trim() || undefined,
      r = asQuote
        ? await act('quoteSave', {
            quote: { id: quote?.id ?? '', customerId, leadId, repId, lines: items, validTo, note: words },
            send,
          })
        : await act('orderSave', {
            order: {
              id: order?.id ?? '',
              customerId,
              repId,
              lines: items,
              deliveryDate: day,
              note: words,
              quoteId: order ? order.quoteId : quote?.id,
            },
            visitId,
          });
    if (!r.ok) return;
    onClose();
    nav(asQuote ? `/sales/quotes/${r.ref}${send ? '?send=1' : ''}` : `/sales/orders/${r.ref}`);
  };
  const leads = asQuote ? db.leads.filter(isOpenLead) : [];
  return (
    <Modal
      open
      onClose={onClose}
      width={900}
      title={asQuote ? (quote ? `تعديل عرض السعر ${quote.id}` : 'عرض سعر جديد') : order ? `تعديل الطلب ${order.id}` : 'طلب جديد'}
      sub={!asQuote && !order && quote ? `من عرض السعر ${quote.id}` : undefined}
      footer={
        <>
          <div className="me-auto flex flex-wrap items-baseline gap-x-4 text-sm">
            <span className="text-ink-3">{arCartons(cartonsIn(items))}</span>
            <span className="text-ink-3 max-sm:hidden">
              الضريبة <b className="text-ink tabular-nums">{money(t.vat)}</b>
            </span>
            <span>
              الإجمالي <b className="text-lg tabular-nums">{money(t.total)}</b> ر.س
            </span>
          </div>
          <Button className="max-sm:hidden" onClick={onClose}>
            إلغاء
          </Button>
          {asQuote && quote?.status !== 'sent' && (
            <Button variant={waits ? 'primary' : 'outline'} disabled={!ok} onClick={() => save(false)}>
              {waits ? 'حفظ لطلب الموافقة' : 'حفظ كمسودة'}
            </Button>
          )}
          {!(asQuote && waits) && (
            <Button variant="primary" disabled={!ok} onClick={() => save(true)}>
              {!asQuote ? (order ? 'حفظ التعديل' : 'تسجيل الطلب') : quote?.status === 'sent' ? 'حفظ التعديل' : 'حفظ وإرسال'}
            </Button>
          )}
        </>
      }
    >
      <div ref={sheet}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,1fr)_170px_170px]">
          <Field label="العميل" className="col-span-2 md:col-span-1">
            {fixed ? (
              <div className="flex h-9 items-center rounded-xl bg-canvas px-3 text-sm font-medium">
                <span className="truncate">{party?.name ?? 'العميل غير موجود'}</span>
              </div>
            ) : (
              <Select autoFocus value={who} onChange={e => pickWho(e.target.value)}>
                <option value="">اختر العميل...</option>
                {leads.length ? (
                  <>
                    <optgroup label="العملاء">
                      {buyers(db).map(x => (
                        <option key={x.id} value={`c:${x.id}`}>
                          {customerLabel(x)}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="العملاء المحتملون">
                      {leads.map(x => (
                        <option key={x.id} value={`l:${x.id}`}>
                          {x.name} · {x.city}
                        </option>
                      ))}
                    </optgroup>
                  </>
                ) : (
                  buyers(db).map(x => (
                    <option key={x.id} value={`c:${x.id}`}>
                      {customerLabel(x)}
                    </option>
                  ))
                )}
              </Select>
            )}
          </Field>
          {asQuote ? (
            <Field
              label="صالح حتى"
              hint={`${dayName(validTo)} ${fmtDateShort(validTo)}`}
              error={validTo < TODAY ? 'التاريخ مضى' : undefined}
            >
              <Input type="date" min={TODAY} value={validTo} onChange={e => e.target.value && setValidTo(e.target.value)} />
            </Field>
          ) : (
            <Field
              label="موعد التسليم"
              hint={`${dayName(day)} ${fmtDateShort(day)}`}
              error={day < TODAY && day !== order?.deliveryDate ? 'التاريخ مضى' : undefined}
            >
              <Input type="date" min={TODAY} value={day} onChange={e => e.target.value && setDay(e.target.value)} />
            </Field>
          )}
          <Field label="المندوب">
            <Select value={repId} onChange={e => setRep(e.target.value)}>
              <option value="">بدون مندوب</option>
              {db.reps.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {party && (
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl bg-canvas px-3 py-2 text-xs text-ink-2">
            <span>
              الأسعار: <b>{PRICE_LIST[terms!.priceList]}</b>
            </span>
            {c ? (
              <>
                <span>
                  {credit ? (
                    <>
                      عليه <b className="tabular-nums">{money0(bal)}</b> من حد {money0(c.creditLimit)} ر.س
                    </>
                  ) : (
                    'يشتري نقداً'
                  )}
                </span>
                {others.length > 0 && (
                  <span>
                    {arCount(others.length, ['طلب مفتوح', 'طلبان مفتوحان', 'طلبات مفتوحة', 'طلباً مفتوحاً'])} بقيمة{' '}
                    <b className="tabular-nums">{money0(pending)}</b> ر.س
                  </span>
                )}
                {c.minShelfPct > 0 && <span>الصلاحية: {shelfRule(c.minShelfPct)}</span>}
              </>
            ) : (
              <span>عميل محتمل، ويُفتح له حساب عند أول طلب</span>
            )}
          </div>
        )}
        {mine?.last && !source && !lines.length && (
          <Button size="sm" className="mt-3" icon={<History className="h-3.5 w-3.5" />} onClick={again}>
            نفس آخر طلبية ({fmtDateShort(mine.last.date)}، {arItems(mine.last.lines.length)})
          </Button>
        )}
        <div className="mt-4 space-y-2">
          {lines.map((l, i) => {
            const p = pm.get(l.productId)!,
              n = Number(l.qty),
              x = n > 0 ? deal(l) : undefined,
              offer = l.disc === null && !agreed(l) ? runningOffer(db, l.productId) : undefined,
              promo = x?.promoId ? db.promotions.find(y => y.id === x.promoId) : offer,
              step = offer && n > 0 ? toNextBonus(db, l.productId, n) : undefined,
              cover = x && coverFor(db, { productId: l.productId, qty: x.qty, day: wanted, terms, except: order?.id }),
              under = low.some(y => y.productId === l.productId),
              editable = pricing || asQuote;
            return (
              <div key={l.productId} className="rounded-xl border border-line p-2.5">
                <div className="grid grid-cols-[1fr_1fr_1fr_minmax(64px,auto)] items-center gap-2 md:grid-cols-[minmax(0,1fr)_80px_100px_80px_110px_32px]">
                  <div className="col-span-3 min-w-0 md:col-span-1">
                    <ProductCell p={p} size={30} />
                  </div>
                  <NumberInput
                    whole
                    data-qty
                    className="order-1 md:order-none"
                    aria-label={`كمية ${p.name}`}
                    placeholder="كراتين"
                    value={l.qty}
                    onValue={v => setQty(i, v)}
                    onKeyDown={e => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      focusOn('[data-add-item]');
                    }}
                  />
                  <NumberInput
                    className="order-1 md:order-none"
                    aria-label={`سعر ${p.name}`}
                    placeholder="السعر"
                    disabled={!editable}
                    value={l.price}
                    onValue={v => set(i, { price: v })}
                  />
                  <NumberInput
                    most={100}
                    className="order-1 md:order-none"
                    aria-label={`خصم ${p.name} %`}
                    placeholder={editable ? 'خصم%' : '0'}
                    disabled={!editable}
                    value={l.disc ?? (x && !x.free && x.discPct ? x.discPct : '')}
                    onValue={v => set(i, { disc: v })}
                  />
                  <div className="order-last text-left font-semibold tabular-nums md:order-none">
                    {money(x ? x.qty * Number(l.price) * (1 - x.discPct / 100) : 0)}
                  </div>
                  <IconButton label={`حذف ${p.name}`} onClick={() => setLines(lines.filter((_, k) => k !== i))}>
                    <Trash2 className="h-4 w-4 text-ink-4" />
                  </IconButton>
                </div>
                {(cover || promo || under) && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-ink-3">
                    {cover && <CoverHint cover={cover} day={asQuote ? '9' : day} />}
                    {promo && <Badge tone="gold">{offerLabel(promo)}</Badge>}
                    {!!x?.free && (
                      <span className="text-gold-700">
                        تخرج {arCartons(x.qty)}، منها {arCartons(x.free)} مجاناً
                      </span>
                    )}
                    {step && step.missing <= 5 && (
                      <span className="text-gold-700">
                        أضف {arCartons(step.missing)} ليأخذ {arCartons(step.free)} مجاناً
                      </span>
                    )}
                    {under && <Badge tone={waits ? 'warn' : 'plum'}>أقل من قائمته ({money(list(l.productId))})</Badge>}
                  </div>
                )}
              </div>
            );
          })}
          <AddItem
            terms={terms}
            day={wanted}
            first={mine?.usual ?? []}
            taken={lines.map(l => l.productId)}
            except={order?.id}
            disabled={!party}
            onPick={p => {
              setLines([...lines, add(p.id)]);
              focusOn('[data-qty]');
            }}
          />
          {!party && (
            <div className="text-xs text-ink-3">
              {buyers(db).length + leads.length ? 'اختر العميل أولاً ليظهر سعره' : 'أضف عميلاً أولاً من شاشة العملاء'}
            </div>
          )}
        </div>
        <Field className="mt-4" label={asQuote ? 'ملاحظة تظهر للعميل' : 'ملاحظة لمن يجهّز ويوصّل'}>
          <Textarea
            rows={2}
            value={note}
            placeholder={asQuote ? 'مثال: السعر يشمل التوصيل داخل المدينة' : 'مثال: التسليم قبل الظهر من الباب الخلفي'}
            onChange={e => setNote(e.target.value)}
          />
        </Field>
        {waits && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {!asQuote
              ? 'السعر أقل من قائمة هذا العميل. اعمل له عرض سعر، وبعد موافقة مدير المبيعات يصير طلباً بنفس السعر.'
              : stuck
                ? 'العرض وصل للعميل، والسعر الجديد أقل من قائمته. يعدّله من يعتمد الأسعار.'
                : 'السعر أقل من قائمة هذا العميل. يُحفظ العرض ويظهر لمن يعتمد الأسعار، ثم يُرسل بعد موافقته.'}
          </div>
        )}
        {!asQuote && over > 0.5 && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {items.length
              ? 'مع هذا الطلب يتجاوز العميل'
              : others.length
                ? 'مع طلباته المفتوحة يتجاوز العميل'
                : 'العميل متجاوز'}{' '}
            حد الائتمان بـ {money(over)} ر.س. يُسجّل الطلب، وعند التسليم تحصّل دفعة أو يدفع نقداً.
          </div>
        )}
        {!asQuote && items.length > 0 && (
          <div className="mt-3 flex items-start gap-2 text-2xs leading-5 text-ink-3">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            المتاح يُحسب بعد حصة الطلبات المسجلة قبله. تُحجز الكراتين باسم العميل عندما يجهّزها المستودع.
          </div>
        )}
      </div>
    </Modal>
  );
}
