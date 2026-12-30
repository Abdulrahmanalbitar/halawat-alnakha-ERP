import { landedCost } from '../../data/engine';
import { arDays, arItems } from '../ar';
import { diffDays } from '../dates';
import { num, pct } from '../format';
import { sumBy } from '../num';
import { BUCKET_LABEL, batchMap, expiryRows, productMap, stockByProduct, supplierMap } from '../selectors';
import { MOVE_CLASS, turnover } from '../stock';
import { col, sar, type Cell, type Report } from './kit';

const LOST = 'ناقص أو تالف في الشحن';
const STOCK_EMPTY = 'تظهر الأصناف بعد إدخال رصيد المستودع أو استلام بضاعة';
export const GOODS_REPORTS: Report[] = [
  {
    id: 'val',
    op: 'cost',
    group: 'المخزون',
    title: 'تقييم المخزون',
    sub: 'الكمية والقيمة بالتكلفة الواصلة',
    empty: STOCK_EMPTY,
    run: db => {
      const s = stockByProduct(db),
        rows = db.products
          .map(p => ({ p, x: s.get(p.id)! }))
          .filter(r => r.x.qty > 0)
          .sort((a, b) => b.x.value - a.x.value);
      return {
        cols: [
          col('الصنف'),
          col('الفئة'),
          col('الكمية', 'num'),
          col('متوسط التكلفة', 'money'),
          col('القيمة بالتكلفة', 'money'),
          col('القيمة بسعر الجملة', 'money'),
        ],
        rows: rows.map(({ p, x }) => [p.name, p.category, x.qty, x.value / x.qty, x.value, x.qty * p.priceWholesale]),
        chart: { col: 4 },
        kpis: [
          sar(
            'قيمة المخزون',
            sumBy(rows, r => r.x.value),
          ),
          sar(
            'بسعر الجملة',
            sumBy(rows, r => r.x.qty * r.p.priceWholesale),
          ),
          { l: 'الكراتين', v: num(sumBy(rows, r => r.x.qty)) },
          { l: 'الأصناف', v: num(rows.length) },
        ],
      };
    },
  },
  {
    id: 'exp',
    op: 'inventory.view',
    group: 'المخزون',
    title: 'تواريخ صلاحية كل الدفعات',
    sub: 'من الأقرب انتهاءً مع القيمة المعرّضة',
    empty: STOCK_EMPTY,
    run: db => {
      const e = expiryRows(db),
        pending = db.pendingStock?.length ?? 0;
      return {
        cols: [
          col('الصنف'),
          col('الدفعة'),
          col('الإنتاج', 'date'),
          col('الانتهاء', 'date'),
          col('باقي (يوم)', 'num'),
          col('الشريحة'),
          col('الكمية', 'num'),
          col('القيمة', 'money'),
        ],
        rows: e.map(x => [
          x.p.name,
          x.b.lot,
          x.b.productionUnknown ? '' : x.b.productionDate,
          x.b.expiryDate,
          x.days,
          BUCKET_LABEL[x.bucket],
          x.b.qty,
          x.b.qty * x.b.unitCost,
        ]),
        kpis: (['expired', 'd30', 'd60', 'd90'] as const).map(k =>
          sar(
            BUCKET_LABEL[k],
            sumBy(
              e.filter(x => x.bucket === k),
              x => x.b.qty * x.b.unitCost,
            ),
          ),
        ),
        note: pending
          ? `${arItems(pending)} بدون تاريخ صلاحية ليست في هذا التقرير. اكتب تواريخها من شاشة استلام البضاعة.`
          : undefined,
      };
    },
  },
  {
    id: 'turn',
    op: 'inventory.view',
    group: 'المخزون',
    title: 'دوران الأصناف وكفاية المخزون',
    sub: 'حركة آخر 30 يوماً: السريع والراكد وكم يوماً يكفي',
    empty: STOCK_EMPTY,
    run: db => {
      const rows = turnover(db, 30)
        .filter(x => x.opening || x.received || x.balance)
        .sort((a, b) => b.sold - a.sold);
      const count = (k: keyof typeof MOVE_CLASS) => ({
        l: MOVE_CLASS[k].label,
        v: num(rows.filter(x => x.cls === k).length),
      });
      return {
        cols: [
          col('الصنف'),
          col('أول المدة', 'num'),
          col('وارد', 'num'),
          col('مباع', 'num'),
          col('مرتجع وتسويات', 'num'),
          col('الرصيد', 'num'),
          col('نسبة الدوران', 'pct'),
          col('التصنيف'),
          col('يكفي (يوم)', 'num'),
          col('كمية الطلب المقترحة', 'num'),
          col('القيمة', 'money'),
        ],
        rows: rows.map(x => [
          x.p.name,
          x.opening,
          x.received,
          x.sold,
          x.other,
          x.balance,
          x.rate,
          MOVE_CLASS[x.cls].label,
          x.daily ? Math.floor(x.sellable / x.daily) : '',
          x.suggested,
          x.value,
        ]),
        chart: { col: 3 },
        kpis: [count('fast'), count('medium'), count('slow'), count('idle')],
        note: 'نسبة الدوران هي المباع من كل ما كان متاحاً في الفترة. الكمية المقترحة تغطي مدة التوريد وأسبوعاً احتياطياً.',
      };
    },
  },
  {
    id: 'loss',
    op: 'inventory.view',
    group: 'المخزون',
    title: 'الهالك والمرتجعات',
    sub: 'ما رجع أو أُتلف ولماذا',
    empty: 'لا مرتجعات ولا إتلاف في هذه الفترة',
    period: true,
    run: (db, a, b) => {
      const pm = productMap(db),
        bm = batchMap(db),
        name = (id: string) => pm.get(id)?.name ?? id,
        rows: Cell[][] = [
          ...db.creditNotes
            .filter(c => c.date >= a && c.date <= b)
            .flatMap(c =>
              c.lines.map(l => [
                c.date,
                name(l.productId),
                c.restock ? 'مرتجع سليم' : 'مرتجع تالف',
                c.reason,
                l.qty,
                l.qty * l.price * (1 - l.discPct / 100),
              ]),
            ),
          ...db.moves
            .filter(m => m.kind === 'dispose' && m.date >= a && m.date <= b)
            .map(m => [
              m.date,
              name(m.productId),
              'إتلاف',
              m.ref,
              Math.abs(m.qty),
              Math.abs(m.qty) * (bm.get(m.batchId)?.unitCost ?? 0),
            ]),
          ...db.shipments
            .filter(s => s.deliveredDate && s.deliveredDate >= a && s.deliveredDate <= b)
            .flatMap(s =>
              (s.count?.lines ?? [])
                .filter(l => l.lost > 0)
                .map(l => [s.deliveredDate!, name(l.productId), LOST, `الشحنة ${s.id}`, l.lost, l.lost * l.unitCost]),
            ),
        ];
      const total = (kind: string) =>
        sumBy(
          rows.filter(r => r[2] === kind),
          r => Number(r[5]),
        );
      return {
        cols: [col('التاريخ', 'date'), col('الصنف'), col('النوع'), col('السبب'), col('الكمية', 'num'), col('القيمة', 'money')],
        rows: rows.sort((x, y) => String(y[0]).localeCompare(String(x[0]))),
        kpis: [
          sar('مرتجع سليم', total('مرتجع سليم')),
          sar('مرتجع تالف', total('مرتجع تالف')),
          sar('إتلاف بالتكلفة', total('إتلاف')),
          ...(total(LOST) ? [sar(LOST, total(LOST))] : []),
        ],
        note: 'المرتجع بسعر البيع قبل الضريبة، والإتلاف والنقص بالتكلفة الواصلة.',
      };
    },
  },
  {
    id: 'ship',
    op: 'cost',
    group: 'المشتريات',
    title: 'التكلفة الواصلة لكل شحنة',
    sub: 'بضاعة ونقل وجمارك للكرتونة',
    empty: 'تظهر الشحنات بعد تسجيل أول شحنة بأصنافها',
    run: db => ({
      cols: [
        col('الشحنة'),
        col('المورد'),
        col('الكراتين', 'num'),
        col('قيمة البضاعة', 'money'),
        col('التكاليف المضافة', 'money'),
        col('نسبة الإضافة', 'pct'),
        col('الكرتونة الواصلة', 'money'),
      ],
      rows: db.shipments
        .filter(s => s.pallets.length)
        .map(s => {
          const r = landedCost(db, s).rows,
            goods = sumBy(r, x => x.valueSar),
            added = sumBy(r, x => x.unitCost * x.cartons) - goods,
            n = sumBy(r, x => x.cartons);
          return [
            s.id,
            supplierMap(db).get(s.supplierId)?.name ?? '',
            n,
            goods,
            added,
            goods ? added / goods : 0,
            n ? (goods + added) / n : 0,
          ];
        }),
      chart: { col: 6 },
    }),
  },
  {
    id: 'trip',
    op: 'shipments.view|purchasing.view',
    group: 'المشتريات',
    title: 'رحلات الشحنات',
    sub: 'مدة كل رحلة وتأخرها عن موعدها، والناقص والتالف عند الاستلام',
    empty: 'تظهر الرحلات بعد استلام أول شحنة في المستودع',
    run: db => {
      const done = db.shipments.filter(s => s.deliveredDate),
        days = done.map(s => diffDays(s.deliveredDate!, s.departDate)),
        late = done.map(s => Math.max(0, diffDays(s.deliveredDate!, s.stages.at(-1)!.planned.slice(0, 10)))),
        lost = done.map(s => sumBy(s.count?.lines ?? [], l => l.lost)),
        cartons = sumBy(done, s => s.cartons);
      return {
        cols: [
          col('الشحنة'),
          col('المورد'),
          col('الانطلاق', 'date'),
          col('الاستلام', 'date'),
          col('أيام الرحلة', 'num'),
          col('أيام التأخير', 'num'),
          col('الكراتين', 'num'),
          col('ناقص وتالف', 'num'),
        ],
        rows: done.map((s, i) => [
          s.id,
          supplierMap(db).get(s.supplierId)?.name ?? '',
          s.departDate,
          s.deliveredDate!,
          days[i],
          late[i],
          s.cartons,
          lost[i],
        ]),
        kpis: done.length
          ? [
              { l: 'متوسط الرحلة', v: arDays(Math.round(sumBy(days, d => d) / done.length)) },
              { l: 'وصلت في موعدها', v: pct(late.filter(d => !d).length / done.length, 0) },
              { l: 'ناقص وتالف', v: pct(cartons ? sumBy(lost, n => n) / cartons : 0) },
            ]
          : undefined,
        chart: { col: 4 },
      };
    },
  },
  {
    id: 'supp',
    op: 'purchasing.view',
    group: 'المشتريات',
    title: 'تقييم الموردين',
    sub: 'الالتزام والجودة وحجم التعامل',
    empty: 'أضف موردي البضاعة أولاً من شاشة الموردين',
    run: db => ({
      cols: [
        col('المورد'),
        col('المدينة'),
        col('الأوامر', 'num'),
        col('قيمة الأوامر ($)', 'num'),
        col('الالتزام بالموعد', 'pct'),
        col('الجودة', 'pct'),
        col('التوريد (يوم)', 'num'),
      ],
      rows: db.suppliers
        .filter(s => s.kind === 'goods')
        .map(s => {
          const p = db.pos.filter(x => x.supplierId === s.id);
          return [
            s.name,
            s.city,
            p.length,
            Math.round(sumBy(p, x => sumBy(x.lines, l => l.qty * l.priceUsd))),
            s.onTimePct || '',
            s.qualityPct || '',
            s.leadDays,
          ];
        }),
      chart: { col: 3 },
    }),
  },
];
