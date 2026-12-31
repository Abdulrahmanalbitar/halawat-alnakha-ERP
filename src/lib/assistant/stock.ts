import { arBatches, arCartons, arCount, arDays, arItems } from '../ar';
import { TODAY, diffDays, fmtDate, relDays } from '../dates';
import { compact, money0, num, pct } from '../format';
import { sumBy } from '../num';
import { isRunning, offerLabel, offerResults } from '../offers';
import { expiryRows, productMap, stockByProduct } from '../selectors';
import { MOVE_CLASS, lowStock, stateLabel, turnover } from '../stock';
import { norm, stem, wordsOf, type Rule } from './kit';

const RECEIVE = { label: 'استلام بضاعة', to: '/inventory/receive' };
const undated: Rule = ({ db, has }) => {
  if (!has('بدون تاريخ', 'بدون صلاحي', 'بلا تاريخ', 'بلا صلاحي', 'ناقص تاريخ', 'ناقصها تاريخ', 'مالها تاريخ')) return;
  const l = db.pendingStock ?? [];
  if (!l.length) return { text: 'كل البضاعة الموجودة لها تاريخ صلاحية.', links: [RECEIVE] };
  return {
    text: `${arItems(l.length)} بدون تاريخ صلاحية. لا تدخل البضاعة المخزون ولا تُباع قبل كتابة التاريخ:`,
    table: {
      head: ['الصنف', 'الكراتين'],
      rows: l.slice(0, 10).map(x => [productMap(db).get(x.productId)?.name ?? '', num(x.qty)]),
    },
    links: [{ label: 'كتابة التواريخ', to: '/inventory/receive', primary: true }],
  };
};
const expiry: Rule = ({ db, has, may }) => {
  if (!has('صلاحي', 'تنتهي', 'ينتهي', 'منتهي', 'انتهاء')) return;
  const l = expiryRows(db).filter(x => x.days <= 90),
    pending = db.pendingStock?.length ?? 0,
    more = pending ? ` وهناك ${arItems(pending)} بدون تاريخ لا تظهر هنا.` : '',
    links = [
      { label: 'مركز الصلاحيات', to: '/inventory/expiry' },
      ...(pending ? [{ label: 'كتابة التواريخ', to: '/inventory/receive', primary: true }] : []),
    ];
  if (!l.length) return { text: `لا توجد دفعات منتهية أو تنتهي خلال 90 يوماً.${more}`, links };
  return {
    text: `${arBatches(l.length)} منتهية أو تنتهي خلال 90 يوماً${may('cost') ? ` بقيمة ${money0(sumBy(l, x => x.b.qty * x.b.unitCost))} ر.س` : ''}.${more}`,
    table: {
      head: ['الصنف', 'الدفعة', 'الانتهاء', 'الكمية'],
      rows: l.slice(0, 8).map(x => [x.p.name, x.b.lot, `${fmtDate(x.b.expiryDate)} (${relDays(x.days)})`, x.b.qty]),
    },
    links,
  };
};
const slow: Rule = ({ db, has, word, may }) => {
  const fast = has('سريع');
  if (!fast && !has('راكد', 'بطي', 'دوران', 'ما يتحرك', 'ما عم يتحرك', 'ما عم ينباع', 'مكدس')) return;
  if (fast && !word('سريع', 'سريعه') && !has('دوران')) return;
  const l = turnover(db, 30)
    .filter(x => x.balance > 0 || x.sold > 0)
    .filter(x => (fast ? x.cls === 'fast' : x.cls === 'slow' || x.cls === 'idle'))
    .sort((a, b) => (fast ? b.sold - a.sold : may('cost') ? b.value - a.value : b.balance - a.balance));
  const links = [{ label: 'الدوران وحد التنبيه', to: '/inventory/turnover' }];
  if (!l.length)
    return { text: fast ? 'لا يوجد صنف سريع الدوران في آخر 30 يوماً.' : 'لا توجد أصناف راكدة أو بطيئة في آخر 30 يوماً.', links };
  return {
    text: fast
      ? `${arCount(l.length, ['صنف واحد سريع', 'صنفان سريعا', 'أصناف سريعة', 'صنفاً سريع'])} الدوران، بيع منها نصف الكمية المتاحة أو أكثر خلال 30 يوماً:`
      : `${arItems(l.length)} بين راكد وبطيء، ${may('cost') ? `قيمتها في المستودع ${money0(sumBy(l, x => x.value))} ر.س. الأعلى قيمة أولاً` : `رصيدها ${arCartons(sumBy(l, x => x.balance))}. الأكثر كمية أولاً`}:`,
    table: {
      head: ['الصنف', 'التصنيف', 'مباع 30 يوماً', 'الرصيد', 'نسبة الدوران'],
      rows: l.slice(0, 8).map(x => [x.p.name, MOVE_CLASS[x.cls].label, num(x.sold), num(x.balance), pct(x.rate, 0)]),
    },
    links: fast ? links : [...links, { label: 'إضافة عرض عليها', to: '/sales/promotions', primary: true, op: 'promoAdd' }],
  };
};
const low: Rule = ({ db, has }) => {
  if (!has('نواقص', 'ينفد', 'نفد', 'نطلب', 'اعاده طلب', 'ناقص', 'يخلص', 'خلصان', 'خلصت')) return;
  const l = lowStock(db),
    links = [
      { label: 'الدوران وحد التنبيه', to: '/inventory/turnover' },
      { label: 'أمر شراء جديد', to: '/purchasing/orders?new=1', primary: true, op: 'poAdd' },
    ];
  if (!l.length) return { text: 'لا يوجد صنف وصل حد التنبيه، ولا صنف يكفي أقل من أسبوعين.', links: links.slice(0, 1) };
  return {
    text: `${arCount(l.length, ['صنف واحد يحتاج', 'صنفان يحتاجان', 'أصناف تحتاج', 'صنفاً يحتاج'])} إعادة طلب. الرصيد وصل حد التنبيه أو يكفي أقل من أسبوعين:`,
    table: {
      head: ['الصنف', 'المتاح', 'يكفي', 'الحالة'],
      rows: l
        .slice(0, 8)
        .map(x => [
          x.p.name,
          num(x.sellable),
          x.cover === Infinity ? 'لا بيع حالياً' : x.cover < 1 ? 'أقل من يوم' : arDays(Math.floor(x.cover)),
          stateLabel(x),
        ]),
    },
    links,
  };
};
const offers: Rule = ({ db, has, word, may }) => {
  if (!word('عرض', 'عروض', 'بونص') && !has('مجاني')) return;
  if (has('عرض سعر', 'عروض الاسعار', 'عرض اسعار')) return;
  const done = offerResults(db),
    l = db.promotions.filter(p => isRunning(p)),
    links = [{ label: 'العروض والأسعار', to: '/sales/promotions' }];
  if (!l.length) return { text: 'لا يوجد عرض سارٍ اليوم.', links };
  return {
    text: `${arCount(l.length, ['عرض واحد سارٍ', 'عرضان ساريان', 'عروض سارية', 'عرضاً سارياً'])} اليوم:`,
    table: {
      head: ['العرض', 'الشرط', 'حتى', 'الكراتين', 'المبيعات'],
      rows: l.map(p => [
        p.name,
        offerLabel(p),
        fmtDate(p.to),
        num(done.get(p.id)?.cartons ?? 0),
        may('money') ? money0(done.get(p.id)?.net ?? 0) : '—',
      ]),
    },
    links,
  };
};
/** «كم عندنا سكاكر؟»: the stock of a category, or of everything. */
const total: Rule = ({ db, q, has, may }) => {
  const words = wordsOf(q).map(stem),
    cats = [...new Set(db.products.map(p => p.category))].filter(Boolean),
    cat = cats.find(c => q.includes(norm(c))) ?? cats.find(c => words.includes(stem(wordsOf(norm(c))[0])));
  if (!cat && !has('مخزون', 'بضاعه', 'مستودع', 'كم عندنا', 'كم عنا', 'كم باقي', 'رصيد', 'كم صنف', 'عدد الاصناف')) return;
  const s = stockByProduct(db),
    l = db.products
      .filter(p => !cat || p.category === cat)
      .map(p => ({ p, x: s.get(p.id)! }))
      .filter(r => r.x.qty > 0)
      .sort((a, b) => b.x.qty - a.x.qty),
    pending = db.pendingStock?.length ?? 0,
    links = [
      { label: 'الدفعات والتتبع', to: '/inventory/batches' },
      ...(pending ? [{ label: 'كتابة التواريخ', to: '/inventory/receive', primary: true }] : []),
    ],
    more = pending ? ` وهناك ${arItems(pending)} بدون تاريخ صلاحية لم تدخل المخزون بعد.` : '';
  if (!l.length) return { text: `لا يوجد رصيد${cat ? ` من ${cat}` : ' في المستودع'} الآن.${more}`, links };
  return {
    text: `${cat ? `${cat}: عندنا` : 'في المستودع'} ${arCartons(sumBy(l, r => r.x.qty))} من ${arCount(l.length, ['صنف واحد', 'صنفين', 'أصناف', 'صنفاً'])}${may('cost') ? `، قيمتها بالتكلفة ${compact(sumBy(l, r => r.x.value))} ر.س` : ''}.${more}`,
    table: {
      head: ['الصنف', 'الرصيد', 'المتاح للبيع', 'أقرب انتهاء'],
      rows: l.slice(0, 8).map(({ p, x }) => {
        const first = db.batches
          .filter(b => b.productId === p.id && b.qty > 0)
          .reduce((a, b) => (b.expiryDate < a ? b.expiryDate : a), '9');
        return [p.name, num(x.qty), num(x.sellable), `${fmtDate(first)} (${relDays(diffDays(first, TODAY))})`];
      }),
    },
    links,
  };
};
export const STOCK_RULES = { undated, expiry, slow, low, offers, total };
