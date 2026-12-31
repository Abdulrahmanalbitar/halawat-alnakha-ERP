import type { Quote } from '../../data/types';
import { diffDays } from '../dates';
import { num, pct } from '../format';
import { sumBy } from '../num';
import { ORDER_STATE, cartonsIn, fillOf, isOpen, leftOn, partyOf, quoteState, totalsOf } from '../salesOrders';
import { customerMap, repMap } from '../selectors';
import { col, sar, type Report } from './kit';

const group = 'المبيعات',
  op = 'sales.view',
  net = (x: Pick<Quote, 'lines'>) => totalsOf(x.lines).net;
/** A quote that ran out counts with the ones that were closed for the same reason. */
const NO_ANSWER = 'لم يرد على العرض';
export const ORDER_REPORTS: Report[] = [
  {
    id: 'order',
    op,
    group,
    title: 'الطلبات المفتوحة',
    sub: 'موعد كل طلب، وهل بضاعته موجودة',
    empty: 'لا توجد طلبات مفتوحة الآن',
    run: db => {
      const list = db.orders
          .filter(isOpen)
          .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate) || a.id.localeCompare(b.id))
          .map(o => ({ o, f: fillOf(db, o)! })),
        missing = sumBy(list, x => x.f.missing);
      return {
        cols: [
          col('الطلب'),
          col('العميل'),
          col('المندوب'),
          col('التسليم', 'date'),
          col('الحالة'),
          col('كراتين', 'num'),
          col('في المستودع', 'num'),
          col('في الطريق', 'num'),
          col('ناقص', 'num'),
          col('قبل الضريبة', 'money'),
        ],
        rows: list.map(({ o, f }) => [
          o.id,
          customerMap(db).get(o.customerId)?.name ?? '',
          repMap(db).get(o.repId)?.name ?? '',
          o.deliveryDate,
          ORDER_STATE[o.status].label,
          f.all,
          f.here,
          f.all - f.here - f.missing,
          f.missing,
          net(o),
        ]),
        kpis: [
          { l: 'طلبات مفتوحة', v: num(list.length) },
          sar(
            'قيمتها',
            sumBy(list, x => net(x.o)),
          ),
          { l: 'جاهزة للتسليم', v: num(list.filter(x => x.o.status === 'ready').length) },
          { l: 'كراتين ناقصة', v: num(missing) },
        ],
        note: 'الناقص ليس في المستودع ولا مع شاحنة قادمة، بعد حصة الطلبات التي قبله بالموعد.',
      };
    },
  },
  {
    id: 'ontime',
    op,
    group,
    title: 'الالتزام بمواعيد التسليم',
    sub: 'كم طلب خرج في موعده، وكم أخذ من يوم تسجيله',
    empty: 'تظهر النتائج بعد تسليم طلبات في هذه الفترة',
    period: true,
    run: (db, a, b) => {
      const list = db.orders
          .filter(o => o.status === 'delivered')
          .map(o => ({ o, left: leftOn(o) }))
          .filter(x => x.left >= a && x.left <= b)
          .sort((x, y) => y.left.localeCompare(x.left) || y.o.id.localeCompare(x.o.id))
          .map(x => ({ ...x, late: Math.max(0, diffDays(x.left, x.o.deliveryDate)), took: diffDays(x.left, x.o.date) })),
        good = list.filter(x => !x.late).length;
      return {
        cols: [
          col('الطلب'),
          col('العميل'),
          col('المندوب'),
          col('سُجّل', 'date'),
          col('الموعد', 'date'),
          col('خرج', 'date'),
          col('أيام التأخير', 'num'),
          col('كراتين', 'num'),
          col('قبل الضريبة', 'money'),
        ],
        rows: list.map(({ o, left, late }) => [
          o.id,
          customerMap(db).get(o.customerId)?.name ?? '',
          repMap(db).get(o.repId)?.name ?? '',
          o.date,
          o.deliveryDate,
          left,
          late,
          cartonsIn(o.lines),
          net(o),
        ]),
        kpis: [
          { l: 'طلبات سُلّمت', v: num(list.length) },
          { l: 'في موعدها', v: list.length ? pct(good / list.length, 0) : '—' },
          { l: 'متأخرة', v: num(list.length - good) },
          { l: 'من الطلب للتسليم', v: list.length ? (sumBy(list, x => x.took) / list.length).toFixed(1) : '—', u: 'يوم' },
        ],
      };
    },
  },
  {
    id: 'quote',
    op,
    group,
    title: 'نتائج عروض الأسعار',
    sub: 'كم عرض أرسل كل مندوب، وكم منها صار طلباً',
    empty: 'تظهر النتائج بعد إرسال عروض أسعار في هذه الفترة',
    period: true,
    run: (db, a, b) => {
      const list = db.quotes
          .filter(q => q.date >= a && q.date <= b)
          .map(q => ({ q, s: quoteState(db, q) }))
          .filter(x => x.s !== 'draft' && x.s !== 'approval'),
        by = (rep: string) => {
          const l = list.filter(x => (x.q.repId ?? '') === rep),
            won = l.filter(x => x.s === 'accepted'),
            lost = l.filter(x => x.s === 'refused' || x.s === 'expired');
          return { rep, l, won, lost, open: l.length - won.length - lost.length };
        },
        rows = [...new Set(list.map(x => x.q.repId ?? ''))]
          .map(by)
          .sort((x, y) => y.won.length - x.won.length || y.l.length - x.l.length),
        won = sumBy(rows, x => x.won.length),
        closed = won + sumBy(rows, x => x.lost.length);
      return {
        cols: [
          col('المندوب'),
          col('أُرسلت', 'num'),
          col('صارت طلباً', 'num'),
          col('لم تتم', 'num'),
          col('تنتظر الرد', 'num'),
          col('نسبة القبول', 'pct'),
          col('قيمة المقبول', 'money'),
        ],
        rows: rows.map(x => [
          x.rep ? (repMap(db).get(x.rep)?.name ?? x.rep) : 'بدون مندوب',
          x.l.length,
          x.won.length,
          x.lost.length,
          x.open,
          x.won.length + x.lost.length ? x.won.length / (x.won.length + x.lost.length) : '',
          sumBy(x.won, y => net(y.q)),
        ]),
        chart: { col: 6 },
        kpis: [
          { l: 'عروض أُرسلت', v: num(list.length) },
          { l: 'صارت طلبات', v: num(won) },
          { l: 'نسبة القبول', v: closed ? pct(won / closed, 0) : '—' },
          sar(
            'قيمة المقبول',
            sumBy(rows, x => sumBy(x.won, y => net(y.q))),
          ),
        ],
        note: 'نسبة القبول من العروض التي انتهى أمرها، ولا تدخل فيها العروض التي ما زالت تنتظر الرد.',
      };
    },
  },
  {
    id: 'lost',
    op,
    group,
    title: 'أسباب رفض عروض الأسعار',
    sub: 'لماذا لم يشترِ العميل، وكم كانت قيمة العرض',
    empty: 'تظهر الأسباب بعد إغلاق عروض لم تتم في هذه الفترة',
    period: true,
    run: (db, a, b) => {
      const m = new Map<string, { n: number; net: number; who: string }>(),
        list = db.quotes.filter(q => q.date >= a && q.date <= b && ['refused', 'expired'].includes(quoteState(db, q)));
      for (const q of list) {
        const why = quoteState(db, q) === 'expired' ? NO_ANSWER : q.reason?.trim() || 'بدون سبب مكتوب',
          x = m.get(why) ?? { n: 0, net: 0, who: partyOf(db, q)?.name ?? '' };
        x.n++;
        x.net += net(q);
        m.set(why, x);
      }
      const rows = [...m].sort((x, y) => y[1].n - x[1].n || y[1].net - x[1].net);
      return {
        cols: [col('السبب'), col('العروض', 'num'), col('الحصة', 'pct'), col('قيمتها قبل الضريبة', 'money'), col('آخر عميل قاله')],
        rows: rows.map(([why, x]) => [why, x.n, x.n / list.length, x.net, x.who]),
        chart: { col: 1 },
        kpis: [
          { l: 'عروض لم تتم', v: num(list.length) },
          sar('قيمتها', sumBy(list, net)),
          { l: 'لم يرد العميل', v: num(m.get(NO_ANSWER)?.n ?? 0) },
        ],
        note: 'العرض الذي انتهت مدته ولم يُغلق يُحسب مع «لم يرد على العرض».',
      };
    },
  },
];
