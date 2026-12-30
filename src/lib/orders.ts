import type { DB, POStatus, PurchaseOrder } from '../data/types';
import { arCartons } from './ar';
import { addDays, fmtDate } from './dates';
import { money } from './format';
import { normalizeDigits, sumBy } from './num';
import { productMap } from './selectors';

export const orderUsd = (o: PurchaseOrder) => sumBy(o.lines, l => l.qty * l.priceUsd);
export const orderCartons = (o: PurchaseOrder) => sumBy(o.lines, l => l.qty);
export const orderOpen = (o: PurchaseOrder) => !['received', 'closed'].includes(o.status);
/** Agreed on and still at the factory, so its goods can go on a truck or be received as they come. */
export const orderReady = (o: PurchaseOrder) => !o.shipmentId && (['approved', 'loading'] as POStatus[]).includes(o.status);

/** The part of an order that is paid ahead, when the supplier's terms say so: «30% مقدم والباقي عند التحميل» is 0.3. */
export function aheadPart(terms: string) {
  const [, before, after] = /(\d+)\s*[%٪][^\d]{0,12}مقدم|مقدم[^\d]{0,12}(\d+)\s*[%٪]/.exec(normalizeDigits(terms)) ?? [],
    n = Number(before ?? after);
  return n > 0 && n <= 100 ? n / 100 : undefined;
}
/** The day the rest is due, from the same terms: «آجل 60 يوماً», «والباقي عند التحميل», «70% عند الوصول». A month when they say nothing. */
export function restDue(terms: string, leaves: string, arrives: string) {
  const days = /(\d+)\s*(?:يوم|أيام|ايام)/.exec(normalizeDigits(terms))?.[1],
    onArrival = /وصول|استلام|تسليم/.test(terms),
    from = onArrival ? arrives : leaves;
  return days ? addDays(from, Number(days)) : onArrival || /تحميل|شحن|نقد|كاش/.test(terms) ? from : addDays(leaves, 30);
}

/** The order as a message to the factory. It asks for the dates that the customs papers need. */
export function orderText(db: DB, o: PurchaseOrder) {
  const pm = productMap(db);
  return [
    `أمر شراء ${o.id} من ${db.company.name}`,
    `التاريخ: ${fmtDate(o.date)}`,
    '',
    ...o.lines.map((l, i) => `${i + 1}. ${pm.get(l.productId)?.name}: ${arCartons(l.qty)} × ${money(l.priceUsd)} $`),
    '',
    `الإجمالي: ${money(orderUsd(o))} دولار`,
    ...(o.paymentTerms ? [`الدفع: ${o.paymentTerms}`] : []),
    `موعد التسليم المطلوب: ${fmtDate(o.expectedDate)}`,
    ...(o.notes ? [`ملاحظة: ${o.notes}`] : []),
    '',
    'نرجو كتابة رقم التشغيلة وتاريخ الإنتاج وتاريخ الانتهاء لكل صنف في الفاتورة وقائمة التعبئة، لأن الجمارك السعودية تطلبها.',
  ].join('\n');
}
