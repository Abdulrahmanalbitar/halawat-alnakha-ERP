import type { DB } from '../../data/types';
import { agingBuckets } from '../../data/engine';
import { mayTry, roleOf } from '../access';
import { arCartons, arDays } from '../ar';
import { realCustomers } from '../customers';
import { TODAY, diffDays, fmtDate, relDays } from '../dates';
import { money, money0, pct } from '../format';
import { HEAT, STAGE, isOpenLead, lastPurchase } from '../plan';
import { custBalances, stockByProduct, velocity } from '../selectors';
import { NO, voucher, type Rule } from './kit';
import { askedText, openText } from './orders';
import { comingText } from './ships';

/** A request to show as an example, with a customer that is really in the books and owes something. */
export const sampleReceipt = (db: DB) => {
  if (!mayTry(roleOf(db), 'voucher')) return '';
  const bal = custBalances(db),
    l = realCustomers(db),
    c = l.find(x => (bal.get(x.id) ?? 0) > 5000) ?? l[0];
  return c ? `سند قبض من ${c.name} 5000` : '';
};

// ---------- papers ----------
const receipt: Rule = ({ db, has, may, cust, amount }) => {
  if (!has('سند قبض', 'قبض من', 'استلمت من', 'دفع لنا', 'دفعلي', 'دفعلنا')) return;
  if (!may('voucher')) return NO;
  return {
    text: cust
      ? `جهزت سند قبض من ${cust.name}${amount ? ` بمبلغ ${money(amount)} ر.س` : ''}. راجعه ثم رحّله.`
      : `اذكر اسم العميل والمبلغ${sampleReceipt(db) && `، مثل: ${sampleReceipt(db)}`}.`,
    links: [{ label: 'فتح سند القبض', to: voucher('receipt', cust?.id, amount), primary: true }],
  };
};
const payment: Rule = ({ has, may, supp, amount }) => {
  if (!has('سند صرف', 'ادفع ل', 'سدد ل')) return;
  if (!may('voucher')) return NO;
  return {
    text: supp
      ? `جهزت سند صرف إلى ${supp.name}${amount ? ` بمبلغ ${money(amount)} ر.س` : ''}. راجعه ثم رحّله.`
      : 'اذكر اسم المورد والمبلغ.',
    links: [{ label: 'فتح سند الصرف', to: voucher('payment', supp?.id, amount), primary: true }],
  };
};
const invoice: Rule = ({ has, may, cust }) => {
  if (!has('فاتوره ل', 'فاتوره جديده', 'اعمل فاتوره', 'فاتوره بيع')) return;
  if (!may('sales.create')) return NO;
  return {
    text: cust ? `فتحت فاتورة جديدة لـ ${cust.name}.` : 'اختر العميل من نموذج الفاتورة.',
    links: [{ label: 'فتح الفاتورة', to: `/sales/invoices?new=1${cust ? `&customer=${cust.id}` : ''}`, primary: true }],
  };
};
// ---------- one product, customer or lead ----------
const product: Rule = ({ db, has, prod }) => {
  if (!prod || has('مبيعات')) return;
  const s = stockByProduct(db).get(prod.id)!,
    v = velocity(db).get(prod.id) ?? 0,
    waiting = db.pendingStock?.find(x => x.productId === prod.id)?.qty,
    b = db.batches.filter(x => x.productId === prod.id && x.qty > 0).sort((a, z) => a.expiryDate.localeCompare(z.expiryDate));
  return {
    text:
      `${prod.name}: المتاح ${arCartons(s.sellable)}${v ? (s.sellable < v ? '، وهي أقل من بيع يوم واحد' : ` تكفي ${arDays(Math.floor(s.sellable / v))}`) : ''}.` +
      ` سعر الجملة ${money(prod.priceWholesale)} والتجزئة ${money(prod.priceRetail)} ر.س.` +
      (waiting ? ` وهناك ${arCartons(waiting)} تنتظر كتابة تاريخ الصلاحية.` : '') +
      askedText(db, prod.id) +
      comingText(db, prod.id),
    table: b.length
      ? {
          head: ['الدفعة', 'الانتهاء', 'الكمية', 'الموقع'],
          rows: b.map(x => [x.lot, `${fmtDate(x.expiryDate)} (${relDays(diffDays(x.expiryDate, TODAY))})`, x.qty, x.location]),
        }
      : undefined,
    links: [
      { label: 'صفحة الصنف', to: `/inventory/products/${prod.id}` },
      ...(waiting ? [{ label: 'كتابة التاريخ', to: '/inventory/receive', primary: true }] : []),
    ],
  };
};
const customer: Rule = ({ db, cust }) => {
  if (!cust) return;
  const bal = custBalances(db).get(cust.id) ?? 0,
    a = agingBuckets(db, cust.id);
  return {
    text:
      (bal > 0.01
        ? `على ${cust.name} ${money(bal)} ر.س${a.total - a.current > 0.01 ? `، منها ${money(a.total - a.current)} متأخرة` : ' ولا يوجد متأخر'}.`
        : `لا توجد مبالغ على ${cust.name}.`) + openText(db, cust.id),
    kpis: [
      { l: 'حد الائتمان', v: cust.creditLimit ? money0(cust.creditLimit) : 'نقدي' },
      { l: 'المستخدم', v: cust.creditLimit ? pct(bal / cust.creditLimit, 0) : '—' },
      { l: 'آخر شراء', v: fmtDate(lastPurchase(db).get(cust.id)) },
    ],
    links: [
      { label: 'ملف العميل', to: `/customers/${cust.id}` },
      { label: 'سند قبض', to: voucher('receipt', cust.id), primary: true },
    ],
  };
};
const lead: Rule = ({ lead: l }) => {
  if (!l) return;
  return {
    text:
      `${l.name}: عميل محتمل ${HEAT[l.heat].label}، المرحلة «${STAGE[l.stage]}»${l.monthly ? `، ونتوقع منه ${money0(l.monthly)} ر.س شهرياً` : ''}.` +
      (isOpenLead(l) && l.action ? ` الخطوة القادمة: ${l.action}${l.nextDate ? `، ${fmtDate(l.nextDate)}` : ''}.` : ''),
    links: [{ label: 'العملاء المحتملون', to: '/customers/leads' }],
  };
};
export const PAPER_RULES = [receipt, payment, invoice];
export const PARTY_RULES = { product, customer, lead };
