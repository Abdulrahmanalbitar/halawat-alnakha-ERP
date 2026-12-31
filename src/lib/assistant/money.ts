import { arCount, arOwing, arDays } from '../ar';
import { openingCash } from '../accounts';
import { TODAY, addDays, diffDays, fmtDate, fmtMonth, monthKey, addMonths, monthEnd, monthStart, relDays } from '../dates';
import { sendsPapers, unanswered } from '../einvoice/paper';
import { compact, money, money0, num, pct } from '../format';
import { sumBy } from '../num';
import {
  billsOut,
  cashPosition,
  collectionsBetween,
  customerMap,
  firstDay,
  outstanding,
  productMap,
  salesBetween,
  supplierMap,
} from '../selectors';
import { quarter, vatReturn } from '../vat';
import type { Rule } from './kit';

const collected: Rule = ({ db, has }) => {
  if (!has('حصلنا', 'قبضنا', 'المقبوض', 'محصل')) return;
  const month = monthStart(monthKey(TODAY)),
    m = [
      ['اليوم', collectionsBetween(db, TODAY, TODAY)],
      ['آخر 7 أيام', collectionsBetween(db, addDays(TODAY, -6), TODAY)],
      ['هذا الشهر', collectionsBetween(db, month, TODAY)],
    ] as const;
  return {
    text: `قبضنا من العملاء ${money0(m[2][1])} ر.س هذا الشهر، شاملة البيع النقدي وسندات القبض مع الضريبة.`,
    kpis: m.map(([l, v]) => ({ l, v: `${money0(v)} ر.س` })),
    links: [{ label: 'التحصيل حسب المندوب', to: '/reports?r=coll' }],
  };
};
const overdue: Rule = ({ db, has }) => {
  if (!has('متاخر', 'ديون', 'ذمم', 'ما دفع', 'مديون', 'تحصيل', 'مين عليه')) return;
  const o = outstanding(db),
    m = new Map<string, { v: number; d: number }>();
  for (const i of db.invoices) {
    const v = o.get(i.id) ?? 0;
    if (v <= 0.01 || i.dueDate >= TODAY) continue;
    const x = m.get(i.customerId) ?? { v: 0, d: 0 };
    m.set(i.customerId, { v: x.v + v, d: Math.max(x.d, diffDays(TODAY, i.dueDate)) });
  }
  const l = [...m].sort((a, b) => b[1].v - a[1].v),
    links = [{ label: 'التحصيل والتذكير', to: '/customers/collection?tab=late' }];
  if (!l.length) return { text: 'لا يوجد عملاء متأخرون بالدفع.', links };
  return {
    text: `${arOwing(l.length)} مبالغ متأخرة مجموعها ${money0(sumBy(l, x => x[1].v))} ر.س${l.length > 8 ? '. هؤلاء أكبرهم' : ''}:`,
    table: {
      head: ['العميل', 'المتأخر', 'أقدم تأخير'],
      rows: l.slice(0, 8).map(([k, x]) => [customerMap(db).get(k)!.name, money0(x.v), arDays(x.d)]),
    },
    links,
  };
};
const cash: Rule = ({ db, has }) => {
  if (!has('سيوله', 'رصيد البنك', 'البنك', 'كاش', 'الصندوق', 'نقد')) return;
  const c = cashPosition(db);
  if (!c.total && db.mode === 'company' && !openingCash(db).size)
    return {
      text: 'لم تُدخل أرصدة الصندوق والبنوك بعد. اكتب الموجود يوم بدء العمل، وبعدها يتحرك الرصيد مع كل سند وفاتورة.',
      links: [{ label: 'إدخال الأرصدة', to: '/finance/banks?open=1', primary: true, op: 'openBalances' }],
    };
  return {
    text: `السيولة الآن ${money0(c.total)} ر.س.`,
    table: { head: ['الحساب', 'الرصيد'], rows: c.rows.map(r => [r.name, money(r.balance)]) },
    links: [{ label: 'البنوك والصندوق', to: '/finance/banks' }],
  };
};
const cheques: Rule = ({ db, word }) => {
  if (!word('شيك', 'شيكات', 'شيكين')) return;
  const count = (n: number) => arCount(n, ['شيك واحد', 'شيكان', 'شيكات', 'شيكاً']),
    all = db.vouchers.filter(v => v.kind === 'receipt' && v.method === 'cheque'),
    held = all
      .filter(v => v.chequeStatus === 'collecting')
      .sort((a, b) => (a.chequeDue ?? a.date).localeCompare(b.chequeDue ?? b.date)),
    back = all.filter(v => v.chequeStatus === 'bounced'),
    links = [{ label: 'الشيكات', to: '/finance/banks?tab=cheques' }],
    note = back.length ? ` والمرتجع من البنك ${count(back.length)} بقيمة ${money0(sumBy(back, v => v.amountSar))} ر.س.` : '';
  if (!held.length) return { text: `لا توجد شيكات تحت التحصيل.${note}`, links };
  return {
    text: `${count(held.length)} تحت التحصيل بقيمة ${money0(sumBy(held, v => v.amountSar))} ر.س.${note}`,
    table: {
      head: ['العميل', 'الموعد', 'المبلغ'],
      rows: held.slice(0, 8).map(v => {
        const d = v.chequeDue ?? v.date;
        return [v.partyName, `${fmtDate(d)} (${relDays(diffDays(d, TODAY))})`, money0(v.amountSar)];
      }),
    },
    links,
  };
};
const supplierDues: Rule = ({ db, has }) => {
  if (!has('علينا', 'ندفع', 'مورد', 'مستحقات')) return;
  const o = billsOut(db),
    l = db.bills.filter(b => (o.get(b.id) ?? 0) > 0.01).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    links = [{ label: 'ذمم الموردين', to: '/finance/payables' }];
  if (!l.length) return { text: 'لا توجد مبالغ مستحقة للموردين.', links };
  return {
    text: `علينا ${money0(sumBy(l, b => o.get(b.id)!))} ر.س للموردين. أقرب المستحقات:`,
    table: {
      head: ['المورد', 'الاستحقاق', 'المبلغ'],
      rows: l.slice(0, 7).map(b => [supplierMap(db).get(b.supplierId)!.name, fmtDate(b.dueDate), money0(o.get(b.id)!)]),
    },
    links,
  };
};
const RUN = { draft: 'مسودة تنتظر الاعتماد', approved: 'معتمد وبانتظار الصرف', paid: 'مصروف' };
const payroll: Rule = ({ db, has }) => {
  if (!has('راتب', 'رواتب')) return;
  const r = db.payroll.at(-1),
    links = [{ label: 'الرواتب', to: '/hr/payroll' }];
  if (!r) return { text: 'لم يُجهّز أي مسير رواتب بعد. أضف الموظفين ثم جهّز مسير الشهر من صفحة الرواتب.', links };
  return {
    text: `صافي مسير ${fmtMonth(r.month)} هو ${money0(sumBy(r.lines, l => l.net))} ر.س لـ ${arCount(r.lines.length, ['موظف واحد', 'موظفين', 'موظفين', 'موظفاً'])}، وحالته ${RUN[r.status]}.`,
    links,
  };
};
const vat: Rule = ({ db, has }) => {
  if (!has('ضريب', 'زاتكا', 'فاتوره مرفوض')) return;
  const q = quarter(TODAY),
    { due } = vatReturn(db, q),
    linked = sendsPapers(db),
    bad = [...db.invoices, ...db.creditNotes].filter(
      d => d.zatca.status === 'rejected' || (d.zatca.status === 'pending' && (!db.zatca || unanswered(d.zatca))),
    );
  return {
    text:
      `ضريبة ${q.label} حتى اليوم ${due < 0 ? `رصيد لك بقيمة ${money(-due)} ر.س` : `${money(due)} ر.س مستحقة`}، وآخر موعد لتقديم الإقرار ${fmtDate(q.due)}.` +
      (linked
        ? bad.length
          ? ` وعندك ${arCount(bad.length, ['فاتورة واحدة تحتاج', 'فاتورتان تحتاجان', 'فواتير تحتاج', 'فاتورة تحتاج'])} متابعة مع زاتكا:`
          : ' وكل الفواتير مقبولة في زاتكا.'
        : db.zatca
          ? ' الفواتير تصدر من هنا ضريبية برمز QR، ولم تُربط بزاتكا بعد.'
          : ' النظام لم يُربط بزاتكا بعد، فالفواتير هنا نسخ داخلية ولا تُرسل إلى الهيئة.'),
    table:
      linked && bad.length
        ? {
            head: ['الفاتورة', 'العميل', 'الحالة'],
            rows: bad.map(i => [i.id, customerMap(db).get(i.customerId)!.name, i.zatca.error ?? 'بانتظار الإرسال']),
          }
        : undefined,
    links: [
      { label: 'إقرار الضريبة', to: '/finance/vat' },
      { label: 'الفواتير', to: '/sales/invoices' },
    ],
  };
};
const best: Rule = ({ db, has }) => {
  if (!has('افضل', 'اكثر', 'اعلي', 'مبيعا ')) return;
  const m = new Map<string, { n: number; q: number }>(),
    from = addDays(TODAY, -30);
  for (const i of db.invoices)
    if (i.date > from && i.status === 'posted')
      for (const l of i.lines) {
        const x = m.get(l.productId) ?? { n: 0, q: 0 };
        m.set(l.productId, { n: x.n + l.qty * l.price * (1 - l.discPct / 100), q: x.q + l.qty });
      }
  const l = [...m].sort((a, b) => b[1].n - a[1].n).slice(0, 7),
    links = [{ label: 'تقرير الأصناف', to: '/reports?r=prod' }],
    name = (k: string) => productMap(db).get(k)!.name;
  if (!l.length) return { text: 'لا توجد مبيعات في آخر 30 يوماً، فلا يوجد ترتيب للأصناف بعد.', links };
  return {
    text: `الأكثر مبيعاً آخر 30 يوماً: ${name(l[0][0])}.`,
    table: { head: ['الصنف', 'كراتين', 'المبيعات'], rows: l.map(([k, x]) => [name(k), num(x.q), money0(x.n)]) },
    links,
  };
};
const sales: Rule = ({ db, has }) => {
  if (!has('مبيع', 'بعنا', 'ربح', 'ارباح', 'هامش', 'بيع')) return;
  const month = monthKey(TODAY),
    last = addMonths(month, -1),
    day = Number(TODAY.slice(8)) - 1,
    same = addDays(monthStart(last), day);
  const [l, a, b, pa, pb, than] = has('امس', 'مبارح')
    ? ['أمس', addDays(TODAY, -1), addDays(TODAY, -1), addDays(TODAY, -8), addDays(TODAY, -8), 'نفس اليوم الأسبوع الماضي']
    : has('اسبوع')
      ? ['آخر 7 أيام', addDays(TODAY, -6), TODAY, addDays(TODAY, -13), addDays(TODAY, -7), 'الأيام السبعة قبلها']
      : has('اليوم')
        ? ['اليوم', TODAY, TODAY, addDays(TODAY, -7), addDays(TODAY, -7), 'نفس اليوم الأسبوع الماضي']
        : has('الشهر الماضي', 'الشهر السابق', 'الشهر الفا')
          ? [
              `في ${fmtMonth(last)}`,
              monthStart(last),
              monthEnd(last),
              monthStart(addMonths(last, -1)),
              monthEnd(addMonths(last, -1)),
              'الشهر الذي قبله',
            ]
          : has('الشهر', 'شهر')
            ? [
                'هذا الشهر',
                monthStart(month),
                TODAY,
                monthStart(last),
                same > monthEnd(last) ? monthEnd(last) : same,
                'نفس الأيام من الشهر الماضي',
              ]
            : ['آخر 30 يوماً', addDays(TODAY, -29), TODAY, addDays(TODAY, -59), addDays(TODAY, -30), 'الثلاثين يوماً قبلها'];
  const s = salesBetween(db, a, b),
    p = salesBetween(db, pa, pb),
    links = [{ label: 'تقارير المبيعات', to: '/reports' }];
  if (!s.count && !s.net) return { text: `لا توجد مبيعات مسجلة ${l}.`, links };
  // a company in its first weeks has nothing fair to compare with
  const change = p.net > 0 && pa >= firstDay(db) ? (s.net - p.net) / p.net : undefined;
  return {
    text: `صافي المبيعات ${l} ${money0(s.net)} ر.س${change === undefined ? '' : `، ${change >= 0 ? 'أعلى' : 'أقل'} من ${than} بنسبة ${pct(Math.abs(change), 0)}`}.`,
    kpis: [
      { l: 'مجمل الربح', v: `${compact(s.net - s.cost)} ر.س` },
      { l: 'الهامش', v: pct(s.margin) },
      { l: 'الفواتير', v: num(s.count) },
    ],
    links,
  };
};
export const MONEY_RULES = { collected, overdue, cheques, cash, supplierDues, payroll, vat, best, sales };
