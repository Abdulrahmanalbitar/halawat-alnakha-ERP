import type { DB } from '../data/types';
import { mayOpen, roleOf } from './access';
import { arCount, arCustomers, arDays, arItems } from './ar';
import { TODAY, addDays, dayName, weekday } from './dates';
import { money0, num } from './format';
import { sumBy } from './num';
import { dueRows, followUps, taskState } from './plan';
import { billsOut, docExpiry, expiryRows, memo } from './selectors';
import { shipChecks } from './shipAdvice';
import { isLoading } from './shipments';
import { lowStock } from './stock';

export interface Alert {
  key: string;
  tone: 'bad' | 'warn' | 'ai' | 'info';
  text: string;
  sub: string;
  to: string;
  /** What the person will do there. */
  cta: string;
}
const names = (list: string[], n = 2) =>
  [...new Set(list)].slice(0, n).join('، ') + (new Set(list).size > n ? ` و${new Set(list).size - n} غيرها` : '');
/** Cheques the bank sent back in the last two weeks, from customers who have not paid since. */
const returnedCheques = (db: DB) =>
  db.vouchers.filter(v => {
    if (v.chequeStatus !== 'bounced' || v.partyType !== 'customer') return false;
    const back = db.journal.find(j => j.reversalOf === v.jeId)?.date ?? v.date;
    return (
      back > addDays(TODAY, -14) &&
      !db.vouchers.some(
        x => x.partyId === v.partyId && x.kind === 'receipt' && x.status === 'posted' && x.date >= back && x.id > v.id,
      )
    );
  });
const ORDER: Alert['tone'][] = ['bad', 'warn', 'ai', 'info'];

/** What needs someone's attention today, worked out from the data; the most urgent comes first. */
export const alerts = (db: DB): Alert[] =>
  memo(db, 'alerts', () => {
    const out: Alert[] = [];
    const add = (n: number, make: () => Alert) => n > 0 && out.push(make());

    // ---------- stock ----------
    const ex = expiryRows(db),
      expired = ex.filter(r => r.bucket === 'expired'),
      soon = ex.filter(r => r.bucket === 'd30');
    add(expired.length, () => ({
      key: 'expired',
      tone: 'bad',
      text: `${arCount(expired.length, ['دفعة واحدة منتهية', 'دفعتان منتهيتا', 'دفعات منتهية', 'دفعة منتهية'])} الصلاحية بانتظار قرار الإتلاف`,
      sub: names(expired.map(e => e.p.name)),
      to: '/inventory/expiry',
      cta: 'مركز الصلاحيات',
    }));
    add(soon.length, () => ({
      key: 'soon',
      tone: 'warn',
      text: `${arCount(soon.length, ['دفعة واحدة تنتهي', 'دفعتان تنتهيان', 'دفعات تنتهي', 'دفعة تنتهي'])} خلال 30 يوماً`,
      sub: names(soon.map(e => e.p.name)),
      to: '/inventory/expiry',
      cta: 'مركز الصلاحيات',
    }));
    const pending = db.pendingStock?.length ?? 0;
    add(pending, () => ({
      key: 'pending',
      tone: 'warn',
      text: `${arItems(pending)} بدون تاريخ صلاحية`,
      sub: 'لا تدخل المخزون ولا تُباع قبل كتابة التاريخ',
      to: '/inventory/receive',
      cta: 'كتابة التواريخ',
    }));
    const low = lowStock(db),
      gone = low.filter(x => !x.sellable).length;
    add(low.length, () => ({
      key: 'low',
      tone: gone ? 'bad' : 'warn',
      text: `${arCount(low.length, ['صنف واحد يحتاج', 'صنفان يحتاجان', 'أصناف تحتاج', 'صنفاً تحتاج'])} إعادة طلب${gone ? `، منها ${num(gone)} غير متوفر للبيع` : ''}`,
      sub: names(low.map(x => x.p.name)),
      to: '/inventory/turnover',
      cta: 'عرض الأصناف',
    }));

    // ---------- shipments and papers ----------
    // The most urgent point of every shipment. One that has arrived stays for a month, in case a cost of it was forgotten.
    for (const s of db.shipments) {
      if (s.deliveredDate && s.deliveredDate < addDays(TODAY, -30)) continue;
      const list = shipChecks(db, s),
        first = list.find(c => c.tone === 'bad' || c.tone === 'warn');
      for (const c of [first, list.find(x => x.key === 'room' && !isLoading(s))])
        if (c)
          out.push({
            key: `ship-${s.id}-${c.key}`,
            tone: c.tone === 'bad' ? 'bad' : c === first ? 'warn' : 'info',
            text: `${s.id}: ${c.text}`,
            sub: c.sub ?? '',
            to: `/shipments/${s.id}`,
            cta: 'ملف الشحنة',
          });
    }
    const docs = db.compliance.filter(d => docExpiry(d).days <= 30);
    add(docs.length, () => ({
      key: 'docs',
      tone: 'warn',
      text: `${arCount(docs.length, ['وثيقة واحدة', 'وثيقتان', 'وثائق', 'وثيقة'])} منتهية أو قرب الانتهاء`,
      sub: names(docs.map(d => d.title)),
      to: '/compliance',
      cta: 'الوثائق',
    }));
    const rejected = db.invoices.filter(i => i.zatca.status === 'rejected').length;
    add(rejected, () => ({
      key: 'zatca',
      tone: 'bad',
      text: `${arCount(rejected, ['فاتورة واحدة', 'فاتورتان', 'فواتير', 'فاتورة'])} بحاجة تصحيح مع زاتكا`,
      sub: 'رُفضت وتحتاج إعادة إرسال',
      to: '/sales/invoices',
      cta: 'الفواتير',
    }));

    // ---------- money ----------
    const { late, soon: near } = dueRows(db);
    add(late.length, () => ({
      key: 'late',
      tone: 'warn',
      text: `${arCustomers(late.length)} عليهم ${money0(sumBy(late, x => x.total))} ر.س تجاوزت موعدها`,
      sub: `أقدم تأخير ${arDays(-Math.min(...late.map(x => x.days)))}`,
      to: '/customers/collection?tab=late',
      cta: 'المتابعة',
    }));
    add(near.length, () => ({
      key: 'near',
      tone: 'info',
      text: `${arCustomers(near.length)} يستحق عليهم ${money0(sumBy(near, x => x.total))} ر.س خلال ${arDays(db.plan.remindDays)}`,
      sub: 'ذكّرهم قبل الموعد',
      to: '/customers/collection',
      cta: 'التذكير',
    }));
    const due = db.vouchers.filter(
      v => v.kind === 'receipt' && v.chequeStatus === 'collecting' && (v.chequeDue ?? v.date) <= TODAY,
    );
    add(due.length, () => ({
      key: 'cheques',
      tone: 'warn',
      text: `${arCount(due.length, ['شيك واحد حان موعده', 'شيكان حان موعدهما', 'شيكات حان موعدها', 'شيكاً حان موعدها'])} بقيمة ${money0(sumBy(due, v => v.amountSar))} ر.س`,
      sub: names(due.map(v => v.partyName)),
      to: '/finance/banks?tab=cheques',
      cta: 'الشيكات',
    }));
    // A returned cheque stays here until the customer pays again, two weeks at most
    for (const v of returnedCheques(db))
      out.push({
        key: `bounced-${v.id}`,
        tone: 'bad',
        text: `رجع من البنك شيك ${v.partyName} بمبلغ ${money0(v.amountSar)} ر.س`,
        sub: 'المبلغ عاد عليه، راجع البيع الآجل له قبل فاتورة جديدة',
        to: `/customers/${v.partyId}`,
        cta: 'ملف العميل',
      });
    const bo = billsOut(db),
      bills = db.bills.filter(b => (bo.get(b.id) ?? 0) > 0.01 && b.dueDate <= addDays(TODAY, 7));
    const lateBills = bills.filter(b => b.dueDate < TODAY),
      owed = (l: typeof bills) => `${money0(sumBy(l, b => bo.get(b.id)!))} ر.س`;
    add(bills.length, () => ({
      key: 'bills',
      tone: lateBills.length ? 'warn' : 'info',
      text: `${owed(bills)} ${lateBills.length === bills.length ? 'تأخر دفعها للموردين' : 'مستحقة للموردين خلال أسبوع'}`,
      sub:
        arCount(bills.length, ['فاتورة واحدة', 'فاتورتان', 'فواتير', 'فاتورة']) +
        (lateBills.length && lateBills.length < bills.length ? `، منها ${owed(lateBills)} متأخرة` : ''),
      to: '/finance/payables',
      cta: 'ذمم الموردين',
    }));

    // ---------- the sales plan ----------
    const follow = followUps(db).filter(v => v.nextDate! <= TODAY);
    add(follow.length, () => ({
      key: 'follow',
      tone: follow.some(v => v.nextDate! < TODAY) ? 'warn' : 'info',
      text: `${arCount(follow.length, ['متابعة واحدة موعدها', 'متابعتان موعدهما', 'متابعات موعدها', 'متابعة موعدها'])} اليوم أو قبله`,
      sub: 'عملاء ينتظرون زيارة أو اتصالاً',
      to: '/distribution/visits?tab=follow',
      cta: 'الزيارات والمتابعة',
    }));
    const tasks = db.tasks.filter(t => taskState(t) === 'late');
    add(tasks.length, () => ({
      key: 'tasks',
      tone: 'warn',
      text: `${arCount(tasks.length, ['مهمة متأخرة', 'مهمتان متأخرتان', 'مهام متأخرة', 'مهمة متأخرة'])} في خطة المبيعات`,
      sub: names(
        tasks.map(t => t.title),
        1,
      ),
      to: '/distribution/plan?tab=tasks',
      cta: 'خطة 90 يوماً',
    }));
    add(db.reps.length && weekday(TODAY) === db.plan.reviewDay ? 1 : 0, () => ({
      key: 'review',
      tone: 'info',
      text: `اليوم ${dayName(TODAY)}: مراجعة إنجاز الأسبوع`,
      sub: 'تقييم المناديب وملاحظات الأسبوع القادم',
      to: '/distribution/plan?tab=week',
      cta: 'المتابعة الأسبوعية',
    }));

    const pend = db.suggestions.filter(x => x.status === 'pending').length;
    add(pend, () => ({
      key: 'ai',
      tone: 'ai',
      text: `${arCount(pend, ['اقتراح واحد', 'اقتراحان', 'اقتراحات', 'اقتراحاً'])} من المساعد الذكي بانتظار اعتمادك`,
      sub: 'شحنات، مخزون، تحصيل، مسارات',
      to: '/',
      cta: 'مراجعة',
    }));
    const role = roleOf(db);
    return out.filter(a => mayOpen(role, a.to)).sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone));
  });
