import type { Branch, CreditPaper, Customer, DB, Lead, OfferReply, PlanTask, ShelfState, Visit, VisitGoal } from '../types';
import { invoiceOutstanding, nextSeq } from '../engine';
import { D, TODAY, addDays, diffDays, weekday } from '../../lib/dates';
import { pad } from '../../lib/num';
import { weekStart } from '../../lib/plan';
import { makeRng, type Rng } from '../../lib/rng';
import { DIST } from './master';

/** Sample data of the sales side: branches, visits, leads, offer replies and the 90-day plan. It has its own random stream. */
export function buildSales(db: DB) {
  const rng = makeRng(51107);
  completeCustomers(db, rng);
  buildBranches(db, rng);
  buildVisits(db, rng);
  buildLeads(db, rng);
  buildReplies(db, rng);
  buildPlan(db);
  db.visits.sort(
    (a, b) => a.date.localeCompare(b.date) || a.repId.localeCompare(b.repId) || a.plannedTime.localeCompare(b.plannedTime),
  );
  for (const v of db.visits) v.id = nextSeq(db, 'VS', TODAY, 'VS', 5);
}

const NICKNAMES = ['أبو راكان', 'أبو نواف', 'أبو ريان', 'أبو تركي', 'أبو ياسر', 'أبو مشاري', 'أبو طلال', 'أبو بدر'];
const ACCOUNTANTS = ['وليد حسن', 'محمود سعيد', 'أشرف كمال', 'حسام الدين', 'عماد فوزي'];

function completeCustomers(db: DB, rng: Rng) {
  const all: CreditPaper[] = ['cr', 'vat', 'attest', 'promissory'];
  db.customers.forEach((c, i) => {
    if (!c.creditLimit) return;
    c.owner = rng.pick(NICKNAMES);
    c.accountant = rng.pick(ACCOUNTANTS);
    c.accountantPhone = `05X XXX ${pad(6100 + i * 7, 4)}`;
    c.papers = c.status === 'review' ? ['cr', 'vat'] : rng.chance(0.14) ? ['cr', 'vat', 'attest'] : all;
    if (c.status === 'review') c.note = 'الطلبيات نقدية حتى تكتمل أوراق الحساب الآجل';
  });
}

const SHELF_NOTE: Record<ShelfState, string[]> = {
  good: ['الستاند قرب الكاشير وكامل الأصناف', 'رف الحلويات مرتب والأسعار واضحة', 'العرض عند المدخل الرئيسي'],
  refill: ['الرف نصف فارغ من المصاصات والعلكة', 'يحتاج كرتونة توفي وكرتونة جيلي'],
  missing: ['نفد الويفر والشوكولا من الرف', 'لا توجد مصاصات منذ يومين'],
  setup: ['بانتظار تركيب ستاند العرض', 'مساحة العرض محجوزة وتحتاج لوحة أسعار'],
};
function buildBranches(db: DB, rng: Rng) {
  const chains = db.customers.filter(c => c.type === 'هايبر ماركت' || c.type === 'سوبرماركت').slice(0, 13),
    near = Object.keys(DIST);
  for (const c of chains) {
    const sites = [c.district, ...near.filter(d => d !== c.district && DIST[d][2] === DIST[c.district]?.[2])].slice(
      0,
      c.type === 'هايبر ماركت' ? 3 : rng.int(1, 3),
    );
    sites.forEach((district, k) => {
      const shelf = rng.weighted(['good', 'refill', 'missing', 'setup'] as const, [0.58, 0.22, 0.12, 0.08]);
      db.branches.push({
        id: `BR-${pad(db.branches.length + 1, 3)}`,
        customerId: c.id,
        name: k ? `فرع ${district}` : 'الفرع الرئيسي',
        city: c.city,
        district,
        manager: rng.pick(NICKNAMES),
        phone: `05X XXX ${pad(7000 + db.branches.length * 17, 4)}`,
        grade: k ? (c.type === 'هايبر ماركت' ? 'B' : 'C') : c.type === 'هايبر ماركت' ? 'A' : 'B',
        shelf,
        note: rng.pick(SHELF_NOTE[shelf]),
      });
    });
  }
}

interface Outcome {
  goal: VisitGoal;
  result: string;
  action?: string;
  after?: [number, number];
  samples?: boolean;
}
const OUTCOMES: Outcome[] = [
  { goal: 'display', result: 'رتبت الرف وعبأت الأصناف الناقصة' },
  { goal: 'display', result: 'صورت الرف ونقلت الستاند قرب الكاشير', action: 'التأكد من بقاء الستاند في مكانه', after: [4, 7] },
  { goal: 'newItems', result: 'ترك عينات من الأصناف الجديدة', action: 'متابعة رأيه بالعينات', after: [2, 4], samples: true },
  { goal: 'newItems', result: 'أعجبته العينات وطلب عرض سعر', action: 'إرسال عرض السعر', after: [1, 2], samples: true },
  { goal: 'order', result: 'لديه مخزون كافٍ حتى الأسبوع القادم', action: 'أخذ الطلبية القادمة', after: [3, 5] },
  { goal: 'activate', result: 'شرحت له عرض 10 + 1 ووعد بطلبية', action: 'متابعة طلبية العرض', after: [2, 4] },
  { goal: 'issue', result: 'سجلت كرتونة متضررة للاستبدال', action: 'تسليم البديل', after: [1, 3] },
];
const COLLECT: Outcome[] = [
  { goal: 'collect', result: 'وعد بالتحويل خلال يومين', action: 'التأكد من وصول التحويل', after: [2, 3] },
  { goal: 'collect', result: 'استلم كشف الحساب لمراجعته', action: 'متابعة المطابقة مع المحاسب', after: [2, 4] },
  { goal: 'collect', result: 'طلب مهلة حتى نهاية الأسبوع', action: 'تحصيل المبلغ', after: [3, 5] },
];
const HISTORY = 60;

function buildVisits(db: DB, rng: Rng) {
  const key = (c: string, d: string) => `${c}|${d}`,
    invoices = new Map(db.invoices.filter(i => i.repId && i.status === 'posted').map(i => [key(i.customerId, i.date), i])),
    custs = db.customers.filter(c => c.repId),
    sites = new Map<string, Branch[]>();
  for (const b of db.branches) sites.set(b.customerId, [...(sites.get(b.customerId) ?? []), b]);
  const site = (c: Customer) => (sites.has(c.id) ? rng.pick(sites.get(c.id)!).id : undefined);
  const slot = () => `${pad(rng.int(8, 16), 2)}:${pad(rng.int(0, 3) * 15, 2)}`;

  for (let off = -HISTORY; off < 0; off++) {
    const date = D(off),
      wd = weekday(date);
    if (wd === 5) continue;
    for (const c of custs) {
      if (!c.visitDays.includes(wd) || c.since > date) continue;
      const i = invoices.get(key(c.id, date)),
        base = { id: '', repId: c.repId, customerId: c.id, branchId: site(c), date };
      if (i) {
        db.visits.push({
          ...base,
          plannedTime: i.time,
          checkIn: i.time,
          kind: i.channel === 'warehouse' ? 'call' : 'visit',
          goal: 'order',
          status: 'done',
          invoiceId: i.id,
          amount: i.total,
        });
        continue;
      }
      const luck = rng.next();
      if (luck > 0.8) continue;
      const time = slot();
      if (luck > 0.7) {
        const note = rng.pick(['المحل مغلق', 'المسؤول غير موجود', 'طلب تأجيل الزيارة']);
        db.visits.push({ ...base, plannedTime: time, kind: 'visit', goal: 'order', status: 'skipped', note });
        continue;
      }
      const o = rng.pick(c.creditLimit && rng.chance(0.4) ? COLLECT : OUTCOMES);
      db.visits.push({
        ...base,
        plannedTime: time,
        checkIn: time,
        kind: o.goal === 'collect' && rng.chance(0.5) ? rng.pick(['call', 'whatsapp'] as const) : 'visit',
        goal: o.goal,
        status: 'done',
        samples: o.samples,
        result: o.result,
        action: o.action,
        nextDate: o.after ? workday(addDays(date, rng.int(...o.after))) : undefined,
      });
    }
  }

  // what each customer needs next: money that is due, then an account gone quiet, then the usual order
  const out = invoiceOutstanding(db),
    owes = new Set(db.invoices.filter(i => (out.get(i.id) ?? 0) > 0.01 && i.dueDate < TODAY).map(i => i.customerId)),
    last = new Map<string, string>();
  for (const i of db.invoices) last.set(i.customerId, i.date);
  const goalOf = (c: Customer): VisitGoal =>
    owes.has(c.id)
      ? 'collect'
      : diffDays(TODAY, c.since) <= 14
        ? 'newItems'
        : diffDays(TODAY, last.get(c.id) ?? c.since) > 12
          ? 'activate'
          : 'order';
  for (const v of db.visits)
    if (v.date === TODAY) {
      const c = db.customers.find(x => x.id === v.customerId)!;
      v.branchId = site(c);
      if (!v.invoiceId) v.goal = goalOf(c);
    }
  for (let off = 1; off <= 7; off++) {
    const date = D(off),
      wd = weekday(date),
      count = new Map<string, number>();
    if (wd === 5) continue;
    for (const c of custs) {
      if (!c.visitDays.includes(wd) || c.status === 'hold') continue;
      const n = count.get(c.repId) ?? 0;
      count.set(c.repId, n + 1);
      db.visits.push({
        id: '',
        repId: c.repId,
        customerId: c.id,
        branchId: site(c),
        date,
        plannedTime: `${pad(8 + Math.floor((n * 3) / 4), 2)}:${pad(((n * 3) % 4) * 15, 2)}`,
        kind: 'visit',
        goal: goalOf(c),
        status: 'planned',
      });
    }
  }
}
const workday = (d: string) => (weekday(d) === 5 ? addDays(d, 1) : d);

// name, type, city, district, contact, rep, heat, stage, expected monthly, days ago, next step, in days, note
type L = [
  string,
  Lead['type'],
  string,
  string,
  string,
  string,
  Lead['heat'],
  Lead['stage'],
  number,
  number,
  string,
  number?,
  string?,
];
const LEADS: L[] = [
  [
    'حلويات ركن السكر',
    'معرض حلويات',
    'الرياض',
    'النرجس',
    'أبو لؤي',
    'R-01',
    'hot',
    'quote',
    9000,
    16,
    'تأكيد عرض السعر',
    0,
    'معرضان ويبحث عن مورد مصاصات وجيلي',
  ],
  [
    'أسواق الوادي الأخضر',
    'هايبر ماركت',
    'الدمام',
    'الشاطئ',
    'أبو عمر',
    'R-06',
    'hot',
    'samples',
    22000,
    9,
    'استلام رأي لجنة الأصناف',
    1,
    'خمسة فروع في المنطقة الشرقية',
  ],
  [
    'مؤسسة الساحل لتوزيع الأغذية',
    'جملة',
    'الجبيل',
    'الصناعية',
    'أبو هاني',
    'R-06',
    'warm',
    'contact',
    35000,
    5,
    'إرسال قائمة أسعار الجملة',
    2,
  ],
  [
    'متجر سكاكر أونلاين',
    'متجر إلكتروني',
    'جدة',
    'السلامة',
    'أبو يزن',
    'R-02',
    'warm',
    'quote',
    7000,
    21,
    'الاتفاق على الشحن المبرد',
    3,
    'يبيع بالحبة ويحتاج صوراً للأصناف',
  ],
  [
    'معرض فرحة العيد للحلويات',
    'معرض حلويات',
    'مكة المكرمة',
    'الششة',
    'أبو أنس',
    'R-02',
    'hot',
    'account',
    14000,
    24,
    'استلام السجل التجاري والسند لأمر',
    -1,
  ],
  [
    'تموينات درب النخيل',
    'تموينات',
    'المدينة المنورة',
    'قباء',
    'أبو زياد',
    'R-05',
    'cold',
    'contact',
    3500,
    30,
    'إعادة التواصل بعد نهاية الشهر',
    6,
  ],
  [
    'أسواق سنابل القصيم',
    'سوبرماركت',
    'القصيم',
    'بريدة',
    'أبو عزام',
    'R-07',
    'hot',
    'quote',
    16000,
    12,
    'زيارة لتوقيع أول طلبية',
    1,
  ],
  [
    'محامص وحلويات السروات',
    'معرض حلويات',
    'أبها',
    'المنسك',
    'أبو فراس',
    'R-07',
    'warm',
    'samples',
    8000,
    18,
    'متابعة العينات المرسلة',
    -2,
    'العينات وصلت مع شركة الشحن',
  ],
  [
    'مقصف مدارس الغد الأهلية',
    'مقصف مدرسي',
    'الرياض',
    'الصحافة',
    'أبو نايف',
    'R-05',
    'warm',
    'samples',
    4200,
    8,
    'عرض الأصناف المسموحة للمقاصف',
    2,
  ],
  [
    'شركة مذاق الشرق للضيافة',
    'شركة',
    'الرياض',
    'العليا',
    'أبو سامي',
    'R-02',
    'cold',
    'contact',
    5000,
    26,
    'تحديد موعد مع المشتريات',
    5,
  ],
  [
    'أسواق ضفاف الخرج',
    'سوبرماركت',
    'الخرج',
    'الخرج',
    'أبو حمد',
    'R-07',
    'warm',
    'quote',
    11000,
    14,
    'تعديل عرض السعر على كمية أكبر',
    0,
  ],
  [
    'بقالات الحي السعيد',
    'بقالة',
    'الرياض',
    'السويدي',
    'أبو ثامر',
    'R-05',
    'hot',
    'account',
    6500,
    10,
    'أول طلبية نقدية وتسليم الستاند',
    1,
    'أربع بقالات لمالك واحد',
  ],
  [
    'مؤسسة مرسى الشرق التجارية',
    'مؤسسة',
    'الدمام',
    'الفيصلية',
    'أبو وائل',
    'R-06',
    'cold',
    'contact',
    18000,
    33,
    'مكالمة مع صاحب القرار',
    8,
  ],
  [
    'واحة الحلويات للجملة',
    'جملة',
    'جدة',
    'الصناعية',
    'أبو ماجد',
    'R-06',
    'cold',
    'lost',
    40000,
    40,
    '',
    undefined,
    'السعر أعلى من مورده الحالي',
  ],
  [
    'تموينات طريق المطار',
    'تموينات',
    'الرياض',
    'قرطبة',
    'أبو رائد',
    'R-01',
    'cold',
    'lost',
    3000,
    35,
    '',
    undefined,
    'أجل القرار إلى ما بعد رمضان',
  ],
];
const GREETING = ['شرحت له الأصناف وطريقة التعامل', 'طلب قائمة الأسعار على واتساب', 'اتفقنا على زيارة ومعها عينات'];
const FOLLOW = ['جرب العينات وأعجبته المصاصات والجيلي', 'ناقش الأسعار وطلب كمية أكبر', 'المسؤول مشغول وطلب التواصل لاحقاً'];

function buildLeads(db: DB, rng: Rng) {
  const contact = (l: Lead, date: string, first: boolean, x: Partial<Visit> = {}) =>
    db.visits.push({
      id: '',
      repId: l.repId,
      customerId: '',
      leadId: l.id,
      date,
      plannedTime: `${pad(rng.int(9, 16), 2)}:${pad(rng.int(0, 3) * 15, 2)}`,
      kind: first ? rng.pick(['call', 'visit', 'whatsapp'] as const) : l.city === 'الرياض' ? 'visit' : 'call',
      goal: first ? 'open' : 'newItems',
      status: 'done',
      samples: !first && l.stage !== 'contact' ? true : undefined,
      result: rng.pick(first ? GREETING : FOLLOW),
      ...x,
    });
  const add = (l: Omit<Lead, 'id'>) => {
    const lead = { id: `LD-${pad(db.leads.length + 1, 3)}`, ...l };
    db.leads.push(lead);
    return lead;
  };
  LEADS.forEach(([name, type, city, district, person, repId, heat, stage, monthly, ago, action, next, note], i) => {
    const lost = stage === 'lost',
      closed = lost ? workday(D(-Math.round(ago / 3))) : undefined,
      l = add({
        date: workday(D(-ago)),
        repId,
        name,
        type,
        city,
        district,
        contact: person,
        phone: `05X XXX ${pad(8000 + i * 23, 4)}`,
        heat,
        stage,
        monthly,
        action,
        nextDate: next === undefined ? undefined : workday(D(next)),
        ...(lost ? { closedAt: closed, lostReason: note } : { note }),
      });
    contact(l, l.date, true, stage === 'contact' ? { action, nextDate: l.nextDate } : {});
    if (stage !== 'contact')
      contact(l, closed ?? workday(D(-Math.max(1, Math.round(ago / 4)))), false, lost ? {} : { action, nextDate: l.nextDate });
  });
  // accounts opened lately began as leads
  for (const c of db.customers.filter(x => x.repId && diffDays(TODAY, x.since) < 60)) {
    const l = add({
      date: workday(addDays(c.since, -rng.int(8, 20))),
      repId: c.repId,
      name: c.name,
      type: c.type,
      city: c.city,
      district: c.district,
      contact: c.contact,
      phone: c.phone,
      heat: 'hot',
      stage: 'won',
      monthly: rng.int(3, 12) * 1000,
      action: '',
      closedAt: c.since,
      customerId: c.id,
    });
    contact(l, l.date, true);
    contact(l, workday(addDays(l.date, 4)), false);
  }
  db.leads.sort((a, b) => b.date.localeCompare(a.date));
}

function buildReplies(db: DB, rng: Rng) {
  for (const p of db.promotions) {
    if (p.status === 'scheduled') continue;
    const bought = new Map<string, string>();
    for (const i of db.invoices)
      if (i.customerId !== 'C-0001' && !bought.has(i.customerId) && i.lines.some(l => l.promoId === p.id))
        bought.set(i.customerId, i.date);
    const others = db.customers.filter(c => c.repId && c.since <= p.from && !bought.has(c.id));
    p.replies = [
      ...[...bought].slice(0, 12).map(([customerId, date]) => ({ customerId, reply: 'ordered' as OfferReply, date })),
      ...Array.from({ length: Math.min(7, others.length) }, (_, k) => ({
        customerId: others[(k * 9 + 4) % others.length].id,
        reply: rng.weighted(['interested', 'later', 'no'] as const, [0.45, 0.35, 0.2]),
        date: workday(addDays(p.from, rng.int(1, Math.max(1, Math.min(10, diffDays(TODAY, p.from) - 1))))),
      })),
    ].filter((r, k, a) => a.findIndex(x => x.customerId === r.customerId) === k);
  }
}

// phase, title, owner, start, end, status, repeat, note
type T = [string, string, string, number, number, PlanTask['status'], string?, string?];
const PHASES = ['التأسيس والتجهيز', 'دخول السوق', 'التوسع', 'التثبيت والقياس'];
const TASKS: T[] = [
  [PHASES[0], 'اعتماد قائمة أسعار لكل فئة من العملاء', 'المدير العام', -44, -38, 'done'],
  [PHASES[0], 'تجهيز كتالوج الأصناف بالصور ومدة الصلاحية', 'التسويق', -42, -32, 'done'],
  [PHASES[0], 'تدريب المناديب على تسجيل الزيارات وسندات القبض', 'مدير المبيعات', -36, -30, 'done'],
  [PHASES[0], 'ترتيب رفوف المستودع حسب تاريخ الصلاحية', 'أمين المستودع', -34, -26, 'done'],
  [PHASES[1], 'زيارة كل محلات شمال ووسط الرياض مرة على الأقل', 'المناديب', -26, 6, 'doing'],
  [PHASES[1], 'توزيع عينات على مئة محل جديد', 'المناديب', -24, -6, 'done'],
  [PHASES[1], 'تركيب 20 ستاند عرض قرب الكاشير', 'مدير المبيعات', -20, -3, 'doing', undefined, 'تم تركيب 13 ستاند'],
  [PHASES[1], 'إطلاق عرض 10 + 1 على المصاصات والتوفي', 'مدير المبيعات', -14, -12, 'done'],
  [PHASES[2], 'فتح خط توزيع ثابت إلى القصيم والخرج', 'مدير التوزيع', 4, 18, 'todo'],
  [PHASES[2], 'الاتفاق مع موزع في المنطقة الشرقية', 'المدير العام', 2, 24, 'doing', undefined, 'عرضان قيد الدراسة'],
  [PHASES[2], 'استبدال الأصناف البطيئة بأصناف أسرع', 'المشتريات', 10, 28, 'todo'],
  [PHASES[2], 'تجهيز عروض رمضان والعيد', 'التسويق', 12, 30, 'todo'],
  [PHASES[3], 'مراجعة حدود الائتمان حسب التزام العملاء بالسداد', 'المدير المالي', 30, 36, 'todo'],
  [PHASES[3], 'مقارنة ربحية المناديب والمناطق', 'المدير المالي', 34, 40, 'todo'],
  [PHASES[3], 'تقرير نهاية الخطة وأهداف الربع القادم', 'المدير العام', 40, 46, 'todo'],
  [PHASES[3], 'اجتماع المبيعات الأسبوعي', 'مدير المبيعات', -44, 46, 'doing', 'كل خميس'],
];
function buildPlan(db: DB) {
  db.tasks = TASKS.map(([phase, title, owner, from, to, status, repeat, note], i) => ({
    id: `T-${pad(i + 1, 2)}`,
    phase,
    title,
    owner,
    from: D(from),
    to: D(to),
    status,
    repeat,
    note,
  }));
  const w1 = weekStart(D(-7)),
    w2 = weekStart(D(-14)),
    user = 'لينا الأحمد';
  db.weekNotes = [
    { repId: 'R-01', week: w1, note: 'فرعان جديدان لعميل حالي، والطلبية الأولى يوم السبت', user },
    { repId: 'R-04', week: w1, note: 'السيارة كانت في الصيانة يومين، نعوض الزيارات هذا الأسبوع', user },
    { repId: 'R-07', week: w1, note: 'نجمع طلبيات عنيزة وبريدة في رحلة واحدة', user },
    { repId: 'R-03', week: w2, note: 'التركيز على البقالات المتوقفة عن الشراء', user },
    { repId: 'R-06', week: w2, note: 'طلبيتان كبيرتان تأجلتا إلى بداية الشهر', user },
  ];
}
