import type {
  Branch,
  Customer,
  CustomerType,
  DB,
  Lead,
  LeadHeat,
  LeadStage,
  PlanTask,
  Product,
  Promotion,
  Rep,
  ShelfState,
  Visit,
  VisitGoal,
  VisitKind,
} from '../../data/types';
import type { CompanyData } from '../../data/companyOps';
import type { OpenDue, StockLine } from '../../data/engine';
import { CITIES } from '../../data/geo/cities';
import { arCartons, arCount, arInvoices, arItems } from '../ar';
import { WALK_IN, blankCustomer, nextCustomerId, placeOf } from '../customers';
import { addDays, fmtDate } from '../dates';
import { num } from '../format';
import { normalizeDigits, pad, r2 } from '../num';
import { LOOKS, blankProduct, guessIcon } from '../products';
import { blankRep, monogram } from '../reps';
import { isValidVatNo } from '../zatca';
import { plain } from '../words';
import { at, day, numb, text, typedOver, type FileScan, type Kind, type Row, type Table } from './tables';

/** Something the owner of the files has to correct, complete or know about. */
export interface Issue {
  level: 'bad' | 'warn' | 'info';
  where?: { file: string; sheet: string; cells: string[] };
  text: string;
  /** What the system does until someone answers. */
  action?: string;
}
export const LEVEL = {
  bad: { label: 'أخطاء تحتاج تصحيحاً', tone: 'bad' },
  warn: { label: 'معلومات ناقصة', tone: 'warn' },
  info: { label: 'للعلم', tone: 'info' },
} as const;
export interface ImportOptions {
  /** Lists to bring in, by table id. */
  use: Record<string, boolean>;
  /** The sale prices in the file already include VAT. */
  vatIncluded: boolean;
  /** Expiry date of the opening stock, by product. */
  expiry: Record<string, string>;
  /** First Saturday of the 90-day plan. */
  planStart: string;
  today: string;
}
export const defaultUse = (scans: FileScan[]) =>
  Object.fromEntries(scans.flatMap(f => f.tables.map(t => [t.id, !t.example && t.kind !== 'week'])));

/** Finds the meaning of a word whatever the spelling: the first entry whose key appears in the text. */
const pick = <T>(map: [string, T][], s: string) => map.find(([k]) => plain(s).includes(plain(k)))?.[1];
const TYPES: [string, CustomerType][] = [
  ['متجر', 'متجر إلكتروني'],
  ['سوبر', 'سوبرماركت'],
  ['هايبر', 'هايبر ماركت'],
  ['بقال', 'بقالة'],
  ['تموين', 'تموينات'],
  ['معرض', 'معرض حلويات'],
  ['جملة', 'جملة'],
  ['مقصف', 'مقصف مدرسي'],
  ['محطة', 'محطة وقود'],
  ['صيدل', 'صيدلية'],
  ['اسواق', 'سوبرماركت'],
  ['شركة', 'شركة'],
  ['مؤسسة', 'مؤسسة'],
];
const STATUS: [string, Customer['status'] | 'lead'][] = [
  ['محتمل', 'lead'],
  ['غير نشط', 'hold'],
  ['مراجع', 'review'],
  ['موقوف', 'hold'],
  ['نشط', 'active'],
];
const SHELVES: [string, ShelfState][] = [
  ['ممتاز', 'good'],
  ['تعبئ', 'refill'],
  ['نفاد', 'missing'],
  ['نفذ', 'missing'],
  ['تجهيز', 'setup'],
];
const KINDS: [string, VisitKind][] = [
  ['زيار', 'visit'],
  ['اتصال', 'call'],
  ['واتس', 'whatsapp'],
  ['اجتماع', 'meeting'],
];
const GOALS: [string, VisitGoal][] = [
  ['طلب', 'order'],
  ['تحصيل', 'collect'],
  ['متابعة عرض', 'display'],
  ['أصناف', 'newItems'],
  ['تنشيط', 'activate'],
  ['حساب', 'open'],
  ['مشكل', 'issue'],
];
const HEATS: [string, LeadHeat][] = [
  ['ساخن', 'hot'],
  ['دافئ', 'warm'],
  ['بارد', 'cold'],
];
const STAGES: [string, LeadStage][] = [
  ['تواصل', 'contact'],
  ['عينات', 'samples'],
  ['عرض', 'quote'],
  ['فتح', 'account'],
  ['إغلاق', 'won'],
  ['مرفوض', 'lost'],
];
const CITY: [string, string][] = [
  ...Object.keys(CITIES).map((c): [string, string] => [c, c]),
  ['مكة', 'مكة المكرمة'],
  ['المدينة', 'المدينة المنورة'],
];

/** "الطرد (250غ) 20 كيس" and "5 Kg" -> 20 bags of 250 g, 5 kg a carton. */
export function packing(raw: string, weight: string) {
  const s = normalizeDigits(raw)
      .replace(/الطرد|الكرتون[ةه]?|[:()]/g, ' ')
      .replace(/(\d)(\p{L})/gu, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim(),
    last = [...s.matchAll(/(\d+) (علب\S*|كيس|أكياس|باكيت|باكت|ظرف|قطع\S*|عبو\S*)/g)].pop(),
    units = last ? Number(last[1]) : 1,
    each = Number(/^(\d+) (?:غ|جم)\S* /.exec(s)?.[1] ?? 0),
    w = /([\d.]+)\s*(kg|كغ|كجم|كيلو|g|غ|جم)/i.exec(normalizeDigits(weight)),
    kilo = !!w && /k|ك/i.test(w[2]),
    kg = w ? (kilo ? Number(w[1]) : (Number(w[1]) / 1000) * units) : (each * units) / 1000;
  return {
    pack: each && last ? `${units} ${last[2]} × ${each} غ` : s,
    units,
    kg: r2(kg),
    /** The weight was in grams, so it is the weight of one box and not of the carton. */
    perBox: !!w && !kilo && units > 1,
    /** What the carton should weigh by its packing, when the two do not agree. */
    expected: kilo && each && Math.abs((each * units) / 1000 - kg) > 0.03 * kg ? r2((each * units) / 1000) : undefined,
  };
}
const phone = (s: string) => {
  const d = normalizeDigits(s).replace(/[^\dxX]/g, '');
  return /x/i.test(d) ? '' : /^5\d{8}$/.test(d) ? `0${d}` : d;
};
/** "جدة - الروضة" -> city and district. */
function splitPlace(s: string) {
  const [a = '', ...rest] = s.split(/\s*[-–/،,]\s*/);
  return { city: pick(CITY, a) ?? a, district: rest.join(' ') };
}
/** "الأسبوع 3 - 4" -> the days of weeks three and four of the plan; a repeating task runs through all of it. */
export function taskDates(when: string, start: string): Pick<PlanTask, 'from' | 'to' | 'repeat'> {
  const [a, b] = [...normalizeDigits(when).matchAll(/\d+/g)].map(m => Number(m[0]));
  if (!a || !/اسبوع/.test(plain(when))) return { from: start, to: addDays(start, 13 * 7 - 2), repeat: when || undefined };
  return { from: addDays(start, (a - 1) * 7), to: addDays(start, (b ?? a) * 7 - 2) };
}
const list = (names: string[], max = 4) =>
  names.length > max ? `${names.slice(0, max).join('، ')} و${names.length - max} غيرها` : names.join('، ');

/** Turns the lists of the files into records of the system, and writes down everything that looks wrong or missing on the way. */
export function buildImport(scans: FileScan[], o: ImportOptions, db: DB): { data: Required<CompanyData>; issues: Issue[] } {
  const issues: Issue[] = [],
    tables = scans.flatMap(f => f.tables),
    used = (kind: Kind) => tables.filter(t => t.kind === kind && o.use[t.id]),
    live = (t: Table) => (t.example ? t.rows : t.rows.filter(r => !r.sample)),
    rows = (kind: Kind) => used(kind).flatMap(t => live(t).map(r => ({ t, r, c: r.c })));
  const say = (level: Issue['level'], t: Table | undefined, cells: string[], text: string, action?: string) =>
    issues.push({ level, text, action, where: t && { file: t.file, sheet: t.sheet, cells } });

  // ---------- reps ----------
  const reps = new Map<string, Rep>(db.reps.map(r => [plain(r.name), r])),
    newReps: Rep[] = [],
    unnamed: string[] = [],
    noTarget: string[] = [];
  const addRep = (name: string, x: Partial<Rep>) => {
    const old = reps.get(plain(name)),
      r: Rep = {
        ...(old ?? blankRep(reps.size)),
        ...x,
        id: old?.id ?? `R-${pad(reps.size + 1, 2)}`,
        name,
        avatar: old?.avatar ?? monogram(name),
      };
    reps.set(plain(name), r);
    const k = newReps.findIndex(y => y.id === r.id);
    if (k < 0) newReps.push(r);
    else newReps[k] = r;
    return r;
  };
  let workDays: number | undefined;
  for (const { t, r, c } of rows('targets')) {
    const name = text(c.name);
    if (!name) continue;
    const target = numb(c.target) ?? 0,
      pct = numb(c.pct),
      before = newReps.find(x => plain(x.name) === plain(name));
    if (before && target && before.target && before.target !== target) {
      say(
        'bad',
        t,
        [at(t, r, 'target')],
        `هدف ${name} هنا ${num(target)} وفي ملف آخر ${num(before.target)}`,
        `اعتمد النظام ${num(before.target)}`,
      );
      continue;
    }
    if (!target) say('warn', t, [at(t, r, 'target')], `هدف ${name} غير مكتوب`);
    if (/^(ال)?مندوب \d+$/.test(plain(name))) unnamed.push(name);
    workDays ??= Number(/(\d+)\s*يوم/.exec(normalizeDigits(t.head.day ?? ''))?.[1]) || undefined;
    addRep(name, {
      target,
      sector: text(c.sector),
      territory: text(c.territory),
      phone: phone(text(c.phone)),
      ...(numb(c.visits) ? { weeklyVisits: numb(c.visits) } : {}),
      ...(numb(c.accounts) ? { newAccounts: numb(c.accounts) } : {}),
      ...(pct !== undefined ? { commissionPct: r2(pct <= 1 ? pct * 100 : pct) } : {}),
    });
  }
  if (unnamed.length)
    say(
      'warn',
      used('targets')[0],
      [],
      `أسماء المناديب غير مكتوبة: ${list(unnamed)}`,
      'تُكتب الأسماء من خطة المبيعات، قسم الأهداف',
    );
  /** A rep by full name or by first name; someone who appears only in the visits is added without a target. */
  const repId = (name: string): string => {
    const k = plain(name);
    if (!k) return '';
    const exact = reps.get(k);
    if (exact) return exact.id;
    const near = [...reps].filter(([x]) => x.startsWith(`${k} `) || k.startsWith(`${x} `));
    if (near.length === 1) return near[0][1].id;
    noTarget.push(name);
    return addRep(name, { target: 0 }).id;
  };
  const goal = scans.find(f => f.goal && f.tables.some(t => t.kind === 'targets' && o.use[t.id]))?.goal,
    plan = {
      ...(newReps.length ? { goal: goal ?? newReps.reduce((s, r) => s + r.target, 0) } : {}),
      ...(workDays ? { workDays } : {}),
    };

  // ---------- products and what is on the shelves ----------
  const products: Product[] = [],
    opening: StockLine[] = [],
    pending: Required<CompanyData>['pending'] = [],
    codes = new Map<string, string>(),
    log = (kind: 'stockIn' | 'sales') => {
      const m = new Map<string, number>();
      for (const { c } of rows(kind)) m.set(plain(text(c.name)), (m.get(plain(text(c.name))) ?? 0) + (numb(c.qty) ?? 0));
      return m;
    },
    inLog = log('stockIn'),
    outLog = log('sales'),
    hasLog = { stockIn: tables.some(t => t.kind === 'stockIn'), sales: tables.some(t => t.kind === 'sales') };
  for (const t of used('products')) {
    const limit = scans.find(f => f.name === t.file)?.limit,
      low: string[] = [],
      boxes: string[] = [],
      noCost: string[] = [];
    let counted = 0;
    for (const x of typedOver(t).filter(y => ['received', 'sold', 'balance'].includes(y.field)))
      say(
        'bad',
        t,
        x.cells,
        `عمود «${t.head[x.field]}» محسوب بمعادلة، لكن هذه الخانات مكتوب فيها ${list(x.values)} باليد، فلن تتغير مع أي حركة جديدة`,
        'النظام يحسب الرصيد من الحركة نفسها',
      );
    for (const r of live(t)) {
      const c = r.c,
        name = text(c.name),
        code = text(c.code);
      if (!name) {
        say('bad', t, [at(t, r, 'name')], `صنف بدون اسم${code ? ` (الكود ${code})` : ''}`, 'لم يدخل');
        continue;
      }
      if (products.some(p => plain(p.name) === plain(name))) {
        say('bad', t, [at(t, r, 'name')], `الصنف «${name}» مكتوب مرتين`, 'دخل مرة واحدة');
        continue;
      }
      let id = db.products.find(p => plain(p.name) === plain(name))?.id ?? code;
      if (!code) {
        say('bad', t, [at(t, r, 'code')], `«${name}» بدون كود`);
        id ||= `N-${pad(r.n + 1, 3)}`;
      } else if (codes.has(code)) {
        for (let k = 2; products.some(p => p.id === id); k++) id = `${code}-${k}`;
        say(
          'bad',
          t,
          [at(t, r, 'code')],
          `الكود ${code} مكتوب لصنفين: «${codes.get(code)}» و«${name}»`,
          `دخل «${name}» بالكود ${id} مؤقتاً`,
        );
      } else codes.set(code, name);

      const p = packing(text(c.pack), text(c.weight)),
        cost = numb(c.cost) ?? 0,
        sale = (f: string) => r2((numb(c[f]) ?? 0) / (o.vatIncluded ? 1.15 : 1)),
        wholesale = sale('wholesale'),
        retail = sale('retail') || wholesale,
        category = text(c.category),
        icon = guessIcon(name, category);
      if (p.expected)
        say(
          'bad',
          t,
          [at(t, r, 'weight')],
          `وزن «${name}» مكتوب ${p.kg} كغ، والتعبئة (${p.pack}) تساوي ${p.expected} كغ`,
          `اعتمد النظام ${p.expected} كغ`,
        );
      if (p.perBox) boxes.push(name);
      if (cost && wholesale && wholesale < cost)
        say('bad', t, [at(t, r, 'wholesale')], `سعر جملة «${name}» (${wholesale}) أقل من تكلفته (${cost})`);
      if (wholesale && retail < wholesale)
        say('bad', t, [at(t, r, 'retail')], `سعر تجزئة «${name}» (${retail}) أقل من سعر الجملة (${wholesale})`);
      if (!wholesale) say('warn', t, [at(t, r, 'wholesale')], `«${name}» بدون سعر جملة`);
      const min = numb(c.min) ?? limit ?? 10;
      products.push({
        ...blankProduct(),
        id,
        name,
        category: category || 'غير مصنف',
        pack: p.pack,
        unitsPerCarton: p.units,
        cartonKg: p.expected ?? p.kg,
        barcode: text(c.barcode),
        priceWholesale: wholesale,
        priceRetail: retail,
        priceKey: wholesale,
        cost,
        minStock: min,
        icon,
        color: LOOKS[icon].color,
        color2: LOOKS[icon].color2,
      });

      // What is there now: the opening count with everything that came in and went out since
      const moved = (f: 'received' | 'sold', m: Map<string, number>, logged: boolean) =>
          logged ? (m.get(plain(name)) ?? (c[f]?.f === undefined ? (numb(c[f]) ?? 0) : 0)) : (numb(c[f]) ?? 0),
        start = numb(c.opening),
        qty =
          start === undefined
            ? (numb(c.balance) ?? 0)
            : start + moved('received', inLog, hasLog.stockIn) - moved('sold', outLog, hasLog.sales);
      if (db.batches.some(b => b.productId === id) || db.pendingStock?.some(x => x.productId === id)) continue;
      if (qty < 0)
        say(
          'bad',
          t,
          [at(t, r, 'sold')],
          `المبيعات المسجلة من «${name}» أكثر من المتوفر بـ ${arCartons(-qty)}`,
          'دخل الرصيد صفراً',
        );
      if (qty > 0) counted++;
      if (qty > 0 && qty <= min) low.push(name);
      const q = Math.floor(qty);
      if (q <= 0) continue;
      if (!cost) {
        noCost.push(name);
        continue;
      }
      const written = day(c.expiry),
        expiryDate = o.expiry[id] || written;
      if (expiryDate && expiryDate > o.today) opening.push({ productId: id, qty: q, unitCost: cost, expiryDate });
      else {
        if (written && written <= o.today)
          say('bad', t, [at(t, r, 'expiry')], `صلاحية «${name}» انتهت في ${fmtDate(written)}`, 'لم تدخل الكمية المخزون');
        pending.push({ productId: id, qty: q, unitCost: cost });
      }
    }
    if (noCost.length) say('bad', t, [], `أصناف لها رصيد بدون تكلفة: ${list(noCost)}`, 'لم تدخل الكميات حتى تُكتب التكلفة');
    if (counted > 3 && low.length === counted)
      say(
        'info',
        t,
        [],
        `حد التنبيه ${limit ?? ''} يساوي رصيد الأصناف أو يزيد عنه، فكلها تظهر منخفضة`,
        'النظام يقترح حداً لكل صنف حسب سرعة بيعه',
      );
    if (boxes.length)
      say(
        'info',
        t,
        [],
        `وزن ${arItems(boxes.length, 'of')} مكتوب بالغرام، مثل «${boxes[0]}»`,
        'اعتُبر وزن العلبة الواحدة، وحُسب وزن الكرتونة منه',
      );
  }
  if (pending.length)
    say(
      'warn',
      used('products')[0],
      [],
      `لا يوجد تاريخ انتهاء صلاحية لبضاعة ${arItems(pending.length, 'of')}`,
      'تنتظر الكميات في شاشة «استلام بضاعة» ولا تدخل المخزون قبل كتابة التاريخ',
    );
  if (products.length)
    say(
      'warn',
      used('products')[0],
      [],
      'الملف لا يوضح هل أسعار البيع قبل الضريبة أو شاملة لها',
      o.vatIncluded ? 'اعتُبرت شاملة، وخُصمت منها 15%' : 'اعتُبرت قبل الضريبة، وتضاف 15% في الفاتورة',
    );
  for (const kind of ['stockIn', 'sales'] as const) {
    const lost = rows(kind).filter(x => !products.some(p => plain(p.name) === plain(text(x.c.name))));
    if (products.length && lost.length)
      say(
        'bad',
        lost[0].t,
        lost.map(x => at(x.t, x.r, 'name')),
        `أصناف غير موجودة في قائمة الأصناف: ${list([...new Set(lost.map(x => text(x.c.name)))])}`,
        'لم تُحسب حركتها',
      );
  }

  // ---------- customers and leads ----------
  const customers: Customer[] = [],
    leads: Lead[] = [],
    codeOf = new Map<string, string>(),
    fileCodes = rows('customers').map(x => text(x.c.code)),
    /** The company as it will be, so that new codes and names are checked against everything. */
    all: DB = { ...db, customers: [...db.customers], leads: [...db.leads] };
  const byName = (name: string) => {
    const k = plain(name);
    return { customer: all.customers.find(c => plain(c.name) === k), lead: all.leads.find(l => plain(l.name) === k) };
  };
  const addCustomer = (x: Partial<Customer> & Pick<Customer, 'name' | 'type'>, code = ''): Customer => {
    const known = db.customers.find(c => (code && c.id === code) || plain(c.name) === plain(x.name)),
      city = x.city || 'الرياض',
      c: Customer = {
        ...blankCustomer(x.type),
        visitDays: [],
        since: '', // unknown is better than today, which would count an old customer as a new account
        ...x,
        city,
        id: known?.id ?? (code || nextCustomerId(all, fileCodes)),
        ...placeOf(all, city, x.district ?? ''),
      };
    if (!known) all.customers.push(c);
    customers.push(c);
    return c;
  };
  const addLead = (x: Partial<Lead> & Pick<Lead, 'name'>, code = ''): Lead => {
    const known = all.leads.find(l => plain(l.name) === plain(x.name)),
      free = () => `LD-${pad(Math.max(0, ...all.leads.map(l => Number(/^LD-(\d+)$/.exec(l.id)?.[1] ?? 0))) + 1, 3)}`,
      l: Lead = {
        date: o.today,
        repId: '',
        type: pick(TYPES, x.name) ?? 'مؤسسة',
        city: 'الرياض',
        district: '',
        contact: '',
        phone: '',
        heat: 'warm',
        stage: 'contact',
        monthly: 0,
        action: '',
        ...x,
        id: known?.id ?? (code && !all.leads.some(y => y.id === code) ? code : free()),
      };
    if (!known) all.leads.push(l);
    leads.push(l);
    return l;
  };
  const badVat: string[] = [],
    badCr: string[] = [],
    noPhone: string[] = [],
    noLimit: string[] = [],
    noTax: string[] = [];
  for (const { t, r, c } of rows('customers')) {
    const name = text(c.name),
      code = text(c.code);
    if (!name) {
      say('bad', t, [at(t, r, 'name')], `عميل بدون اسم${code ? ` (الكود ${code})` : ''}`, 'لم يدخل');
      continue;
    }
    const twin = customers.find(x => plain(x.name) === plain(name)),
      clash = code
        ? (customers.find(x => x.id === code) ?? all.customers.find(x => x.id === WALK_IN && code === WALK_IN))
        : undefined;
    if (twin) {
      say('bad', t, [at(t, r, 'name')], `العميل «${name}» مكتوب مرتين`, 'دخل مرة واحدة');
      if (code) codeOf.set(code, twin.id);
      continue;
    }
    if (clash)
      say('bad', t, [at(t, r, 'code')], `الكود ${code} مكتوب لعميلين: «${clash.name}» و«${name}»`, 'أخذ الثاني كوداً جديداً');
    const cityText = text(c.city),
      city = pick(CITY, cityText) ?? cityText,
      status = pick(STATUS, text(c.status)) ?? 'active',
      pay = plain(text(c.pay)),
      credit = pay.includes(plain('آجل')) || (!pay && !!numb(c.limit)),
      vatNo = normalizeDigits(text(c.vat)).replace(/\D/g, ''),
      crNo = normalizeDigits(text(c.cr)).replace(/\D/g, ''),
      type = pick(TYPES, text(c.type)) ?? pick(TYPES, name) ?? 'مؤسسة',
      base = {
        name,
        type,
        city,
        district: text(c.district),
        contact: text(c.owner),
        phone: phone(text(c.phone)),
        repId: repId(text(c.rep)),
        note: text(c.note) || undefined,
      };
    if (vatNo && !isValidVatNo(vatNo)) badVat.push(name);
    if (crNo && crNo.length !== 10) badCr.push(name);
    if (!base.phone) noPhone.push(name);
    if (status === 'lead' && !byName(name).customer) {
      addLead({ ...base, date: day(c.since) ?? o.today, action: 'استكمال فتح الحساب' });
      continue;
    }
    if (credit && !numb(c.limit)) noLimit.push(name);
    if (credit && !vatNo) noTax.push(name);
    const x = addCustomer(
      {
        ...base,
        status: status === 'lead' ? 'review' : status,
        vatNo: vatNo || undefined,
        crNo: crNo || undefined,
        owner: text(c.owner) || undefined,
        accountant: text(c.accountant) || undefined,
        accountantPhone: phone(text(c.accountantPhone)) || undefined,
        creditLimit: credit ? (numb(c.limit) ?? 0) : 0,
        termsDays: credit ? (numb(c.terms) ?? 30) : 0,
        since: day(c.since) ?? '',
      },
      clash ? '' : code,
    );
    if (code) codeOf.set(code, x.id);
  }
  const customerSheet = used('customers')[0];
  if (badVat.length) say('bad', customerSheet, [], `الرقم الضريبي غير صحيح (15 رقماً يبدأ بـ 3 وينتهي بـ 3): ${list(badVat)}`);
  if (badCr.length) say('bad', customerSheet, [], `رقم السجل التجاري يجب أن يكون 10 أرقام: ${list(badCr)}`);
  if (noPhone.length) say('warn', customerSheet, [], `عملاء بدون رقم جوال: ${list(noPhone)}`);
  if (noLimit.length) say('warn', customerSheet, [], `عملاء آجل بدون حد ائتماني: ${list(noLimit)}`, 'يشترون نقداً حتى يُكتب الحد');
  if (noTax.length)
    say('warn', customerSheet, [], `عملاء آجل بدون رقم ضريبي: ${list(noTax)}`, 'تصدر لهم فواتير مبسطة حتى يُكتب الرقم');

  for (const { c } of rows('leads')) {
    const name = text(c.name);
    if (!name) continue;
    const stage = pick(STAGES, text(c.stage)) ?? 'contact',
      known = byName(name).customer,
      closed = stage === 'won' || stage === 'lost',
      x: Parameters<typeof addLead>[0] = {
        name,
        ...splitPlace(text(c.place)),
        date: day(c.date) ?? o.today,
        repId: repId(text(c.rep)),
        contact: text(c.contact),
        phone: phone(text(c.phone)),
        heat: pick(HEATS, text(c.heat)) ?? 'warm',
        stage,
        monthly: numb(c.monthly) ?? 0,
        action: closed ? '' : text(c.action),
        nextDate: closed ? undefined : day(c.next),
        ...(closed ? { closedAt: day(c.next) ?? o.today } : {}),
        ...(stage === 'lost' ? { lostReason: text(c.action) || 'مرفوض' } : {}),
      };
    if (stage === 'won')
      x.customerId = (
        known ??
        addCustomer({
          name,
          type: pick(TYPES, name) ?? 'مؤسسة',
          city: x.city,
          district: x.district,
          contact: x.contact,
          phone: x.phone,
          repId: x.repId,
          since: x.closedAt,
        })
      ).id;
    addLead(x, text(c.code));
  }

  /** The customer or lead a record talks about. A name that is in no list is added with what the record says about it. */
  const added = new Map<Table, string[]>();
  const party = (
    t: Table,
    name: string,
    hint: { code?: string; fresh?: boolean; city?: string; district?: string; repId?: string } = {},
  ) => {
    const coded = hint.code ? all.customers.find(c => c.id === (codeOf.get(hint.code!) ?? hint.code)) : undefined,
      { customer, lead } = byName(name);
    if (coded ?? customer) return { customerId: (coded ?? customer)!.id };
    if (lead) return { customerId: '', leadId: lead.id };
    added.set(t, [...(added.get(t) ?? []), name]);
    const place = { city: hint.city || undefined, district: hint.district ?? '', repId: hint.repId ?? '' };
    return hint.fresh
      ? { customerId: '', leadId: addLead({ name, ...place, city: place.city ?? 'الرياض' }).id }
      : { customerId: addCustomer({ name, type: pick(TYPES, name) ?? 'مؤسسة', ...place }).id };
  };

  // ---------- branches, visits and open invoices ----------
  const branches: Branch[] = [],
    visits: Omit<Visit, 'id'>[] = [],
    /** Visits known only from the dates written next to a branch. */
    siteVisits: Omit<Visit, 'id'>[] = [],
    dues: OpenDue[] = [];
  const isOpen = (d?: string): d is string => !!d && d >= o.today;
  for (const { t, c } of rows('branches')) {
    const who = text(c.customer),
      code = text(c.customerCode),
      name = text(c.name) || 'الفرع الرئيسي',
      cityText = text(c.city);
    if (!who && !code) continue;
    const { customerId } = party(t, who || code, { code, city: pick(CITY, cityText) ?? cityText, district: text(c.district) });
    if (!customerId) continue; // a lead has no branches yet
    const home = all.customers.find(x => x.id === customerId)!,
      known = [...db.branches, ...branches].find(b => b.customerId === customerId && plain(b.name) === plain(name)),
      wanted = text(c.code),
      b: Branch = {
        id:
          known?.id ??
          (wanted && ![...db.branches, ...branches].some(x => x.id === wanted)
            ? wanted
            : `BR-${pad(db.branches.length + branches.length + 1, 3)}`),
        customerId,
        name,
        city: (pick(CITY, cityText) ?? cityText) || home.city,
        district: text(c.district),
        manager: text(c.manager),
        phone: phone(text(c.phone)),
        grade: (/[abc]/i.exec(text(c.grade))?.[0].toUpperCase() as Branch['grade']) ?? 'B',
        shelf: pick(SHELVES, text(c.shelf)) ?? 'setup',
        note: text(c.note) || undefined,
      },
      base = {
        repId: home.repId,
        customerId,
        branchId: b.id,
        plannedTime: '10:00',
        kind: 'visit' as const,
        goal: 'display' as const,
      },
      last = day(c.last),
      next = day(c.next);
    branches.push(b);
    if (last && last <= o.today)
      siteVisits.push({
        ...base,
        date: last,
        status: 'done',
        ...(next && !isOpen(next) ? { action: 'الزيارة القادمة للمعرض', nextDate: next } : {}),
      });
    if (isOpen(next)) siteVisits.push({ ...base, date: next, status: 'planned' });
  }
  /** The state words of both visit lists, against what the date says. */
  const visitOf = (t: Table, r: Row, extra: Omit<Visit, 'id' | 'date' | 'status' | 'plannedTime'>): void => {
    const date = day(r.c.date),
      state = plain(text(r.c.status)),
      next = day(r.c.next),
      off = state.includes(plain('ملغي')) || state.includes(plain('مؤجل'));
    if (!date) return void say('bad', t, [at(t, r, 'date')], `زيارة «${text(r.c.name)}» بدون تاريخ`, 'لم تدخل');
    if (off) {
      visits.push({ ...extra, date, plannedTime: '10:00', status: 'skipped', note: text(r.c.status) });
      if (isOpen(next)) visits.push({ ...extra, result: undefined, date: next, plannedTime: '10:00', status: 'planned' });
      return;
    }
    const done = date < o.today || state.includes(plain('مكتمل')) || !!extra.result;
    if (done && date <= o.today) visits.push({ ...extra, date, plannedTime: '10:00', status: 'done', nextDate: next });
    else visits.push({ ...extra, date, plannedTime: '10:00', status: 'planned' });
  };
  for (const { t, r, c } of rows('contacts')) {
    const name = text(c.name);
    if (!name) continue;
    const rep = repId(text(c.rep)),
      who = party(t, name, { repId: rep }),
      place = plain(text(c.branch)),
      branch = [...branches, ...db.branches].find(b => b.customerId === who.customerId && place && plain(b.name) === place);
    visitOf(t, r, {
      ...who,
      repId: rep || (all.customers.find(x => x.id === who.customerId)?.repId ?? ''),
      branchId: branch?.id,
      kind: pick(KINDS, text(c.kind)) ?? 'visit',
      goal: pick(GOALS, text(c.goal)) ?? 'display',
      result: text(c.result) || undefined,
      action: text(c.action) || undefined,
    });
  }
  for (const { t, r, c } of rows('dayVisits')) {
    const name = text(c.name);
    if (!name) continue;
    const rep = repId(text(c.rep)),
      amount = numb(c.amount);
    visitOf(t, r, {
      ...party(t, name, { ...splitPlace(text(c.place)), repId: rep, fresh: plain(text(c.cls)).includes(plain('جديد')) }),
      repId: rep,
      kind: 'visit',
      goal: pick(GOALS, text(c.goal)) ?? 'order',
      samples: plain(text(c.samples)) === plain('نعم') || undefined,
      result: text(c.result) || undefined,
      ...(amount ? { amount } : {}),
      note: text(c.note) || undefined,
    });
  }
  for (const v of siteVisits)
    if (!visits.some(x => x.customerId === v.customerId && x.date === v.date && (!x.branchId || x.branchId === v.branchId)))
      visits.push(v);
  let settled = 0;
  for (const { t, r, c } of rows('dues')) {
    const name = text(c.name),
      id = text(c.code),
      amount = numb(c.amount) ?? 0,
      paid = numb(c.paid) ?? 0,
      left = r2(amount - paid),
      date = day(c.date);
    if (!name || !amount) continue;
    if (paid > amount)
      say('bad', t, [at(t, r, 'paid')], `المسدد من الفاتورة ${id} (${num(paid)}) أكبر من قيمتها (${num(amount)})`);
    if (left <= 0) {
      settled++;
      continue;
    }
    if (!id || dues.some(d => d.id === id)) {
      say('bad', t, [at(t, r, 'code')], id ? `رقم الفاتورة ${id} مكرر` : `فاتورة «${name}» بدون رقم`, 'لم يدخل رصيدها');
      continue;
    }
    if (db.invoices.some(i => i.id === id)) continue;
    if (!date) say('warn', t, [at(t, r, 'date')], `الفاتورة ${id} بدون تاريخ`, 'اعتُبرت بتاريخ اليوم');
    const from = date ?? o.today,
      who = party(t, name);
    if (!who.customerId) {
      say('bad', t, [at(t, r, 'name')], `الفاتورة ${id} على «${name}» وهو عميل محتمل`, 'لم يدخل رصيدها');
      continue;
    }
    dues.push({
      id,
      customerId: who.customerId,
      date: from,
      dueDate: (numb(c.terms) === undefined ? day(c.due) : undefined) ?? addDays(from, numb(c.terms) ?? 0),
      amount: left,
      note: paid ? `قيمتها ${num(amount)}، سُدد منها ${num(paid)}` : undefined,
    });
  }
  if (settled) say('info', used('dues')[0], [], `${arInvoices(settled)} مسددة بالكامل`, 'لا تدخل النظام لأنه لا رصيد عليها');
  for (const [t, names] of added) {
    const n = [...new Set(names)];
    say(
      'warn',
      t,
      [],
      `${n.length > 1 ? 'أسماء مذكورة هنا وليست' : 'اسم مذكور هنا وليس'} في قائمة العملاء: ${list(n)}`,
      'أضافه النظام بالاسم، وتُكمل بياناته لاحقاً',
    );
  }
  if (noTarget.length) say('warn', undefined, [], `مناديب مذكورون في السجلات بدون هدف: ${list([...new Set(noTarget)])}`);

  // ---------- offers ----------
  const promotions: Promotion[] = [];
  for (const { t, r, c } of rows('offers')) {
    const name = text(c.name),
      details = normalizeDigits(text(c.details)),
      bonus = /(\d+)\s*\p{L}*\s*\+\s*(\d+)/u.exec(details),
      disc = /(\d+(?:\.\d+)?)\s*[%٪]/.exec(details),
      from = day(c.from) ?? o.today,
      to = day(c.to) ?? addDays(from, 14),
      items = [...db.products, ...products];
    if (!name || promotions.some(p => plain(p.name) === plain(name))) continue;
    if (!bonus && !disc) {
      say('warn', t, [at(t, r, 'details')], `عرض «${name}» لا يوضح الخصم أو الكمية المجانية`, 'لم يدخل');
      continue;
    }
    // Items named in the details, else the family of sweets they mention, else everything
    const words = plain(details),
      named = items.filter(p => words.includes(plain(p.name)) || (p.category && words.includes(plain(p.category)))),
      family = LOOKS[guessIcon(details)].words,
      same = family ? items.filter(p => family.test(p.name)) : [],
      picked = named.length ? named : same;
    if (!picked.length)
      say(
        'info',
        t,
        [at(t, r, 'details')],
        `عرض «${name}» لا يسمي أصنافاً من القائمة`,
        'دخل على كل الأصناف، ويُعدّل من شاشة العروض',
      );
    promotions.push({
      id: text(c.code) || `PR-${pad(db.promotions.length + promotions.length + 1, 3)}`,
      name,
      productIds: [...new Set((picked.length ? picked : items).map(p => p.id))],
      discPct: bonus ? 0 : Number(disc![1]),
      ...(bonus ? { bonus: { buy: Number(bonus[1]), free: Number(bonus[2]) } } : {}),
      from,
      to,
      target: text(c.target) || 'كل العملاء',
      status: to < o.today ? 'ended' : from > o.today ? 'scheduled' : 'active',
      replies: [],
    });
  }

  // ---------- the 90-day plan ----------
  const tasks: PlanTask[] = [];
  for (const { c } of rows('tasks')) {
    const title = text(c.name);
    if (!title) continue;
    const state = plain(text(c.status)),
      known = db.tasks.find(t => plain(t.title) === plain(title));
    tasks.push({
      id: known?.id ?? `T-${pad(db.tasks.length + tasks.length + 1, 2)}`,
      phase: text(c.phase).replace(/^\d+\s*[.)-]\s*/, '') || 'الخطة',
      title,
      owner: text(c.owner),
      ...taskDates(text(c.when), o.planStart),
      status: state.includes(plain('مكتمل')) ? 'done' : state.includes(plain('تنفيذ')) ? 'doing' : 'todo',
      note: text(c.note) || undefined,
    });
  }

  return {
    data: {
      company: {},
      plan,
      products,
      opening,
      pending,
      reps: newReps,
      suppliers: [],
      customers,
      branches,
      leads,
      visits,
      tasks,
      promotions,
      dues,
    },
    issues: issues.sort((a, b) => ORDER[a.level] - ORDER[b.level]),
  };
}
const ORDER = { bad: 0, warn: 1, info: 2 };

/** "ملخص المخزون والدوران، الخانات J4 وK6" */
export const place = (w: NonNullable<Issue['where']>) =>
  [`ورقة ${w.sheet}`, w.cells.length ? `${w.cells.length > 1 ? 'الخانات' : 'الخانة'} ${w.cells.join(' و')}` : '']
    .filter(Boolean)
    .join('، ');

/** The notes as plain text, ready to send to whoever keeps the files. */
export function issuesText(issues: Issue[]) {
  const line = (i: Issue) => `- ${i.text}${i.where ? ` (${place(i.where)})` : ''}`;
  return (Object.keys(LEVEL) as Issue['level'][])
    .map(l => ({ l, x: issues.filter(i => i.level === l) }))
    .filter(g => g.x.length)
    .map(g => `${LEVEL[g.l].label}:\n${g.x.map(line).join('\n')}`)
    .join('\n\n');
}
export const arSheets = (n: number) => arCount(n, ['ورقة', 'ورقتان', 'أوراق', 'ورقة']);
