import type { AuditEntry, DB, News, OrderLine, Quote } from '../data/types';
import { arCartons } from './ar';
import { PRICE_LIST } from './customers';
import { TODAY, addDays, dayName, fmtDate, fmtDateShort, fmtMonth } from './dates';
import { money, money0 } from './format';
import { PAID_BY } from './messages';
import { sumBy } from './num';
import type { Scope } from './own';
import { VISIT_GOAL } from './plan';
import { customerMap, memo } from './selectors';

/**
 * What the others did with the customers and papers of one rep: a price that was approved, an order that is ready, money that came in
 * at the office. It is read from the activity log, which he does not get himself, and stands under the bell of his app.
 */
const DAYS = 7,
  MOST = 40,
  /** One busy person must not push out what the others did. The rep's own account can bear another name than his card. */
  EACH = 20;
type List =
  'quotes' | 'orders' | 'invoices' | 'creditNotes' | 'vouchers' | 'visits' | 'branches' | 'leads' | 'products' | 'promotions';
type Item<K extends List> = DB[K][number];
/** The record with this number. Looked up by the thousand after each entry, so it is not searched for each time. */
const byId = <K extends List>(db: DB, k: K, id: string) =>
  memo(db, `by-${k}`, () => new Map(db[k].map(x => [x.id, x]))).get(id) as Item<K> | undefined;

type Said = Omit<News, 'id' | 'time' | 'by'>;
interface About {
  db: DB;
  s: Scope;
  e: AuditEntry;
  /** Whether a price in it is lower than what a rep may give. */
  low: (q: Quote) => boolean;
}
type Tell = (x: About) => Said | '' | false | undefined;

/** The name of a customer or a lead of his, or nothing when it is not his. */
const mine = ({ db, s }: About, customerId = '', leadId = '') =>
  s.customers.has(customerId)
    ? customerMap(db).get(customerId)?.name
    : s.leads.has(leadId)
      ? byId(db, 'leads', leadId)?.name
      : undefined;
const day = (d: string) => `${dayName(d)} ${fmtDateShort(d)}`,
  sar = (n: number) => `${money(n)} ر.س`,
  /** A reason that somebody typed, or nothing. */
  why = (text = '') => (text.trim() ? `: ${text.trim()}` : ''),
  load = (lines: Pick<OrderLine, 'qty'>[]) => arCartons(sumBy(lines, l => l.qty)),
  statement = (customerId: string) => `/my/customers/${customerId}/statement`;

const quote =
  (say: (q: Quote, x: About) => Pick<Said, 'tone' | 'text'>): Tell =>
  x => {
    const q = byId(x.db, 'quotes', x.e.ref),
      title = q && mine(x, q.customerId, q.leadId);
    return title && { kind: 'quote', title, to: `/my/orders/${q.id}`, ...say(q, x) };
  };
const order =
  (say: (o: Item<'orders'>, x: About) => Pick<Said, 'tone' | 'text'>): Tell =>
  x => {
    const o = byId(x.db, 'orders', x.e.ref),
      title = o && mine(x, o.customerId);
    return title && { kind: 'order', title, to: `/my/orders/${o.id}`, ...say(o, x) };
  };
/** Money of his customer, or the cash that he brought. */
const paid =
  (say: (v: Item<'vouchers'>, x: About) => Pick<Said, 'tone' | 'text'>): Tell =>
  x => {
    const v = byId(x.db, 'vouchers', x.e.ref);
    if (v?.partyType === 'rep' && v.partyId === x.s.rep)
      return { kind: 'money', title: 'النقد الذي معك', to: '/my/numbers', ...say(v, x) };
    const title = v?.partyType === 'customer' && mine(x, v.partyId);
    return title && { kind: 'money', title, to: statement(v!.partyId), ...say(v!, x) };
  };
const invoice =
  (text: (total: string) => string): Tell =>
  x => {
    const i = byId(x.db, 'invoices', x.e.ref),
      title = i && mine(x, i.customerId);
    return title && { kind: 'sale', tone: 'ok', title, text: text(sar(i.total)), to: `/sales/invoices/${i.id}` };
  };
const visit =
  (say: (v: Item<'visits'>) => string): Tell =>
  x => {
    const v = byId(x.db, 'visits', x.e.ref),
      title = v?.repId === x.s.rep && (mine(x, v.customerId, v.leadId) ?? customerMap(x.db).get(v.customerId)?.name);
    return title && { kind: 'visit', tone: 'info', title, text: say(v!), to: `/my/visits/${v!.id}` };
  };
const person =
  (say: (x: About) => Pick<Said, 'tone' | 'text'> | false): Tell =>
  x => {
    const id = x.e.ref,
      title = mine(x, id, id),
      said = title && say(x);
    return said && { kind: 'customer', title: title!, to: `/my/${x.s.leads.has(id) ? 'leads' : 'customers'}/${id}`, ...said };
  };
/** What was decided about the rep himself. */
const himself =
  (title: string, text: (x: About) => string, to: string): Tell =>
  x =>
    x.e.ref === x.s.rep && { kind: 'mine', tone: 'info', title, text: text(x), to };
const commission =
  (word: string): Tell =>
  ({ db, s, e }) => {
    const own = db.commissions.find(r => r.month === e.ref)?.lines.find(l => l.repId === s.rep);
    return (
      !!own && {
        kind: 'mine',
        tone: 'ok',
        title: `عمولة ${fmtMonth(e.ref)}`,
        text: `${word}: ${sar(own.commission)}`,
        to: '/my/numbers',
      }
    );
  };
const appointment = (v: Item<'visits'>) => `${day(v.date)}، ${v.plannedTime}، ${VISIT_GOAL[v.goal]}`;

/** What each line of the activity log means for him. A line that is not here is no news to a rep. */
const TELL: Record<string, Tell> = {
  'عرض سعر جديد': quote(q => ({ tone: 'info', text: `عرض سعر جديد كُتب له، صالح حتى ${fmtDate(q.validTo)}` })),
  'تعديل عرض سعر': quote((q, { low }) =>
    q.status !== 'draft' && low(q)
      ? { tone: 'ok', text: `تمت الموافقة على السعر الخاص${q.status === 'sent' ? '، أرسل له العرض' : ''}` }
      : { tone: 'info', text: 'عُدّل عرض السعر' },
  ),
  'إغلاق عرض سعر': quote((_, { e }) => ({ tone: 'bad', text: `أُغلق عرض السعر${why(e.detail)}` })),

  'طلب جديد': order(o => ({ tone: 'info', text: `طلب جديد: ${load(o.lines)}، التسليم ${day(o.deliveryDate)}` })),
  'تعديل طلب': order(o => ({ tone: 'info', text: `عُدّل الطلب: ${load(o.lines)}، التسليم ${day(o.deliveryDate)}` })),
  'تقسيم طلب': order((_, { e }) => ({ tone: 'info', text: `قُسّم الطلب${why(e.detail)}` })),
  'إلغاء طلب': order((_, { e }) => ({ tone: 'bad', text: `أُلغي الطلب${why(e.detail)}` })),
  'تجهيز طلب': order(o => ({
    tone: 'ok',
    text: o.status === 'ready' ? `الطلب جاهز للتسليم، وموعده ${day(o.deliveryDate)}` : 'تم تجهيز الطلب',
  })),
  'إرجاع طلب للتعديل': order((_, { e }) => ({ tone: 'warn', text: `أرجع المستودع الطلب${why(e.detail)}` })),

  'فاتورة من طلب': invoice(total => `تم تسليم الطلب، والفاتورة ${total}`),
  'إصدار فاتورة': invoice(total => `فاتورة جديدة: ${total}`),
  'إشعار دائن': x => {
    const n = byId(x.db, 'creditNotes', x.e.ref),
      title = n && mine(x, n.customerId);
    return (
      title && { kind: 'sale', tone: 'warn', title, text: `مرتجع ${sar(n.total)}${why(n.reason)}`, to: statement(n.customerId) }
    );
  },

  'ترحيل سند': paid(v =>
    v.partyType === 'rep'
      ? { tone: 'ok', text: v.kind === 'receipt' ? `استُلم منه ${sar(v.amountSar)}` : `صُرف لك ${sar(v.amountSar)}` }
      : {
          tone: 'ok',
          text: v.kind === 'receipt' ? `سُجّلت دفعة ${sar(v.amountSar)}، ${PAID_BY[v.method]}` : `رُدّ له ${sar(v.amountSar)}`,
        },
  ),
  'تسوية عهدة مندوب': paid(v => ({ tone: 'ok', text: `استُلم كاملاً: ${sar(v.amountSar)}` })),
  'تحصيل شيك': paid(v => ({ tone: 'ok', text: `صُرف الشيك ${sar(v.amountSar)}` })),
  'شيك مرتجع': paid((v, { e }) => ({ tone: 'bad', text: `رجع الشيك ${sar(v.amountSar)}${why(e.detail)}` })),
  'إلغاء سند بقيد عكسي': paid((v, { e }) => ({ tone: 'bad', text: `أُلغي السند ${v.id}${why(e.detail)}` })),

  'جدولة زيارة': visit(v => `زيارة جديدة: ${appointment(v)}`),
  'نقل موعد زيارة': visit(v => `تغيّر الموعد: ${appointment(v)}`),
  'تسجيل متابعة': visit(v => `متابعة من المكتب${why(v.result)}`),
  'نتيجة زيارة': visit(v => `سُجّلت نتيجة الزيارة${why(v.result ?? v.note)}`),
  'جدولة يوم مندوب': himself('جدولك', x => `خطة يوم ${x.e.detail}`, '/my'),
  'تحسين مسار': himself('جدولك', () => 'أُعيد ترتيب زيارات اليوم حسب الطريق', '/my'),
  'تعديل هدف مندوب': himself('هدفك الشهري', x => x.e.detail, '/my/numbers'),
  'اعتماد عمولات': commission('اعتُمدت'),
  'صرف عمولات': commission('صُرفت'),

  'إضافة عميل': person(() => ({ tone: 'info', text: 'عميل جديد باسمك' })),
  'تعديل بيانات عميل': person(() => ({ tone: 'info', text: 'عُدّلت بياناته في المكتب' })),
  'تعديل حالة عميل': person(({ db, e }) => {
    const { status, creditLimit } = customerMap(db).get(e.ref)!;
    return status === 'active'
      ? {
          tone: 'ok',
          text: `الحساب معتمد، ${creditLimit > 0 ? `وحد الائتمان ${money0(creditLimit)} ر.س` : 'والدفع عند الاستلام'}`,
        }
      : status === 'hold'
        ? { tone: 'bad', text: 'توقف البيع الآجل له، فيدفع عند الاستلام' }
        : { tone: 'warn', text: 'الحساب قيد المراجعة في المكتب' };
  }),
  'إضافة عميل محتمل': person(() => ({ tone: 'info', text: 'عميل محتمل جديد باسمك' })),
  'إغلاق فرصة': person(({ e }) => ({ tone: 'bad', text: `أُغلقت الفرصة${why(e.detail)}` })),
  'تحويل فرصة إلى عميل': person(() => ({ tone: 'ok', text: 'فُتح له حساب عميل' })),

  'إنشاء عرض': ({ db, e }) => {
    const p = byId(db, 'promotions', e.ref);
    return (
      p?.status !== 'ended' &&
      !!p && { kind: 'offer', tone: 'ok', title: p.name, text: `عرض جديد حتى ${day(p.to)}`, to: '/sales/promotions' }
    );
  },
  'إيقاف عرض': ({ db, e }) => {
    const p = byId(db, 'promotions', e.ref);
    return p && { kind: 'offer', tone: 'warn', title: p.name, text: 'توقف العرض', to: '/sales/promotions' };
  },
  'تعديل أسعار': ({ db, e }) => {
    const p = byId(db, 'products', e.ref);
    return (
      p && {
        kind: 'price',
        tone: 'info',
        title: p.name,
        text: `سعر جديد: ${PRICE_LIST.wholesale} ${money(p.priceWholesale)}، ${PRICE_LIST.retail} ${money(p.priceRetail)}`,
        to: '/sales/promotions',
      }
    );
  },
};

/** The newest first, and of each paper only the last thing that happened to it. `name` is his own, as it stands in the log. */
export function newsOf(db: DB, s: Scope, name: string, low: About['low']): News[] {
  const out: News[] = [],
    told = new Set<string>(),
    by = new Map<string, number>(),
    from = addDays(TODAY, -DAYS);
  if (!s.rep) return out;
  for (const e of db.audit) {
    if (e.time.slice(0, 10) < from || out.length === MOST) break;
    const paper = `${e.entity} ${e.ref}`,
      n = by.get(e.user) ?? 0;
    if (e.user.trim() === name || n === EACH || told.has(paper) || !Object.hasOwn(TELL, e.action)) continue;
    const said = TELL[e.action]({ db, s, e, low });
    if (!said) continue;
    told.add(paper);
    by.set(e.user, n + 1);
    out.push({ id: e.id, time: e.time, by: e.user, ...said });
  }
  return out;
}
