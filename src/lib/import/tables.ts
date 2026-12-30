import { normalizeDigits } from '../num';
import { cellRef, type XBook, type XCell } from '../xlsx';

/**
 * Finds the lists inside the company's Excel files. A sheet is known by its column titles, not by its name or its place in the file,
 * so columns can move and new ones can be added without breaking the import.
 */
export type Kind =
  | 'products'
  | 'stockIn'
  | 'sales'
  | 'targets'
  | 'week'
  | 'tasks'
  | 'customers'
  | 'branches'
  | 'contacts'
  | 'dayVisits'
  | 'dues'
  | 'offers'
  | 'leads';
interface Spec {
  label: string;
  /** Columns a sheet must have to be this list. The first one names the record. */
  need: string[];
  cols: Record<string, string[]>;
}
export const LISTS: Record<Kind, Spec> = {
  products: {
    label: 'الأصناف والمخزون',
    need: ['name', 'code'],
    cols: {
      code: ['كود المنتج', 'كود الصنف', 'رقم الصنف', 'رمز الصنف'],
      category: ['الفئة', 'فئة الصنف'],
      name: ['وصف المنتج', 'اسم المنتج', 'اسم الصنف', 'الصنف'],
      pack: ['أحجام التعبئة', 'حجم التعبئة', 'التعبئة'],
      weight: ['الوزن', 'وزن الكرتون'],
      cost: ['تكلفة الكرتون', 'التكلفة', 'سعر التكلفة'],
      wholesale: ['سعر الجملة'],
      retail: ['سعر التجزئة', 'سعر المفرق'],
      opening: ['رصيد أول المدة', 'الرصيد الافتتاحي'],
      received: ['الوارد'],
      sold: ['المبيعات', 'المنصرف'],
      balance: ['الرصيد الحالي', 'الرصيد', 'الكمية'],
      min: ['حد التنبيه', 'الحد الأدنى'],
      expiry: ['تاريخ الانتهاء', 'تاريخ انتهاء الصلاحية', 'تاريخ الصلاحية', 'الصلاحية'],
      barcode: ['الباركود', 'باركود'],
    },
  },
  stockIn: {
    label: 'حركة الوارد',
    need: ['name', 'qty', 'date'],
    cols: {
      date: ['التاريخ'],
      ref: ['رقم الفاتورة / الشحنة'],
      name: ['وصف المنتج', 'اسم المنتج', 'اسم الصنف', 'الصنف'],
      qty: ['الكمية الواردة'],
      cost: ['تكلفة الكرتون'],
      supplier: ['المورد / ملاحظات', 'المورد'],
    },
  },
  sales: {
    label: 'سجل المبيعات',
    need: ['name', 'qty', 'date'],
    cols: {
      date: ['التاريخ'],
      ref: ['رقم الفاتورة'],
      customer: ['اسم العميل / المعرض', 'اسم العميل'],
      type: ['نوع البيع'],
      name: ['وصف المنتج', 'اسم المنتج', 'اسم الصنف', 'الصنف'],
      qty: ['الكمية المباعة'],
      price: ['سعر الكرتون'],
      note: ['ملاحظات'],
    },
  },
  targets: {
    label: 'أهداف المناديب',
    need: ['name', 'target', 'pct'],
    cols: {
      name: ['اسم المندوب', 'المندوب'],
      sector: ['القطاع / المنطقة المستهدفة', 'القطاع'],
      territory: ['المنطقة المغطاة', 'المنطقة'],
      target: ['الهدف الشهري'],
      day: ['الهدف اليومي'],
      visits: ['الزيارات المستهدفة أسبوعياً', 'الزيارات أسبوعياً'],
      accounts: ['هدف فتح حسابات جديدة / شهر', 'حسابات جديدة / شهر'],
      pct: ['نسبة العمولة'],
      phone: ['رقم الجوال', 'الجوال'],
    },
  },
  week: {
    label: 'المتابعة الأسبوعية',
    need: ['name', 'week'],
    cols: {
      week: ['الأسبوع'],
      name: ['اسم المندوب'],
      target: ['الهدف الأسبوعي'],
      sales: ['المبيعات المحققة'],
      rating: ['التقييم التلقائي'],
    },
  },
  tasks: {
    label: 'مهام الخطة',
    need: ['name', 'when'],
    cols: {
      phase: ['المرحلة'],
      name: ['المهمة التفصيلية', 'المهمة'],
      owner: ['المسؤول'],
      when: ['التوقيت المستهدف', 'التوقيت'],
      status: ['حالة الإنجاز', 'الحالة'],
      note: ['ملاحظات'],
    },
  },
  customers: {
    label: 'العملاء',
    need: ['name', 'phone'],
    cols: {
      code: ['كود العميل', 'رقم العميل'],
      name: ['اسم العميل / الشركة', 'اسم العميل', 'العميل'],
      type: ['نوع المنشأة', 'النوع'],
      cr: ['السجل التجاري'],
      vat: ['الرقم الضريبي'],
      city: ['المدينة'],
      district: ['الحي / العنوان', 'الحي', 'العنوان'],
      owner: ['المالك / المدير العام', 'المالك'],
      phone: ['جوال المسؤول', 'رقم الجوال', 'الجوال', 'الهاتف'],
      accountant: ['المحاسب / المشتريات', 'المحاسب'],
      accountantPhone: ['جوال المحاسب'],
      status: ['حالة الحساب'],
      pay: ['نوع التعامل'],
      limit: ['الحد الائتماني'],
      terms: ['مدة السداد'],
      rep: ['المندوب المسؤول', 'المندوب'],
      since: ['تاريخ فتح الحساب'],
      note: ['ملاحظات'],
    },
  },
  branches: {
    label: 'المعارض والفروع',
    need: ['name', 'shelf'],
    cols: {
      code: ['كود المعرض', 'كود الفرع'],
      customerCode: ['كود العميل'],
      customer: ['اسم العميل'],
      name: ['اسم المعرض / الفرع', 'اسم الفرع', 'اسم المعرض'],
      city: ['المدينة'],
      district: ['الحي / العنوان التفصيلي', 'الحي / العنوان', 'الحي'],
      manager: ['مدير المعرض', 'مدير الفرع'],
      phone: ['رقم الجوال', 'الجوال'],
      grade: ['تصنيف المعرض', 'التصنيف'],
      shelf: ['حالة العرض والتوفر', 'حالة العرض'],
      last: ['تاريخ آخر زيارة'],
      next: ['تاريخ الزيارة القادمة'],
      note: ['ملاحظات المعرض', 'ملاحظات'],
    },
  },
  contacts: {
    label: 'سجل الزيارات',
    need: ['name', 'date', 'kind'],
    cols: {
      code: ['رقم الزيارة'],
      date: ['التاريخ'],
      name: ['اسم العميل'],
      branch: ['اسم المعرض / الفرع'],
      rep: ['المندوب', 'اسم المندوب'],
      kind: ['نوع التواصل'],
      goal: ['الغرض من الزيارة'],
      result: ['نتيجة المتابعة'],
      action: ['الإجراء المطلوب'],
      next: ['تاريخ المتابعة القادمة'],
      status: ['الحالة'],
    },
  },
  dayVisits: {
    label: 'خطة الزيارات اليومية',
    need: ['name', 'date', 'goal'],
    cols: {
      date: ['التاريخ'],
      rep: ['اسم المندوب', 'المندوب'],
      place: ['المدينة / المنطقة'],
      name: ['اسم العميل / المعرض', 'اسم العميل'],
      cls: ['تصنيف العميل'],
      goal: ['هدف الزيارة'],
      samples: ['تقديم عينات'],
      result: ['نتيجة الزيارة'],
      amount: ['قيمة الطلبية'],
      next: ['تاريخ المتابعة القادمة'],
      status: ['حالة الزيارة'],
      note: ['ملاحظات'],
    },
  },
  dues: {
    label: 'الفواتير والتحصيل',
    need: ['name', 'code', 'amount'],
    cols: {
      code: ['رقم الفاتورة'],
      date: ['تاريخ الفاتورة'],
      name: ['اسم العميل'],
      branch: ['اسم المعرض / الفرع'],
      amount: ['قيمة الفاتورة'],
      terms: ['مدة السداد'],
      due: ['تاريخ الاستحقاق'],
      paid: ['المبلغ المسدد'],
      method: ['طريقة الدفع'],
      note: ['ملاحظات'],
    },
  },
  offers: {
    label: 'العروض',
    need: ['name', 'from'],
    cols: {
      code: ['كود العرض'],
      name: ['اسم الحملة / العرض', 'اسم العرض'],
      target: ['الفئة المستهدفة / العميل'],
      details: ['تفاصيل العرض والمنتجات', 'تفاصيل العرض'],
      from: ['تاريخ البداية'],
      to: ['تاريخ النهاية'],
      reply: ['استجابة العميل'],
      note: ['ملاحظات التفعيل'],
    },
  },
  leads: {
    label: 'العملاء المحتملون',
    need: ['name', 'stage'],
    cols: {
      code: ['كود الفرصة'],
      date: ['تاريخ الإضافة'],
      rep: ['اسم المندوب', 'المندوب'],
      name: ['اسم العميل / المنشأة', 'اسم العميل'],
      place: ['المدينة / الحي', 'المدينة'],
      contact: ['الشخص المسؤول'],
      phone: ['رقم الجوال', 'الجوال'],
      heat: ['درجة الاهتمام'],
      stage: ['مرحلة البيع'],
      monthly: ['القيمة الشهرية المتوقعة'],
      action: ['الإجراء القادم'],
      next: ['تاريخ المتابعة'],
    },
  },
};

/** One spelling for all the ways a word is written: hamza, taa marbuta, marks, Arabic digits, spaces and punctuation. */
export const plain = (s: string) =>
  normalizeDigits(s)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** A column title without its unit: "تكلفة الكرتون (ريال)" is the same column as "تكلفة الكرتون". */
const title = (s: string) => plain(s.replace(/\([^)]*\)/g, ' '));
const KINDS = Object.keys(LISTS) as Kind[];
const TITLES = Object.fromEntries(
  KINDS.map(k => [
    k,
    new Map(Object.entries(LISTS[k].cols).flatMap(([field, names]) => names.map(n => [title(n), field] as const))),
  ]),
) as Record<Kind, Map<string, string>>;

export interface Row {
  /** Zero-based row in the sheet. */
  n: number;
  c: Record<string, XCell | undefined>;
  /** The row says that it is only an example. */
  sample: boolean;
}
export interface Table {
  id: string;
  file: string;
  sheet: string;
  kind: Kind;
  rows: Row[];
  /** Column of each field, and the title written above it. */
  col: Record<string, number>;
  head: Record<string, string>;
  /** Nothing but example rows, left in the file to show how it is filled. */
  example: boolean;
}
export interface FileScan {
  name: string;
  tables: Table[];
  /** Sheets with no list in them, such as a summary page. */
  other: string[];
  /** Goal of the month written in a page title, and the default low-stock limit, when the file has them. */
  goal?: number;
  limit?: number;
}

export const text = (c?: XCell) => (c?.v == null || typeof c.v === 'boolean' ? '' : String(c.v).replace(/\s+/g, ' ').trim());
/** The number in a cell, also when it was typed as text or with its unit. */
export function numb(c?: XCell): number | undefined {
  if (typeof c?.v === 'number') return c.v;
  const m = /-?\d+(?:\.\d+)?/.exec(normalizeDigits(text(c)));
  return m && !c?.date ? Number(m[0]) : undefined;
}
/** A date as YYYY-MM-DD: a real Excel date, or one typed as text with the day first or the year first. */
export function day(c?: XCell): string | undefined {
  if (c?.date) return text(c) || undefined;
  const m = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/.exec(normalizeDigits(text(c)).trim());
  if (!m) return undefined;
  const [y, mo, d] = m[1].length === 4 ? [m[1], m[2], m[3]] : [m[3], m[2], m[1]];
  if (y.length !== 4 || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return undefined;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
}
export const at = (t: Table, r: Row, field: string) => cellRef(r.n, t.col[field] ?? 0);

const SAMPLE = /نموذج تجريبي|نموذج توضيحي|مثال توضيحي|بيانات تجريبي|للتجربة/;
const TOTAL = /^(ال)?(اجمالي|مجموع)( |$)/;
/** Lists this short, in a file that marks examples elsewhere, are examples too. */
const FEW = 3;

export function scanBook(name: string, book: XBook): FileScan {
  const out: FileScan = { name, tables: [], other: [] };
  let marked = false;
  for (const s of book.sheets) {
    if (s.hidden) continue;
    let best: { kind: Kind; row: number; col: Record<string, number>; score: number } | undefined;
    for (let r = 0; r < Math.min(15, s.rows.length); r++) {
      const cells = s.rows[r];
      if (!cells) continue;
      const names = cells.map(c => title(text(c)));
      for (const kind of KINDS) {
        const col: Record<string, number> = {};
        names.forEach((h, k) => {
          const f = h && TITLES[kind].get(h);
          if (f && !(f in col)) col[f] = k;
        });
        const score = Object.keys(col).length;
        if (score > (best?.score ?? 0) && LISTS[kind].need.every(f => f in col)) best = { kind, row: r, col, score };
      }
      for (const [k, c] of cells.entries()) {
        const words = text(c),
          goal = /هدف\D{0,12}(\d{4,})\s*ريال/.exec(normalizeDigits(words));
        if (goal) out.goal ??= Number(goal[1]);
        if (/حد التنبيه/.test(words) && !best) out.limit ??= numb(cells.slice(k + 1).find(x => typeof x?.v === 'number'));
      }
    }
    if (!best) {
      out.other.push(s.name);
      continue;
    }
    const { kind, col, row: top } = best,
      first = LISTS[kind].need[0],
      rows: Row[] = [];
    for (let r = top + 1; r < s.rows.length; r++) {
      const cells = s.rows[r];
      if (!cells) continue;
      const c = Object.fromEntries(Object.entries(col).map(([f, k]) => [f, cells[k]])),
        typed = Object.values(c).filter(x => x && x.v !== null && x.f === undefined).length;
      if (!text(c[first]) && typed < 2) continue;
      if (cells.some((x, k) => k < 3 && TOTAL.test(plain(text(x))))) continue;
      rows.push({ n: r, c, sample: cells.some(x => SAMPLE.test(text(x))) });
    }
    marked ||= rows.some(r => r.sample);
    out.tables.push({
      id: `${name}|${s.name}`,
      file: name,
      sheet: s.name,
      kind,
      rows,
      col,
      head: Object.fromEntries(Object.entries(col).map(([f, k]) => [f, text(s.rows[top]![k])])),
      example: false,
    });
  }
  for (const t of out.tables) t.example = t.rows.length > 0 && (t.rows.every(r => r.sample) || (marked && t.rows.length <= FEW));
  return out;
}

/** Cells of a calculated column where someone typed a value over the formula, so they stopped following the rest of the file. */
export function typedOver(t: Table) {
  const out: { field: string; cells: string[]; values: string[] }[] = [];
  for (const field of Object.keys(t.col)) {
    const typed = t.rows.filter(r => r.c[field] && r.c[field]!.f === undefined && r.c[field]!.v !== null),
      formulas = t.rows.filter(r => r.c[field]?.f !== undefined).length;
    if (typed.length && formulas >= 3 && formulas > typed.length)
      out.push({ field, cells: typed.map(r => at(t, r, field)), values: [...new Set(typed.map(r => text(r.c[field])))] });
  }
  return out;
}
