import type { DB, Shipment, StageKey } from '../data/types';
import { arDays, arItems } from './ar';
import { TODAY, diffDays, fmtDate, fmtDateShort } from './dates';
import { isHeld } from './selectors';
import { expiryChecks, loadChecks, some, type Check } from './shipForm';
import { borderName } from './shipMove';
import {
  COSTS,
  arPallets,
  hoursAfter,
  hoursBetween,
  isLate,
  isLoading,
  lastNews,
  missingPapers,
  paperInfo,
  rightNow,
  truckOf,
  usualCosts,
} from './shipments';

const RANK = { bad: 0, warn: 1, info: 2, ok: 3 };
const index = (s: Shipment, key: StageKey) => s.stages.findIndex(x => x.key === key);
/** When the truck should be at a stop, counted back from the arrival that is expected now. */
export const expectedAt = (s: Shipment, key: StageKey) => {
  const x = s.stages[index(s, key)];
  return x.actual ?? hoursAfter(`${s.eta}T${s.etaTime}`, -hoursBetween(x.planned, s.stages.at(-1)!.planned));
};
/** The customs declaration goes in two days before the truck gets to the Saudi border. A day more leaves time to put the papers together. */
const DECLARE_HOURS = 48,
  WARN_HOURS = 96;

function beforeLeaving(db: DB, s: Shipment): Check[] {
  const out = loadChecks(db, s),
    days = diffDays(s.departDate, TODAY),
    papers = s.docs.filter(d => paperInfo(d.key)?.by === 'loading' && !['ok', 'na'].includes(d.status)),
    unpriced = new Set(s.pallets.filter(p => p.priceUsd === undefined).map(p => p.productId)).size;
  if (days < 0)
    out.push({
      key: 'leave',
      tone: 'warn',
      text: `كان موعد الانطلاق ${fmtDateShort(s.departDate)}`,
      sub: 'سجّل الانطلاق إذا تحركت الشاحنة، أو عدّل الموعد',
    });
  if (unpriced)
    out.push({
      key: 'unpriced',
      tone: 'warn',
      text: `${arItems(unpriced)} بدون سعر`,
      sub: 'فاتورة المورد تُسجَّل عند الانطلاق، فاكتب سعر الكرتونة قبله. اكتب صفراً للبضاعة المجانية',
    });
  if (papers.length)
    out.push({
      key: 'papers',
      tone: days <= 2 ? 'warn' : 'info',
      text: `مستندات تُجهَّز قبل الانطلاق: ${papers.length}`,
      sub: some(
        papers.map(d => d.label),
        4,
      ),
    });
  if (!truckOf(s).driver) out.push({ key: 'driver', tone: 'info', text: 'السائق غير محدد بعد', sub: 'اسمه وجواله ورقم اللوحة' });
  return out;
}

function onTheRoad(db: DB, s: Shipment): Check[] {
  const out: Check[] = [],
    held = isHeld(s),
    here = s.stages[s.cur],
    papers = missingPapers(s),
    names = some(
      papers.map(d => d.label),
      3,
    ),
    news = lastNews(s),
    quiet = news ? diffDays(TODAY, news.time.slice(0, 10)) : 0,
    late = isLate(s),
    declaration = s.docs.find(d => d.key === 'customs');
  if (held) {
    const days = here.actual ? diffDays(TODAY, here.actual.slice(0, 10)) : 0;
    out.push({
      key: 'held',
      tone: 'bad',
      text: `الشاحنة متوقفة في ${borderName(here.key)}${days > 0 ? ` منذ ${arDays(days)}` : ''}`,
      sub: papers.length ? `ينقصها: ${names}` : 'اسأل المخلص الجمركي عن السبب، واكتب الموعد الجديد عندما تعرفه',
    });
  }
  if (late)
    out.push({
      key: 'late',
      tone: 'warn',
      text: `تأخرت عن موعدها ${arDays(diffDays(TODAY, s.eta))}`,
      sub: 'اكتب مكانها الآن وموعد الوصول الجديد، ليعرف المستودع والمناديب متى تصل البضاعة',
    });
  if (!s.feed && !held && !late && quiet >= 2)
    out.push({
      key: 'quiet',
      tone: 'info',
      text: `لا خبر عن الشاحنة منذ ${arDays(quiet)}`,
      sub: `آخر خبر: ${news!.text}. اتصل بالسائق واكتب مكانها`,
    });
  if (papers.length && !held)
    out.push({ key: 'papers', tone: 'warn', text: `ينقص الشاحنة: ${names}`, sub: `كان يجب أن تكون جاهزة قبل ${here.label}` });
  if (declaration?.status === 'pending' && index(s, 'haditha') > s.cur) {
    const at = expectedAt(s, 'haditha'),
      hours = hoursBetween(rightNow(), at);
    if (hours <= WARN_HOURS)
      out.push({
        key: 'declare',
        tone: hours <= DECLARE_HOURS ? 'bad' : 'warn',
        text: 'قدّم البيان الجمركي على منصة فسح الآن',
        sub: `تصل الشاحنة إلى منفذ الحديثة ${fmtDate(at.slice(0, 10))} تقريباً، والبيان يُقدَّم قبل وصولها بيومين على الأقل`,
      });
  }
  if (!s.truckSa.driver && s.truckSy && index(s, 'transship') <= s.cur)
    out.push({ key: 'driver', tone: 'info', text: 'سائق الشاحنة الثانية غير مكتوب', sub: 'تحتاج رقمه لمتابعتها حتى المستودع' });
  const days = diffDays(s.eta, TODAY);
  if (!held && (days === 0 || days === 1))
    out.push({
      key: 'room',
      tone: 'info',
      text: `تصل ${days ? 'غداً' : 'اليوم'} الساعة ${s.etaTime}`,
      sub: `جهّز في المستودع مكاناً لـ ${arPallets(s.pallets.length)}${s.reeferSet === undefined ? '' : ' في المنطقة المبرّدة'} وفريق التفريغ`,
    });
  return [...out, ...expiryChecks(db, s, true)];
}

/** What has to be looked after on one shipment, the most urgent first. */
export function shipChecks(db: DB, s: Shipment): Check[] {
  const done = s.status === 'delivered',
    out = isLoading(s) ? beforeLeaving(db, s) : done ? [] : onTheRoad(db, s),
    costs = usualCosts(s).map(k => COSTS[k].label);
  // Bills come after the Saudi border. Before it nobody has them, so asking would only be noise.
  if (costs.length && (done || index(s, 'haditha') < s.cur))
    out.push({
      key: 'costs',
      tone: 'warn',
      text: `لم تُسجَّل ${costs.join('، ولا ')}`,
      sub: 'تكلفة الكرتونة الظاهرة أقل من الحقيقية إلى أن تُكتب',
    });
  return out.sort((a, b) => RANK[a.tone] - RANK[b.tone]);
}
