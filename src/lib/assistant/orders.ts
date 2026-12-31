import type { DB, Quote, SalesOrder } from '../../data/types';
import { arCartons, arCount, arOrders } from '../ar';
import { TODAY, daysFromToday, fmtDate, relDays } from '../dates';
import { money0, num } from '../format';
import { sumBy } from '../num';
import {
  ORDER_STATE,
  QUOTE_STATE,
  allocate,
  cartonsIn,
  fillText,
  isOpen,
  leftOn,
  partyOf,
  promised,
  quoteState,
  fillOf,
  totalsOf,
  waiting,
} from '../salesOrders';
import { customerMap, productMap } from '../selectors';
import { NO, wordsOf, type Question, type Rule } from './kit';

const LIST = { label: 'الطلبات', to: '/sales/orders' },
  PICKING = { label: 'تجهيز الطلبات', to: '/inventory/picking' };
const total = (x: Pick<SalesOrder, 'lines'>) => totalsOf(x.lines).total,
  buyer = (db: DB, o: SalesOrder) => customerMap(db).get(o.customerId)?.name ?? '',
  goods = (db: DB, o: SalesOrder) => fillText(db, o)?.text ?? '',
  day = (iso: string) => `${fmtDate(iso)} (${relDays(daysFromToday(iso))})`;
/** What it comes to, for whoever may see prices. */
const worth = ({ may }: Question, l: Pick<SalesOrder, 'lines'>[]) =>
  may('money') ? `، بقيمة ${money0(sumBy(l, total))} ر.س شاملة الضريبة` : '';

/**
 * «SO-2026-0885», «طلب رقم 5» or «الطلب 5»: a paper that is asked for by its number. «طلب 5 كراتين» is not. The word is given with
 * its article, and without it.
 */
function named<T extends { id: string }>(q: string, list: T[], the: string, a: string): T | undefined {
  const codes = wordsOf(q),
    m = q.match(new RegExp(`(?:^|\\s)(?:(?:${the}|${a})\\s+رقم|${the})\\s+(\\d+)(?=\\s|$)(?!\\s+(?:كر|صن|اصن|يوم|ايام|ريال))`));
  return (
    list.find(x => codes.includes(x.id.toLowerCase())) ??
    list.findLast(x => Number(x.id.split('-').at(-1)) === Number(m?.[1] ?? NaN))
  );
}
const theOrder: Rule = x => {
  const { db, q } = x,
    o = named(q, db.orders, 'ال(?:طلب|طلبيه|اوردر)', '(?:طلب|طلبيه|اوردر)');
  if (!o) return;
  const covers = allocate(db).covers.get(o.id),
    pm = productMap(db),
    why = o.steps?.findLast(s => s.what === 'cancelled')?.note;
  return {
    text:
      `الطلب ${o.id} لـ ${buyer(db, o)}، ` +
      (isOpen(o)
        ? `${ORDER_STATE[o.status].label}. موعد تسليمه ${day(o.deliveryDate)}. ${goods(db, o)}.`
        : o.status === 'delivered'
          ? `سُلّم ${fmtDate(leftOn(o))} بالفاتورة ${o.invoiceId}.`
          : `أُلغي${why ? `: ${why}` : ''}.`),
    kpis: [
      { l: 'الكراتين', v: num(cartonsIn(o.lines)) },
      { l: 'الإجمالي', v: money0(total(o)) },
    ],
    table: {
      head: ['الصنف', 'الكراتين', ...(covers ? ['في المستودع', 'ناقص'] : [])],
      rows: o.lines.map((l, i) => [
        pm.get(l.productId)?.name ?? '',
        num(l.qty),
        ...(covers ? [num(covers[i].here), num(covers[i].missing)] : []),
      ]),
    },
    links: [
      { label: 'صفحة الطلب', to: `/sales/orders/${o.id}`, primary: true },
      ...(covers ? [{ label: 'تجهيز الطلب', to: `/inventory/picking/${o.id}`, op: 'orderPick' }] : []),
      ...(o.invoiceId ? [{ label: 'الفاتورة', to: `/sales/invoices/${o.invoiceId}` }] : []),
    ],
  };
};
const theQuote: Rule = ({ db, q }) => {
  const x = named<Quote>(q, db.quotes, 'عرض السعر', 'عرض سعر');
  if (!x) return;
  const s = quoteState(db, x),
    alive = s === 'sent' || s === 'approval' || s === 'draft';
  return {
    text:
      `عرض السعر ${x.id} لـ ${partyOf(db, x)?.name ?? ''}، ${QUOTE_STATE[s].label}.` +
      (alive ? ` صالح حتى ${day(x.validTo)}.` : '') +
      (x.reason ? ` السبب: ${x.reason}.` : '') +
      (x.orderId ? ` رقم الطلب ${x.orderId}.` : ''),
    kpis: [
      { l: 'الكراتين', v: num(cartonsIn(x.lines)) },
      { l: 'الإجمالي', v: money0(total(x)) },
    ],
    links: [
      { label: 'صفحة العرض', to: `/sales/quotes/${x.id}`, primary: true },
      ...(x.orderId ? [{ label: 'الطلب', to: `/sales/orders/${x.orderId}` }] : []),
    ],
  };
};

/** Orders of customers, not what we buy from a factory. */
const ours = ({ has, word }: Question) =>
  !has('شراء', 'مشتريات', 'مصنع', 'مورد', 'اعاده طلب') && word('طلبات', 'طلبيات', 'اوردرات');
/** «شو لازم نجهز اليوم؟»: what the warehouse has to take off the shelves, the most urgent first. */
const pick: Rule = x => {
  const { db, has } = x;
  if (!has('نجهز اليوم', 'نجهز بكرا', 'اجهز اليوم') && !(ours(x) && has('تجهيز', 'نجهز', 'اجهز', 'تنتظر المستودع'))) return;
  const l = waiting(db),
    ready = db.orders.filter(o => o.status === 'ready').length,
    more = ready
      ? ` و${arCount(ready, ['طلب واحد جاهز ينتظر', 'طلبان جاهزان ينتظران', 'طلبات جاهزة تنتظر', 'طلباً جاهزة تنتظر'])} التسليم.`
      : '';
  if (!l.length) return { text: `لا توجد طلبات تنتظر التجهيز.${more}`, links: [PICKING, LIST] };
  const due = l.filter(o => o.deliveryDate <= TODAY).length;
  return {
    text:
      `${arCount(l.length, ['طلب واحد ينتظر', 'طلبان ينتظران', 'طلبات تنتظر', 'طلباً تنتظر'])} التجهيز، ${arCartons(sumBy(l, o => cartonsIn(o.lines)))} بالمجموع` +
      `${due ? `، منها ${arOrders(due)} لليوم أو قبله` : ''}.${more} الأقرب موعداً أولاً:`,
    table: {
      head: ['الطلب', 'العميل', 'التسليم', 'الكراتين', 'البضاعة'],
      rows: l.slice(0, 8).map(o => [o.id, buyer(db, o), day(o.deliveryDate), num(cartonsIn(o.lines)), goods(db, o)]),
    },
    links: [{ ...PICKING, primary: true }, LIST],
  };
};
/** What the question asks of the orders, and how one says how many there are. */
const KINDS: [asked: string[], (db: DB, o: SalesOrder) => boolean, none: string, some: [string, string, string, string]][] = [
  [
    ['متاخر', 'تاخر', 'فات'],
    (_, o) => o.deliveryDate < TODAY,
    'لا يوجد طلب متأخر عن موعده',
    ['طلب واحد متأخر عن موعده', 'طلبان متأخران عن موعدهما', 'طلبات متأخرة عن موعدها', 'طلباً متأخرة عن موعدها'],
  ],
  [
    ['ناقص', 'تنقص', 'ينقص', 'نواقص'],
    (db, o) => fillOf(db, o)?.state === 'short',
    'لا يوجد طلب تنقصه بضاعة',
    ['طلب واحد تنقصه بضاعة', 'طلبان تنقصهما بضاعة', 'طلبات تنقصها بضاعة', 'طلباً تنقصها بضاعة'],
  ],
  [
    ['جاهز', 'مجهز'],
    (_, o) => o.status === 'ready',
    'لا يوجد طلب جاهز للتسليم',
    ['طلب واحد جاهز للتسليم', 'طلبان جاهزان للتسليم', 'طلبات جاهزة للتسليم', 'طلباً جاهزة للتسليم'],
  ],
  [
    ['اليوم'],
    (_, o) => o.deliveryDate <= TODAY,
    'لا يوجد طلب موعده اليوم',
    ['طلب واحد موعده', 'طلبان موعدهما', 'طلبات موعدها', 'طلباً موعدها'].map(t => `${t} اليوم أو قبله`) as [
      string,
      string,
      string,
      string,
    ],
  ],
  [[], () => true, 'لا يوجد طلب مفتوح', ['طلب واحد مفتوح', 'طلبان مفتوحان', 'طلبات مفتوحة', 'طلباً مفتوحاً']],
];
/** «شو وضع الطلبات؟», «طلبات أسواق النور», «الطلبات المتأخرة». */
const orders: Rule = x => {
  const { db, cust, has, word } = x;
  if (!ours(x) && !(cust && word('طلب', 'طلبه', 'طلبهم', 'طلبيه', 'طلبيته', 'طلبيتهم', 'اوردر'))) return;
  const [, fits, none, some] = KINDS.find(([asked]) => !asked.length || has(...asked))!,
    l = db.orders
      .filter(o => isOpen(o) && (!cust || o.customerId === cust.id) && fits(db, o))
      .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate) || a.id.localeCompare(b.id)),
    of = cust ? ` لـ ${cust.name}` : '',
    links = [
      { ...LIST, primary: true },
      ...(cust ? [{ label: 'طلب جديد', to: `/sales/orders?new=order&customer=${cust.id}`, op: 'orderSave' }] : []),
      PICKING,
    ];
  if (!l.length) return { text: `${none}${of} الآن.`, links };
  return {
    text: `${arCount(l.length, some)}${of}${worth(x, l)}:`,
    table: {
      head: ['الطلب', 'العميل', 'التسليم', 'الحالة', 'البضاعة', 'الإجمالي'],
      rows: l
        .slice(0, 8)
        .map(o => [o.id, buyer(db, o), fmtDate(o.deliveryDate), ORDER_STATE[o.status].label, goods(db, o), money0(total(o))]),
    },
    links,
  };
};

/** A price for one customer. The offers that everyone gets are called «عرض» too, so the word alone is not enough. */
export const QUOTE_WORDS = ['عرض سعر', 'عرض السعر', 'عرض اسعار', 'عروض سعر', 'عروض السعر', 'عروض اسعار', 'عروض الاسعار', 'تسعير'];
const newQuote = ({ cust, lead }: Question) =>
  `/sales/orders?new=quote${cust ? `&customer=${cust.id}` : lead ? `&lead=${lead.id}` : ''}`;
const quotes: Rule = x => {
  const { db, cust, lead, has } = x;
  if (!has(...QUOTE_WORDS)) return;
  const one = cust ?? lead,
    of = one ? ` لـ ${one.name}` : '',
    open = db.quotes
      .map(q => ({ q, s: quoteState(db, q), p: partyOf(db, q) }))
      .filter(r => (!one || r.p?.id === one.id) && (r.s === 'sent' || r.s === 'approval' || r.s === 'draft'))
      .sort((a, b) => a.q.validTo.localeCompare(b.q.validTo)),
    sent = open.filter(r => r.s === 'sent').map(r => r.q),
    asks = open.filter(r => r.s === 'approval').length,
    links = [
      { label: 'عروض الأسعار', to: '/sales/orders?tab=quotes', primary: true },
      { label: 'عرض سعر جديد', to: newQuote(x), op: 'quoteSave' },
    ];
  if (!open.length) return { text: `لا يوجد عرض سعر مفتوح${of}.`, links };
  return {
    text:
      (sent.length
        ? `${arCount(sent.length, ['عرض سعر واحد ينتظر', 'عرضا سعر ينتظران', 'عروض أسعار تنتظر', 'عرض سعر تنتظر'])} رد العميل${of}${worth(x, sent)}.`
        : `لا يوجد عرض سعر${of} ينتظر رد العميل.`) +
      (asks ? ` و${arCount(asks, ['عرض واحد ينتظر', 'عرضان ينتظران', 'عروض تنتظر', 'عرضاً تنتظر'])} الموافقة على السعر.` : ''),
    table: {
      head: ['العرض', 'العميل', 'صالح حتى', 'الحالة', 'الإجمالي'],
      rows: open.slice(0, 8).map(({ q, s, p }) => [q.id, p?.name ?? '', day(q.validTo), QUOTE_STATE[s].label, money0(total(q))]),
    },
    links,
  };
};
/** «سجّل طلب لأسواق النور», «اعمل عرض سعر لـ...»: opens the form with the customer in it. */
const write: Rule = x => {
  const { db, q, cust, lead, has, may } = x;
  if (!/(^|\s)(اعمل|سجل|اكتب|جهز|افتح|حضر|انشئ|بدي|ابغي)\S*\s/.test(q)) return;
  if (has('شراء', 'مصنع', 'مورد', 'اعرف', 'اشوف', 'شو ', 'وين ', 'كم ')) return;
  if (has(...QUOTE_WORDS)) {
    if (!may('quoteSave')) return NO;
    const one = cust ?? lead;
    return {
      text: one ? `فتحت عرض سعر لـ ${one.name}. أضف الأصناف والكميات، وتظهر أسعارها وحدها.` : 'اختر العميل من نموذج عرض السعر.',
      links: [{ label: 'كتابة عرض السعر', to: newQuote(x), primary: true }],
    };
  }
  if (!/(^|\s)(طلب|طلبيه|اوردر)(\s|$)/.test(q) || !(cust || has('جديد', 'لعميل', 'لزبون'))) return;
  if (!may('orderSave')) return NO;
  const open = cust ? db.orders.filter(o => o.customerId === cust.id && isOpen(o)) : [];
  return {
    text: cust
      ? `فتحت طلباً جديداً لـ ${cust.name}.${open.length ? ` وله ${arCount(open.length, ['طلب لم يُسلّم', 'طلبان لم يُسلّما', 'طلبات لم تُسلّم', 'طلباً لم تُسلّم'])} بعد.` : ''}`
      : 'اختر العميل من نموذج الطلب.',
    links: [
      { label: 'كتابة الطلب', to: `/sales/orders?new=order${cust ? `&customer=${cust.id}` : ''}`, primary: true },
      ...(open.length === 1 ? [{ label: `الطلب ${open[0].id}`, to: `/sales/orders/${open[0].id}` }] : []),
    ],
  };
};

/** What customers wait for of an item, for the answer about the item. */
export function askedText(db: DB, productId: string) {
  const wait = promised(db).get(productId) ?? 0,
    held = sumBy(
      db.batches.filter(b => b.productId === productId),
      b => b.held ?? 0,
    );
  return (
    (held ? ` وهناك ${arCartons(held)} محجوزة لطلبات مجهّزة.` : '') +
    (wait ? ` والمطلوب للعملاء ${arCartons(wait)} لم تُجهّز بعد.` : '')
  );
}
/** The orders of a customer that are still to come, for the answer about him. */
export function openText(db: DB, customerId: string) {
  const l = db.orders.filter(o => o.customerId === customerId && isOpen(o)),
    [o] = l;
  return !o
    ? ''
    : l.length === 1
      ? ` وله الطلب ${o.id} (${ORDER_STATE[o.status].label})، تسليمه ${fmtDate(o.deliveryDate)}.`
      : ` وله ${arCount(l.length, ['طلب مفتوح', 'طلبان مفتوحان', 'طلبات مفتوحة', 'طلباً مفتوحاً'])}.`;
}
export const ORDER_RULES = { theOrder, theQuote, pick, orders, quotes, write };
