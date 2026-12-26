import type { DB } from '../data/types';
import { agingBuckets } from '../data/engine';
import { TODAY, addDays, diffDays, fmtDate, relDays } from './dates';
import { compact, money, money0, num, pct } from './format';
import { arCount, arCustomers, arDays } from './ar';
import {
  billsOut,
  cashPosition,
  custBalances,
  customerMap,
  docExpiry,
  expiryRows,
  outstanding,
  productMap,
  repCash,
  salesBetween,
  stockByProduct,
  supplierMap,
  velocity,
  isHeld,
} from './selectors';

export interface Answer {
  text: string;
  kpis?: { l: string; v: string }[];
  table?: { head: string[]; rows: (string | number)[][] };
  links?: { label: string; to: string; primary?: boolean }[];
  /** The rules found no matching question. */
  unknown?: boolean;
}
const norm = (s: string) =>
  s
    .replace(/[\u064B-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[؟?،,.!]/g, ' ')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase();
/** Best entity whose distinctive words all appear in the question. */
function find<T extends { name: string }>(q: string, list: T[]): T | undefined {
  let best: T | undefined,
    score = 0;
  const words = q.split(/\s+/);
  for (const x of list) {
    const w = norm(x.name)
      .split(/[\s\-()]+/)
      .filter(
        k => k.length > 2 && !/^(مصنع|معمل|شركه|مصانع|مكتب|مؤسسه|اسواق|بقاله|تموينات|هايبر|مقصف|مدارس|محطه|صيدليه)$/.test(k),
      );
    if (!w.length) continue;
    const hit = w.filter(k =>
        words.some(
          z => z === k || z === k.replace(/^ال/, '') || (z.length > k.length && z.length - k.length <= 2 && z.endsWith(k)),
        ),
      ).length,
      full = q.includes(norm(x.name)) ? 5 : 0;
    const s = hit === w.length ? hit + full : hit >= 2 ? hit - 0.5 : 0;
    if (s > score) {
      score = s;
      best = x;
    }
  }
  return best;
}
const has = (q: string, ...w: string[]) => w.some(k => q.includes(k));

/** Asks for a reason, an opinion or a plan, so a rule that reads out one figure would miss the point. */
export const isOpenEnded = (question: string) =>
  /(^|\s)(ليش|ليه|لماذا|كيف (ا|ن|ممكن|بدي|لازم)|رايك|اقترح|انصح|نصيح|خطه|حلل|قارن|اشرح|اركز|شو (بتنصح|لازم|رايك))/.test(
    norm(question),
  );

/**
 * Local question answering over live ERP data with simple rules. It never invents numbers: each answer is computed from the store.
 * When the server is ready, the same tools (balances, expiry, shipments...) are exposed to Claude and this file becomes the fallback.
 */
export function ask(db: DB, question: string): Answer {
  const q = norm(question),
    cust = find(
      q,
      db.customers.filter(c => c.id !== 'C-0001'),
    ),
    prod = find(q, db.products),
    supp = find(q, db.suppliers),
    rep = find(q, db.reps);
  const amount = Number((q.match(/\d[\d\s]*(?:\.\d+)?/)?.[0] ?? '').replace(/\s/g, '')) || 0;
  if (has(q, 'سند قبض', 'قبض من', 'استلمت من', 'دفع لنا'))
    return {
      text: cust
        ? `جهزت سند قبض من ${cust.name}${amount ? ` بمبلغ ${money(amount)} ر.س` : ''}. راجعه ثم رحّله.`
        : 'اذكر اسم العميل والمبلغ، مثل: سند قبض من تموينات الواحة 5000.',
      links: [
        {
          label: 'فتح سند القبض',
          to: `/finance/vouchers/new?kind=receipt${cust ? `&party=${cust.id}` : ''}${amount ? `&amt=${amount}` : ''}`,
          primary: true,
        },
      ],
    };
  if (has(q, 'سند صرف', 'ادفع ل', 'سدد ل'))
    return {
      text: supp
        ? `جهزت سند صرف إلى ${supp.name}${amount ? ` بمبلغ ${money(amount)} ر.س` : ''}. راجعه ثم رحّله.`
        : 'اذكر اسم المورد والمبلغ.',
      links: [
        {
          label: 'فتح سند الصرف',
          to: `/finance/vouchers/new?kind=payment${supp ? `&party=${supp.id}` : ''}${amount ? `&amt=${amount}` : ''}`,
          primary: true,
        },
      ],
    };
  if (has(q, 'فاتوره ل', 'فاتوره جديده', 'اعمل فاتوره'))
    return {
      text: cust ? `فتحت فاتورة جديدة لـ ${cust.name}.` : 'اختر العميل من نموذج الفاتورة.',
      links: [{ label: 'فتح الفاتورة', to: `/sales/invoices?new=1${cust ? `&customer=${cust.id}` : ''}`, primary: true }],
    };
  if (has(q, 'شاحن', 'شحن', 'وصلت', 'الحدود', 'الحديثه', 'جمارك')) {
    const l = db.shipments
        .filter(s => !['delivered', 'planned'].includes(s.status))
        .sort((a, b) => b.progress - a.progress || a.eta.localeCompare(b.eta)),
      loading = l.filter(s => s.status === 'loading').length,
      n = (x: number) => arCount(x, ['شحنة واحدة', 'شحنتان', 'شحنات', 'شحنة']);
    return {
      text: `عندنا ${n(l.length - loading)} بالطريق${loading ? ` و${n(loading)} قيد التحميل في المصنع` : ''}.${l[0] ? ` الأقرب للوصول ${l[0].id}، متوقعة ${fmtDate(l[0].eta)} الساعة ${l[0].etaTime}.` : ''}`,
      table: {
        head: ['الشحنة', 'أين هي', 'الوصول المتوقع', 'المورد'],
        rows: l.map(s => [
          s.id,
          s.stages[s.cur]?.label ?? '',
          isHeld(s) ? 'بعد الفسح' : `${fmtDate(s.eta)} ${s.etaTime}`,
          supplierMap(db).get(s.supplierId)?.name ?? '',
        ]),
      },
      links: [{ label: 'فتح التتبع المباشر', to: '/shipments' }],
    };
  }
  if (prod && !has(q, 'مبيعات')) {
    const s = stockByProduct(db).get(prod.id)!,
      v = velocity(db).get(prod.id) ?? 0,
      b = db.batches.filter(x => x.productId === prod.id && x.qty > 0).sort((a, z) => a.expiryDate.localeCompare(z.expiryDate));
    return {
      text: `${prod.name}: المتاح ${num(s.sellable)} كرتونة${v ? (s.sellable < v ? '، وهي أقل من بيع يوم واحد' : ` تكفي ${arDays(Math.floor(s.sellable / v))}`) : ''}. سعر الجملة ${money(prod.priceWholesale)} والتجزئة ${money(prod.priceRetail)} ر.س.`,
      table: b.length
        ? {
            head: ['الدفعة', 'الانتهاء', 'الكمية', 'الموقع'],
            rows: b.map(x => [x.lot, `${fmtDate(x.expiryDate)} (${relDays(diffDays(x.expiryDate, TODAY))})`, x.qty, x.location]),
          }
        : undefined,
      links: [{ label: 'صفحة الصنف', to: `/inventory/products/${prod.id}` }],
    };
  }
  if (cust) {
    const bal = custBalances(db).get(cust.id) ?? 0,
      a = agingBuckets(db, cust.id),
      last = db.invoices.filter(i => i.customerId === cust.id).pop();
    return {
      text: `${cust.name} عليه ${money(bal)} ر.س${a.total - a.current > 0.01 ? `، منها ${money(a.total - a.current)} متأخرة` : ' ولا يوجد متأخر'}.`,
      kpis: [
        { l: 'حد الائتمان', v: money0(cust.creditLimit) },
        { l: 'المستخدم', v: cust.creditLimit ? pct(bal / cust.creditLimit, 0) : 'نقدي' },
        { l: 'آخر فاتورة', v: fmtDate(last?.date) },
      ],
      links: [
        { label: 'ملف العميل', to: `/customers/${cust.id}` },
        { label: 'سند قبض', to: `/finance/vouchers/new?kind=receipt&party=${cust.id}`, primary: true },
      ],
    };
  }
  if (has(q, 'اقام', 'وثيق', 'وثائق', 'رخص', 'ترخيص', 'استماره', 'تامين')) {
    const l = db.compliance
      .map(d => ({ d, ...docExpiry(d) }))
      .filter(x => x.days <= 30)
      .sort((a, b) => a.days - b.days);
    return {
      text: `${arCount(l.length, ['وثيقة واحدة', 'وثيقتان', 'وثائق', 'وثيقة'])} منتهية أو تنتهي خلال 30 يوماً.`,
      table: {
        head: ['الوثيقة', 'الانتهاء', 'المسؤول'],
        rows: l.slice(0, 8).map(x => [x.d.title, `${fmtDate(x.d.expiryDate)} (${relDays(x.days)})`, x.d.owner]),
      },
      links: [{ label: 'مركز الوثائق', to: '/compliance' }],
    };
  }
  if (has(q, 'صلاحي', 'تنتهي', 'ينتهي', 'منتهي', 'انتهاء')) {
    const l = expiryRows(db).filter(x => x.days <= 90);
    return {
      text: `${arCount(l.length, ['دفعة واحدة', 'دفعتان', 'دفعات', 'دفعة'])} منتهية أو تنتهي خلال 90 يوماً بقيمة ${money0(l.reduce((s, x) => s + x.b.qty * x.b.unitCost, 0))} ر.س.`,
      table: {
        head: ['الصنف', 'الدفعة', 'الانتهاء', 'الكمية'],
        rows: l.slice(0, 8).map(x => [x.p.name, x.b.lot, `${fmtDate(x.b.expiryDate)} (${relDays(x.days)})`, x.b.qty]),
      },
      links: [{ label: 'مركز الصلاحيات', to: '/inventory/expiry' }],
    };
  }
  if (has(q, 'متاخر', 'ديون', 'ذمم', 'ما دفع', 'مديون', 'تحصيل')) {
    const o = outstanding(db),
      m = new Map<string, { v: number; d: number }>();
    for (const i of db.invoices) {
      const v = o.get(i.id) ?? 0;
      if (v > 0.01 && i.dueDate < TODAY) {
        const x = m.get(i.customerId) ?? { v: 0, d: 0 };
        x.v += v;
        x.d = Math.max(x.d, diffDays(TODAY, i.dueDate));
        m.set(i.customerId, x);
      }
    }
    const l = [...m].sort((a, b) => b[1].v - a[1].v);
    return {
      text: `${arCustomers(l.length)} عليهم مبالغ متأخرة مجموعها ${money0(l.reduce((s, x) => s + x[1].v, 0))} ر.س. هؤلاء أكبرهم:`,
      table: {
        head: ['العميل', 'المتأخر', 'أقدم تأخير'],
        rows: l.slice(0, 8).map(([k, x]) => [customerMap(db).get(k)!.name, money0(x.v), arDays(x.d)]),
      },
      links: [{ label: 'أعمار الديون', to: '/customers' }],
    };
  }
  if (has(q, 'سيوله', 'رصيد البنك', 'البنك', 'كاش', 'الصندوق', 'نقد')) {
    const c = cashPosition(db);
    return {
      text: `السيولة الآن ${money0(c.total)} ر.س.`,
      table: { head: ['الحساب', 'الرصيد'], rows: c.rows.map(r => [r.name, money(r.balance)]) },
      links: [{ label: 'البنوك والصندوق', to: '/finance/banks' }],
    };
  }
  if (has(q, 'نواقص', 'ينفد', 'نفد', 'نطلب', 'اعاده طلب', 'ناقص')) {
    const s = stockByProduct(db),
      v = velocity(db);
    const l = db.products
      .map(p => ({ p, c: (v.get(p.id) ?? 0) ? s.get(p.id)!.sellable / v.get(p.id)! : 999 }))
      .filter(x => x.c < 15)
      .sort((a, b) => a.c - b.c);
    return {
      text: `${arCount(l.length, ['صنف واحد يكفي', 'صنفان يكفيان', 'أصناف تكفي', 'صنفاً تكفي'])} أقل من 15 يوماً.`,
      table: {
        head: ['الصنف', 'المتاح', 'يكفي'],
        rows: l.slice(0, 8).map(x => [x.p.name, s.get(x.p.id)!.sellable, x.c < 1 ? 'أقل من يوم' : arDays(Math.floor(x.c))]),
      },
      links: [{ label: 'أوامر الشراء', to: '/purchasing/orders?new=1', primary: true }],
    };
  }
  if (has(q, 'مندوب', 'مناديب') || rep) {
    const m0 = `${TODAY.slice(0, 7)}-01`,
      l = (rep ? [rep] : db.reps)
        .map(r => {
          const i = db.invoices.filter(x => x.repId === r.id && x.status === 'posted');
          return {
            r,
            d: i.filter(x => x.date === TODAY).reduce((s, x) => s + x.net, 0),
            m: i.filter(x => x.date >= m0).reduce((s, x) => s + x.net, 0),
          };
        })
        .sort((a, b) => b.m - a.m);
    return {
      text: rep
        ? `${rep.name} باع ${money0(l[0].m)} ر.س هذا الشهر، وهو ${pct(l[0].m / rep.target, 0)} من هدفه.`
        : `الأول هذا الشهر ${l[0].r.name} بمبيعات ${money0(l[0].m)} ر.س.`,
      table: {
        head: ['المندوب', 'اليوم', 'الشهر', 'من الهدف', 'نقد معه'],
        rows: l.map(x => [x.r.name, money0(x.d), money0(x.m), pct(x.m / x.r.target, 0), money0(repCash(db).get(x.r.id) ?? 0)]),
      },
      links: [{ label: 'المناديب مباشر', to: '/distribution' }],
    };
  }
  if (has(q, 'علينا', 'ندفع', 'مورد', 'مستحقات')) {
    const o = billsOut(db),
      l = db.bills.filter(b => (o.get(b.id) ?? 0) > 0.01).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return {
      text: `علينا ${money0(l.reduce((s, b) => s + o.get(b.id)!, 0))} ر.س للموردين. أقرب المستحقات:`,
      table: {
        head: ['المورد', 'الاستحقاق', 'المبلغ'],
        rows: l.slice(0, 7).map(b => [supplierMap(db).get(b.supplierId)!.name, fmtDate(b.dueDate), money0(o.get(b.id)!)]),
      },
      links: [{ label: 'ذمم الموردين', to: '/finance/payables' }],
    };
  }
  if (has(q, 'راتب', 'رواتب')) {
    const r = db.payroll[db.payroll.length - 1],
      n = r.lines.reduce((s, l) => s + l.net, 0);
    return {
      text: `صافي مسير ${r.month} هو ${money0(n)} ر.س لـ ${r.lines.length} موظفاً، وحالته ${r.status === 'draft' ? 'مسودة تنتظر الاعتماد' : r.status === 'approved' ? 'معتمد وبانتظار الصرف' : 'مصروف'}.`,
      links: [{ label: 'الرواتب', to: '/hr/payroll' }],
    };
  }
  if (has(q, 'ضريب', 'زاتكا', 'فاتوره مرفوض')) {
    const bad = db.invoices.filter(i => i.zatca.status === 'rejected' || i.zatca.status === 'pending');
    return {
      text: `${bad.length ? `فواتير تحتاج متابعة مع زاتكا: ${bad.length}.` : 'كل الفواتير مقبولة في زاتكا.'} تفاصيل الإقرار في صفحة الضريبة.`,
      table: bad.length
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
  }
  if (has(q, 'افضل', 'اكثر', 'اعلي', 'صنف')) {
    const m = new Map<string, { n: number; q: number }>(),
      f = addDays(TODAY, -30);
    for (const i of db.invoices)
      if (i.date > f && i.status === 'posted')
        for (const l of i.lines) {
          const x = m.get(l.productId) ?? { n: 0, q: 0 };
          x.n += l.qty * l.price * (1 - l.discPct / 100);
          x.q += l.qty;
          m.set(l.productId, x);
        }
    const l = [...m].sort((a, b) => b[1].n - a[1].n).slice(0, 7);
    return {
      text: `الأكثر مبيعاً آخر 30 يوماً: ${productMap(db).get(l[0][0])!.name}.`,
      table: {
        head: ['الصنف', 'كراتين', 'المبيعات'],
        rows: l.map(([k, x]) => [productMap(db).get(k)!.name, num(x.q), money0(x.n)]),
      },
      links: [{ label: 'تقرير الأصناف', to: '/reports' }],
    };
  }
  if (has(q, 'مبيع', 'بعنا', 'ربح', 'ارباح', 'هامش', 'بيع')) {
    const [l, a, b, pa, pb] = has(q, 'امس', 'مبارح')
      ? ['أمس', addDays(TODAY, -1), addDays(TODAY, -1), addDays(TODAY, -8), addDays(TODAY, -8)]
      : has(q, 'اسبوع')
        ? ['آخر 7 أيام', addDays(TODAY, -6), TODAY, addDays(TODAY, -13), addDays(TODAY, -7)]
        : has(q, 'اليوم')
          ? ['اليوم', TODAY, TODAY, addDays(TODAY, -7), addDays(TODAY, -7)]
          : ['آخر 30 يوماً', addDays(TODAY, -29), TODAY, addDays(TODAY, -59), addDays(TODAY, -30)];
    const s = salesBetween(db, a, b),
      p = salesBetween(db, pa, pb),
      ch = p.net ? (s.net - p.net) / p.net : 0;
    return {
      text: `صافي المبيعات ${l} هو ${money0(s.net)} ر.س، ${ch >= 0 ? 'أعلى' : 'أقل'} بنسبة ${pct(Math.abs(ch), 0)} ${b === a ? 'من نفس اليوم الأسبوع الماضي' : 'من الفترة السابقة'}.`,
      kpis: [
        { l: 'مجمل الربح', v: `${compact(s.net - s.cost)} ر.س` },
        { l: 'الهامش', v: pct(s.margin) },
        { l: 'الفواتير', v: num(s.count) },
      ],
      links: [{ label: 'تقرير المبيعات', to: '/reports' }],
    };
  }
  return {
    unknown: true,
    text: 'ما قدرت أفهم السؤال. جرّب واحداً من هذه: وين الشاحنة؟ ما الذي تنتهي صلاحيته قريباً؟ من متأخر بالدفع؟ كم بعنا هذا الأسبوع؟ أو اكتب: سند قبض من تموينات الواحة 5000.',
  };
}
