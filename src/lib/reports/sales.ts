import { fmtMonth, monthKey } from '../dates';
import { num } from '../format';
import { sumBy } from '../num';
import { isRunning, offerLabel, offerResults } from '../offers';
import { customerMap, productMap, repMap } from '../selectors';
import { col, salesBy, salesTable, SALES_EMPTY, sar, type Report } from './kit';

const group = 'المبيعات',
  empty = SALES_EMPTY;
export const SALES_REPORTS: Report[] = [
  {
    id: 'prod',
    op: 'money',
    group,
    empty,
    title: 'المبيعات والربحية حسب الصنف',
    sub: 'أي صنف يربح وأيها يبيع فقط',
    period: true,
    run: (db, a, b) =>
      salesTable(
        salesBy(db, a, b, l => l.productId),
        k => productMap(db).get(k)?.name ?? k,
        'الصنف',
      ),
  },
  {
    id: 'cat',
    op: 'money',
    group,
    empty,
    title: 'المبيعات حسب الفئة',
    sub: 'حصة كل فئة من البيع والربح',
    period: true,
    run: (db, a, b) =>
      salesTable(
        salesBy(db, a, b, l => productMap(db).get(l.productId)?.category || 'بدون فئة'),
        k => k,
        'الفئة',
      ),
  },
  {
    id: 'cust',
    op: 'money',
    group,
    empty,
    title: 'المبيعات والربحية حسب العميل',
    sub: 'ترتيب العملاء بالربح الفعلي',
    period: true,
    run: (db, a, b) =>
      salesTable(
        salesBy(db, a, b, (_, i) => i.customerId),
        k => customerMap(db).get(k)?.name ?? k,
        'العميل',
      ),
  },
  {
    id: 'rep',
    op: 'money',
    group,
    empty,
    title: 'المبيعات والربحية حسب المندوب',
    sub: 'كم باع كل مندوب وبأي هامش',
    period: true,
    run: (db, a, b) =>
      salesTable(
        salesBy(db, a, b, (_, i) => i.repId ?? ''),
        k => (k ? (repMap(db).get(k)?.name ?? k) : 'المكتب ونقطة البيع'),
        'المندوب',
      ),
  },
  {
    id: 'city',
    op: 'money',
    group,
    empty,
    title: 'المبيعات حسب المدينة',
    sub: 'حصة كل مدينة من البيع والربح',
    period: true,
    run: (db, a, b) =>
      salesTable(
        salesBy(db, a, b, (_, i) => customerMap(db).get(i.customerId)?.city || 'بدون مدينة'),
        k => k,
        'المدينة',
      ),
  },
  {
    id: 'dist',
    op: 'money',
    group,
    empty,
    title: 'المبيعات حسب الحي',
    sub: 'أين تتركز المبيعات داخل المدينة',
    period: true,
    run: (db, a, b) =>
      salesTable(
        salesBy(db, a, b, (_, i) => {
          const c = customerMap(db).get(i.customerId);
          return [c?.city, c?.district].filter(Boolean).join('، ') || 'بدون عنوان';
        }),
        k => k,
        'الحي',
      ),
  },
  {
    id: 'type',
    op: 'money',
    group,
    empty,
    title: 'المبيعات حسب نوع العميل',
    sub: 'بقالات، سوبرماركت، جملة ومعارض',
    period: true,
    run: (db, a, b) =>
      salesTable(
        salesBy(db, a, b, (_, i) => customerMap(db).get(i.customerId)?.type ?? 'بدون نوع'),
        k => k,
        'النوع',
      ),
  },
  {
    id: 'month',
    op: 'money',
    group,
    empty: 'تظهر الأشهر بعد ترحيل أول فاتورة',
    title: 'المبيعات الشهرية',
    sub: 'اتجاه البيع والهامش',
    run: db => ({
      ...salesTable(
        salesBy(db, '0', '9', (_, i) => monthKey(i.date)).sort((a, b) => a[0].localeCompare(b[0])),
        fmtMonth,
        'الشهر',
      ),
      chart: { col: 3, kind: 'bar' },
    }),
  },
  {
    id: 'offer',
    op: 'money',
    group,
    empty: 'تظهر النتائج بعد إضافة عرض وبيع أصنافه في فواتير',
    title: 'نتائج العروض',
    sub: 'ما باعه كل عرض وما كلّف من كراتين مجانية',
    run: db => {
      const done = offerResults(db),
        rows = db.promotions
          .map(p => ({ p, x: done.get(p.id) ?? { cartons: 0, free: 0, net: 0, invoices: 0, customers: 0 } }))
          .sort((a, b) => b.x.net - a.x.net);
      return {
        cols: [
          col('العرض'),
          col('الشرط'),
          col('من', 'date'),
          col('إلى', 'date'),
          col('الحالة'),
          col('الكراتين', 'num'),
          col('منها مجاناً', 'num'),
          col('الفواتير', 'num'),
          col('العملاء', 'num'),
          col('صافي المبيعات', 'money'),
        ],
        rows: rows.map(({ p, x }) => [
          p.name,
          offerLabel(p),
          p.from,
          p.to,
          isRunning(p) ? 'سارٍ' : p.status === 'scheduled' ? 'مجدول' : 'انتهى',
          x.cartons,
          x.free,
          x.invoices,
          x.customers,
          x.net,
        ]),
        chart: { col: 9 },
        kpis: [
          sar(
            'مبيعات العروض',
            sumBy(rows, r => r.x.net),
          ),
          { l: 'كراتين مباعة', v: num(sumBy(rows, r => r.x.cartons)) },
          { l: 'كراتين مجانية', v: num(sumBy(rows, r => r.x.free)) },
          { l: 'عروض سارية', v: num(db.promotions.filter(p => isRunning(p)).length) },
        ],
        note: 'محسوبة من أسطر الفواتير التي تحمل العرض نفسه، فلا تُجمع مع مبيعات المندوب مرة ثانية.',
      };
    },
  },
];
