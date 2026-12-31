import type { DB, Shipment } from '../../data/types';
import { landedCost } from '../../data/engine';
import { arCartons, arCount, arItems } from '../ar';
import { TODAY, diffDays, fmtDate, relDays } from '../dates';
import { money, money0, num, pct } from '../format';
import { ordered } from '../refill';
import { isHeld, productMap, supplierMap } from '../selectors';
import { shipChecks } from '../shipAdvice';
import {
  PAPER_STATE,
  arPallets,
  arrivesIn,
  firstExpiry,
  fmtAt,
  isLoading,
  lastNews,
  lotsOf,
  onTheWay,
  paperState,
  undated,
  usualCosts,
  whereIs,
} from '../shipments';
import { wordsOf, type Question, type Rule } from './kit';

const TRUCK = ['شاحن', 'شحن', 'تريلا', 'بالطريق', 'في الطريق', 'عالطريق'];
const count = (n: number) => arCount(n, ['شحنة واحدة', 'شحنتان', 'شحنات', 'شحنة']);
/** On the road first and the next to arrive before the others, then the ones that are still at the factory. */
const live = (db: DB) =>
  db.shipments
    .filter(s => s.status !== 'delivered')
    .sort((a, b) => Number(isLoading(a)) - Number(isLoading(b)) || a.eta.localeCompare(b.eta));
/** The one people mean when they say «the truck»: the next to arrive that no border holds. */
const nextOne = (db: DB): Shipment | undefined => live(db).find(s => !isHeld(s)) ?? live(db)[0];
/** The shipment a question names, by its whole number or by the end of it. */
const named = ({ db, q }: Question): Shipment | undefined => {
  const words = wordsOf(q);
  return db.shipments.find(s => words.some(w => w === s.id.toLowerCase() || (/^\d{3}$/.test(w) && s.id.endsWith(`-${w}`))));
};
const noTruck = ({ may }: Question) => ({
  text: `لا توجد شحنة في الطريق الآن.${may('shipmentSave') ? ' افتح شحنة من أمر شراء معتمد، فتظهر شاحنتها وحمولتها وتواريخ صلاحيتها.' : ''}`,
  links: [
    { label: 'شحنة جديدة', to: '/shipments/new', primary: true },
    { label: 'أوامر الشراء', to: '/purchasing/orders' },
  ],
});
const file = (s: Shipment, primary = true) => ({ label: `ملف ${s.id}`, to: `/shipments/${s.id}`, primary });

/** «شو في الشاحنة؟»: what is on board and when it runs out. */
const load: Rule = x => {
  if (!x.has(...TRUCK) || !x.has('حموله', 'شو في', 'شو علي', 'محمل', 'بضاعه', 'اصناف', 'صلاحي', 'انتهاء', 'تنتهي', 'كرتون'))
    return;
  const s = named(x) ?? nextOne(x.db);
  if (!s) return noTruck(x);
  const pm = productMap(x.db),
    lots = lotsOf(s).sort((a, b) => (a.expiryDate || '9').localeCompare(b.expiryDate || '9')),
    first = firstExpiry(s),
    none = undated(s);
  return {
    text:
      `${s.id}: ${arPallets(s.pallets.length)} فيها ${arCartons(s.cartons)} من ${arItems(new Set(lots.map(l => l.productId)).size)}.` +
      (first ? ` أقرب تاريخ انتهاء ${fmtDate(first)} (${relDays(diffDays(first, TODAY))}).` : '') +
      (none ? ` وهناك ${arItems(none)} لم يُكتب تاريخ صلاحيتها.` : ''),
    table: {
      head: ['الصنف', 'الدفعة', 'الانتهاء', 'الكراتين'],
      rows: lots
        .slice(0, 10)
        .map(l => [
          pm.get(l.productId)?.name ?? '',
          l.lot || '—',
          l.expiryDate ? fmtDate(l.expiryDate) : 'لم يُكتب بعد',
          num(l.cartons),
        ]),
    },
    links: [file(s)],
  };
};
/** «شو ناقص الشحنة؟»: papers that are not in hand yet, and anything else that needs looking after. */
const papers: Rule = x => {
  if (!x.has(...TRUCK, 'جمارك', 'جمرك', 'فسح', 'تخليص', 'الحديثه')) return;
  if (!x.has('مستند', 'ورق', 'اوراق', 'وثيق', 'وثائق', 'شهاد', 'بيان', 'ناقص', 'ينقص')) return;
  const one = named(x),
    list = one ? [one] : live(x.db);
  if (!list.length) return noTruck(x);
  const rows = list.flatMap(s =>
    s.docs
      .map(d => [s.id, d.label, paperState(s, d)] as const)
      .filter(([, , state]) => state === 'missing' || state === 'review'),
  );
  const checks = list.flatMap(s => shipChecks(x.db, s).filter(c => c.tone === 'bad'));
  return {
    text:
      (rows.length
        ? `${arCount(rows.length, ['مستند واحد ناقص', 'مستندان ناقصان', 'مستندات ناقصة', 'مستنداً ناقصاً'])} أو قيد المراجعة.`
        : 'لا ينقص الشحنات أي مستند مطلوب حتى الآن.') + (checks.length ? ` الأهم: ${checks[0].text}.` : ''),
    table: rows.length
      ? {
          head: ['الشحنة', 'المستند', 'الحالة'],
          rows: rows.slice(0, 10).map(([id, l, state]) => [id, l, PAPER_STATE[state].label]),
        }
      : undefined,
    links: [{ label: 'الجمارك والفسح', to: '/purchasing/customs', primary: true }, file(one ?? list[0], false)],
  };
};
/** «كم تكلف الكرتونة؟»: what a carton costs by the time it is on the shelf. */
const cost: Rule = x => {
  if (!x.has('تكلف', 'كلفه', 'بتكلف', 'يكلف') || x.has('راتب', 'رواتب')) return;
  const { db, prod } = x,
    links = [{ label: 'التكلفة الواصلة', to: '/purchasing/landed-cost', primary: true }],
    seen = db.shipments.filter(s => s.costs.length && (!prod || s.pallets.some(p => p.productId === prod.id)));
  if (prod) {
    const s = seen[0],
      unit =
        (s && landedCost(db, s).rows.find(r => r.productId === prod.id)?.unitCost) ??
        db.batches.filter(b => b.productId === prod.id).sort((a, b) => b.receivedDate.localeCompare(a.receivedDate))[0]?.unitCost;
    if (!unit) return { text: `لم تصل بضاعة من ${prod.name} بعد، فتكلفته غير معروفة.`, links };
    return {
      text:
        `كرتونة ${prod.name} تكلف ${money(unit)} ر.س واصلة إلى المستودع${s ? ` في الشحنة ${s.id}` : ''}.` +
        (prod.priceWholesale ? ` سعر الجملة ${money(prod.priceWholesale)}، فالهامش ${pct(1 - unit / prod.priceWholesale)}.` : ''),
      links: s ? [{ ...links[0], to: `${links[0].to}?s=${s.id}` }] : links,
    };
  }
  if (!seen.length) return { text: 'تظهر التكلفة بعد تسجيل مصاريف أول شحنة: النقل والجمارك والتأمين تُوزع على كل كرتونة.', links };
  const short = seen.filter(s => usualCosts(s).length).length;
  return {
    text: `متوسط تكلفة الكرتونة واصلة إلى المستودع، لآخر ${count(Math.min(6, seen.length))}.${short ? ' بعض الشحنات لم تكتمل فواتيرها، فتكلفتها سترتفع.' : ''}`,
    table: {
      head: ['الشحنة', 'البضاعة ر.س', 'المصاريف ر.س', 'الكرتونة ر.س'],
      rows: seen.slice(0, 6).map(s => {
        const c = landedCost(db, s);
        return [s.id, money0(c.goodsSar), money0(c.extras), money(c.total / s.cartons)];
      }),
    },
    links,
  };
};
/** «وين الشاحنة؟» */
const where: Rule = x => {
  if (!x.has(...TRUCK, 'وصلت', 'الحدود', 'الحديثه', 'جمارك')) return;
  const { db } = x,
    one = named(x);
  if (one) {
    const news = lastNews(one);
    return {
      text:
        `${one.id}: ${whereIs(one)}، ${arrivesIn(one)}${isHeld(one) || one.status === 'delivered' ? '' : ` (${fmtDate(one.eta)} الساعة ${one.etaTime})`}.` +
        (news ? ` آخر خبر ${fmtAt(news.time)}: ${news.text}.` : ''),
      links: [file(one)],
    };
  }
  const l = live(db);
  if (!l.length) return noTruck(x);
  const loading = l.filter(isLoading).length,
    moving = l.length - loading,
    state = [moving && `${count(moving)} بالطريق`, loading && `${count(loading)} في المصنع`].filter(Boolean).join(' و'),
    next = nextOne(db)!;
  return {
    text: `عندنا ${state}. الأقرب ${next.id}: ${whereIs(next)}، متوقعة ${fmtDate(next.eta)} الساعة ${next.etaTime}.`,
    table: {
      head: ['الشحنة', 'أين هي', 'الوصول المتوقع', 'أقرب انتهاء', 'المورد'],
      rows: l.map(s => [
        s.id,
        whereIs(s),
        isHeld(s) ? 'بعد الفسح' : `${fmtDate(s.eta)} ${s.etaTime}`,
        fmtDate(firstExpiry(s)),
        supplierMap(db).get(s.supplierId)?.name ?? '',
      ]),
    },
    links: [{ label: 'تتبع الشحنات', to: '/shipments', primary: true }, file(next, false)],
  };
};
/** «وفي الطريق 240 كرتونة» for the answer about one item. */
export const comingText = (db: DB, productId: string) => {
  const n = onTheWay(db).get(productId),
    more = ordered(db).get(productId);
  return (n ? ` وفي الطريق ${arCartons(n)}.` : '') + (more ? ` ومطلوب من المصنع ${arCartons(more)} لم تُحمّل بعد.` : '');
};
export const SHIP_RULES = { load, papers, cost, where };
