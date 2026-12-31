import type { DB, SalesOrder } from '../data/types';
import { can, mayOpen, mayTry, roleOf } from './access';
import { arCartons, arCount, arDays, arItems, arOwing, arReps } from './ar';
import { TODAY, addDays, dayName, diffDays, fmtDateShort, weekday } from './dates';
import { custody } from './day';
import { hoursOnWay, waitingDocs, type TaxDoc } from './einvoice/paper';
import { money0, num } from './format';
import { sumBy } from './num';
import { dueRows, followUps, taskState } from './plan';
import { fillOf, isOpen, partyOf, quoteState, shortages, waiting } from './salesOrders';
import { billsOut, customerMap, docExpiry, expiryRows, memo, productMap } from './selectors';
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
const PAPERS: Parameters<typeof arCount>[1] = ['مستند واحد', 'مستندان', 'مستندات', 'مستنداً'];
/** Days that cash may stay with a rep before somebody is told. */
const HELD_DAYS = 3;
const ORDER: Alert['tone'][] = ['bad', 'warn', 'ai', 'info'];

/** What needs someone's attention today, worked out from the data; the most urgent comes first. */
export const alerts = (db: DB): Alert[] =>
  memo(db, 'alerts', () => {
    const out: Alert[] = [],
      role = roleOf(db);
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
      sub: 'البضاعة لا تدخل المخزون ولا تُباع قبل كتابة تاريخها',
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

    // ---------- orders of the customers ----------
    // The seller has the page of an order, the warehouse its picking list. One order is opened at once, several as a list
    const sells = mayOpen(role, '/sales/orders'),
      goTo = (l: SalesOrder[]) => (sells ? '/sales/orders' : '/inventory/picking') + (l.length === 1 ? `/${l[0].id}` : ''),
      buyersOf = (l: SalesOrder[]) => names(l.map(o => customerMap(db).get(o.customerId)?.name ?? o.id)),
      open = db.orders.filter(isOpen).map(o => ({ o, f: fillOf(db, o) })),
      by = (test: (x: (typeof open)[number]) => boolean | undefined) => open.filter(test).map(x => x.o);
    const stopped = by(x => x.f?.state === 'stopped'),
      toPick = waiting(db).filter(o => o.deliveryDate <= TODAY),
      missed = toPick.filter(o => o.deliveryDate < TODAY).length,
      toGo = by(x => x.f?.state === 'held' && x.o.deliveryDate <= TODAY),
      short = by(x => x.f?.state === 'short'),
      tooLate = by(x => x.f?.state === 'road' && x.f.late);
    add(stopped.length, () => ({
      key: 'orders-stopped',
      tone: 'bad',
      text: `${arCount(stopped.length, ['طلب مجهّز', 'طلبان مجهّزان', 'طلبات مجهّزة', 'طلباً مجهّزة'])} من دفعة لا يجوز تسليمها الآن`,
      sub: `${buyersOf(stopped)}: أرجع الطلب ليُجهّز من دفعة أخرى`,
      to: goTo(stopped),
      cta: 'فتح الطلب',
    }));
    add(toPick.length, () => ({
      key: 'orders-pick',
      tone: missed ? 'bad' : 'warn',
      text: `${arCount(toPick.length, ['طلب واحد ينتظر التجهيز وموعده', 'طلبان ينتظران التجهيز وموعدهما', 'طلبات تنتظر التجهيز وموعدها', 'طلباً تنتظر التجهيز وموعدها'])} ${missed === toPick.length ? 'فات' : missed ? 'اليوم أو قبله' : 'اليوم'}`,
      sub: buyersOf(toPick),
      to: mayOpen(role, '/inventory/picking') ? '/inventory/picking' : goTo(toPick),
      cta: 'تجهيز الطلبات',
    }));
    if (sells) {
      add(toGo.length, () => ({
        key: 'orders-go',
        tone: toGo.some(o => o.deliveryDate < TODAY) ? 'warn' : 'info',
        text: `${arCount(toGo.length, ['طلب واحد جاهز ينتظر', 'طلبان جاهزان ينتظران', 'طلبات جاهزة تنتظر', 'طلباً جاهزة تنتظر'])} الفاتورة والتسليم`,
        sub: buyersOf(toGo),
        to: goTo(toGo),
        cta: 'إصدار الفاتورة',
      }));
      add(tooLate.length, () => ({
        key: 'orders-late',
        tone: 'warn',
        text: `${arCount(tooLate.length, ['طلب واحد تصل بضاعته', 'طلبان تصل بضاعتهما', 'طلبات تصل بضاعتها', 'طلباً تصل بضاعتها'])} بعد موعد التسليم`,
        sub: `${buyersOf(tooLate)}: أبلغ العميل بالموعد الجديد`,
        to: goTo(tooLate),
        cta: 'الطلبات',
      }));
    }
    add(short.length, () => {
      const pm = productMap(db);
      return {
        key: 'orders-short',
        tone: 'warn',
        text: `${arCount(short.length, ['طلب واحد تنقصه', 'طلبان تنقصهما', 'طلبات تنقصها', 'طلباً تنقصها'])} بضاعة، لا في المستودع ولا في الطريق`,
        sub: names([...shortages(db)].map(([id, n]) => `${pm.get(id)?.name} (${arCartons(n)})`)),
        to: goTo(short),
        cta: 'الطلبات',
      };
    });
    const quotes = db.quotes.map(q => ({ q, s: quoteState(db, q) })),
      quoteTo = (l: typeof quotes) => (l.length === 1 ? `/sales/quotes/${l[0].q.id}` : '/sales/orders?tab=quotes'),
      asked = (l: typeof quotes) => names(l.map(x => partyOf(db, x.q)?.name ?? x.q.id)),
      asks = quotes.filter(x => x.s === 'approval'),
      ending = quotes.filter(x => x.s === 'sent' && x.q.validTo <= addDays(TODAY, 2));
    if (can(role, 'sales', 'approve'))
      add(asks.length, () => ({
        key: 'quotes-ask',
        tone: 'warn',
        text: `${arCount(asks.length, ['عرض سعر واحد ينتظر', 'عرضا سعر ينتظران', 'عروض أسعار تنتظر', 'عرض سعر تنتظر'])} موافقتك على السعر`,
        sub: asked(asks),
        to: quoteTo(asks),
        cta: 'مراجعة السعر',
      }));
    add(ending.length, () => ({
      key: 'quotes-end',
      tone: 'info',
      text: `${arCount(ending.length, ['عرض سعر واحد بدون رد ينتهي', 'عرضا سعر بدون رد ينتهيان', 'عروض أسعار بدون رد تنتهي', 'عرض سعر بدون رد تنتهي'])} خلال يومين`,
      sub: `${asked(ending)}، ${ending.length > 1 ? 'أقربها' : 'آخر يوم'} ${fmtDateShort(ending.map(x => x.q.validTo).sort()[0])}`,
      to: quoteTo(ending),
      cta: 'متابعة العروض',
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
    const refused = (l: TaxDoc[]) => l.filter(d => d.zatca.status === 'rejected').length,
      notes = refused(db.creditNotes),
      rejected = refused(db.invoices) + notes;
    add(rejected, () => ({
      key: 'zatca',
      tone: 'bad',
      text: `${arCount(rejected, notes ? PAPERS : ['فاتورة واحدة', 'فاتورتان', 'فواتير', 'فاتورة'])} بحاجة تصحيح مع زاتكا`,
      sub: 'رُفضت وتحتاج إعادة إرسال',
      to: '/sales/invoices',
      cta: 'الفواتير',
    }));
    // They go out by themselves within seconds. An hour without an answer means that the server cannot reach the authority
    const stuck = db.zatca ? waitingDocs(db).filter(d => hoursOnWay(d.zatca) >= 1) : [],
      hours = Math.floor(Math.max(0, ...stuck.map(d => hoursOnWay(d.zatca))));
    add(stuck.length, () => ({
      key: 'zatca-wait',
      // A simplified invoice has to be there within a day
      tone: hours >= 12 ? 'bad' : 'warn',
      text: `${arCount(stuck.length, PAPERS)} لم تصل إلى زاتكا منذ ${arCount(hours, ['ساعة', 'ساعتين', 'ساعات', 'ساعة'])}`,
      sub: 'تأكد أن سيرفر الشركة متصل بالإنترنت',
      ...(mayTry(role, 'admin') ? { to: '/settings?tab=zatca', cta: 'حالة الربط' } : { to: '/sales/invoices', cta: 'الفواتير' }),
    }));

    // ---------- money ----------
    const { late, soon: near } = dueRows(db);
    add(late.length, () => ({
      key: 'late',
      tone: 'warn',
      text: `${arOwing(late.length)} ${money0(sumBy(late, x => x.total))} ر.س تجاوزت موعدها`,
      sub: `أقدم تأخير ${arDays(-Math.min(...late.map(x => x.days)))}`,
      to: '/customers/collection?tab=late',
      cta: 'المتابعة',
    }));
    add(near.length, () => ({
      key: 'near',
      tone: 'info',
      text: `${arCount(near.length, ['عميل واحد يستحق عليه', 'عميلان يستحق عليهما', 'عملاء يستحق عليهم', 'عميلاً يستحق عليهم'])} ${money0(sumBy(near, x => x.total))} ر.س خلال ${arDays(db.plan.remindDays)}`,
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

    // ---------- what the reps brought ----------
    const held = db.reps
      .map(rep => ({ rep, ...custody(db, rep.id) }))
      .filter(x => x.since && diffDays(TODAY, x.since) >= HELD_DAYS)
      .sort((a, b) => a.since!.localeCompare(b.since!));
    add(mayTry(role, 'repSettle') ? held.length : 0, () => ({
      key: 'custody',
      tone: 'warn',
      text: `${money0(sumBy(held, x => x.sum))} ر.س نقداً مع ${held.length > 1 ? arReps(held.length, 'of') : held[0].rep.name} لم تُسلّم للصندوق`,
      sub: `أقدمها منذ ${arDays(diffDays(TODAY, held[0].since!))}${held.length > 1 ? `: ${names(held.map(x => x.rep.name))}` : ''}`,
      // An accountant has no page of the reps, and takes it with a receipt
      to: mayOpen(role, '/distribution')
        ? `/distribution?rep=${held[0].rep.id}&tab=cash`
        : `/finance/vouchers/new?kind=receipt&party=${held[0].rep.id}`,
      cta: 'استلام العهدة',
    }));
    const opened = db.customers.filter(c => c.status === 'new');
    add(mayTry(role, 'customerStatus') ? opened.length : 0, () => ({
      key: 'opened',
      tone: 'info',
      text: `${arCount(opened.length, ['حساب جديد فتحه مندوب', 'حسابان جديدان فتحهما المناديب', 'حسابات جديدة فتحها المناديب', 'حساباً جديداً فتحها المناديب'])} بانتظار اعتمادك`,
      sub: names(opened.map(c => c.name)),
      to: opened.length > 1 ? '/customers?show=new' : `/customers/${opened[0].id}`,
      cta: 'المراجعة',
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
    return out.filter(a => mayOpen(role, a.to)).sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone));
  });
