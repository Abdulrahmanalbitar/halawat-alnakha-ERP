import type { Customer, DB, PayMethod, Voucher } from '../data/types';
import { TODAY, dayName, fmtDate } from './dates';
import { money } from './format';
import type { DueRow } from './plan';
import { custAdvances, custBalances, customerMap, outstanding } from './selectors';

/** What the company writes to a customer about his money. Messages about quotes and orders stand with those. */

const hello = (name?: string) => `${`السلام عليكم ${name || ''}`.trim()}،`;

/** A friendly reminder before the due date, a firmer one after it. */
export function dueMessage(db: DB, x: DueRow, late: boolean) {
  const lines = x.invoices
    .map(i => `- ${i.id} بمبلغ ${money(i.left)} ر.س، ${late ? 'استحقت' : 'تستحق'} ${dayName(i.dueDate)} ${fmtDate(i.dueDate)}`)
    .join('\n');
  return [
    hello(x.c.accountant || x.c.contact),
    late ? 'نود تذكيركم بفواتير تجاوزت موعد السداد:' : 'تذكير ودي بفواتير يقترب موعد سدادها:',
    lines,
    x.invoices.length > 1 ? `الإجمالي: ${money(x.total)} ر.س` : '',
    late ? 'نرجو تزويدنا بموعد السداد، وإن تم التحويل فنرجو إرسال الإشعار. شكراً لتعاونكم.' : 'شكراً لتعاونكم معنا.',
    db.company.name,
  ]
    .filter(Boolean)
    .join('\n');
}

export const PAID_BY: Record<PayMethod, string> = { cash: 'نقداً', mada: 'مدى', cheque: 'شيك', transfer: 'تحويل بنكي' };
/** For the customer who has just paid: the amount, what it settled and what is left. */
export function receiptMessage(db: DB, v: Voucher) {
  const left = Math.max(0, custBalances(db).get(v.partyId) ?? 0);
  return [
    hello(customerMap(db).get(v.partyId)?.contact),
    `استلمنا منكم ${money(v.amount)} ر.س ${v.method === 'cash' ? PAID_BY.cash : `(${PAID_BY[v.method]})`}.`,
    `سند القبض ${v.id} بتاريخ ${fmtDate(v.date)}.`,
    ...(v.allocations.length ? ['', 'سددت:', ...v.allocations.map(a => `• ${a.docId}: ${money(a.amount)} ر.س`)] : []),
    '',
    left > 0.5 ? `المتبقي عليكم ${money(left)} ر.س.` : 'لا يوجد عليكم أي مبلغ.',
    `شكراً لكم، ${db.company.name}`,
  ].join('\n');
}
/** His account in a few lines: the invoices that are open, with what is left of each. */
export function statementMessage(db: DB, c: Customer) {
  const left = outstanding(db),
    owed = custBalances(db).get(c.id) ?? 0,
    ahead = -(custAdvances(db).get(c.id) ?? 0),
    open = db.invoices
      .filter(i => i.customerId === c.id && (left.get(i.id) ?? 0) > 0.01)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return [
    hello(c.accountant || c.contact),
    `كشف حسابكم حتى ${fmtDate(TODAY)}:`,
    ...open.map(
      i =>
        `- ${i.id} بتاريخ ${fmtDate(i.date)}، بقي منها ${money(left.get(i.id)!)} ر.س، ${i.dueDate < TODAY ? 'استحقت' : 'تستحق'} ${fmtDate(i.dueDate)}`,
    ),
    ...(ahead > 0.5 ? [`لكم عندنا دفعة مقدمة ${money(ahead)} ر.س.`] : []),
    owed - ahead > 0.5 ? `المطلوب: ${money(owed - ahead)} ر.س.` : 'لا يوجد عليكم أي مبلغ.',
    `شكراً لكم، ${db.company.name}`,
  ].join('\n');
}
