import { alerts } from '../alerts';
import { arCount } from '../ar';
import { fmtDate, relDays } from '../dates';
import { docExpiry } from '../selectors';
import { setupSteps } from '../setup';
import { REPORTS } from '../reports';
import { SERVER } from '../../data/remote';
import { NO, norm, stem, wordsOf, type Answer, type Question, type Rule } from './kit';
import { QUOTE_WORDS } from './orders';

type Link = NonNullable<Answer['links']>[number];
/** One button for each place, the first one highlighted. */
const buttons = (l: Link[], n = 3) =>
  l
    .filter((x, i) => l.findIndex(y => y.to === x.to) === i)
    .slice(0, n)
    .map((x, i) => ({ ...x, primary: !i }));

const today: Rule = ({ db, has }) => {
  if (
    !has(
      'لازم اعمل',
      'لازم نعمل',
      'شو عندي',
      'شو عنا اليوم',
      'اهم شي',
      'اهم الاشياء',
      'اركز',
      'تنبيه',
      'ملخص',
      'موجز',
      'الوضع اليوم',
      'كيف الوضع',
    )
  )
    return;
  const l = alerts(db).filter(a => a.key !== 'ai');
  if (!l.length) return { text: 'لا يوجد ما يستعجل اليوم.', links: [{ label: 'لوحة التحكم', to: '/' }] };
  return {
    text: `${arCount(l.length, ['أمر واحد يحتاج', 'أمران يحتاجان', 'أمور تحتاج', 'أمراً يحتاج'])} انتباهك${l.length > 1 ? '، والأهم أولاً' : ''}:`,
    table: { head: ['الأمر', 'التفاصيل'], rows: l.slice(0, 8).map(a => [a.text, a.sub]) },
    links: buttons(l.map(a => ({ label: a.cta, to: a.to }))),
  };
};
const setup: Rule = ({ db, has }) => {
  if (!has('تجهيز', 'نجهز', 'لنبدا', 'لابدا', 'كيف نبدا', 'كيف ابدا', 'من وين ابدا', 'من وين نبدا', 'نبلش', 'ابلش')) return;
  if (db.mode === 'demo')
    return {
      guide: true,
      text: 'هذه نسخة العرض ببيانات تجريبية. لتبدأ بشركتك افتح صفحة الاستيراد وضع فيها ملفات الإكسل، وتفتح لك نسخة خاصة بالشركة لا تختلط مع بيانات العرض.',
      links: [{ label: 'استيراد من إكسل', to: '/import', primary: true }],
    };
  const steps = setupSteps(db),
    left = steps.filter(s => !s.done);
  if (!steps.length) return NO;
  if (!left.length)
    return {
      guide: true,
      text: 'التجهيز مكتمل، وتقدر تبدأ البيع والتحصيل على النظام.',
      links: [{ label: 'لوحة التحكم', to: '/' }],
    };
  return {
    guide: true,
    text: `باقي ${arCount(left.length, ['خطوة واحدة', 'خطوتان', 'خطوات', 'خطوة'])} ليكتمل تجهيز النظام، ابدأ بأولها:`,
    table: { head: ['الخطوة', 'التفاصيل'], rows: left.map(s => [s.title, s.sub]) },
    links: buttons(left.map(s => ({ label: `${s.cta}: ${s.title}`, to: s.to }))),
  };
};
const papers: Rule = ({ db, has }) => {
  if (!has('اقام', 'وثيق', 'وثائق', 'رخص', 'ترخيص', 'استماره', 'تامين')) return;
  const l = db.compliance
      .map(d => ({ d, ...docExpiry(d) }))
      .filter(x => x.days <= 30)
      .sort((a, b) => a.days - b.days),
    links = [{ label: 'مركز الوثائق', to: '/compliance' }];
  if (!db.compliance.length)
    return { text: 'لم تُضف الوثائق بعد. أضف السجل التجاري والرخص والإقامات مع تاريخ انتهائها، والنظام ينبهك قبل الموعد.', links };
  if (!l.length) return { text: 'لا توجد وثائق منتهية أو تنتهي خلال 30 يوماً.', links };
  return {
    text: `${arCount(l.length, ['وثيقة واحدة', 'وثيقتان', 'وثائق', 'وثيقة'])} منتهية أو تنتهي خلال 30 يوماً.`,
    table: {
      head: ['الوثيقة', 'الانتهاء', 'المسؤول'],
      rows: l.slice(0, 8).map(x => [x.d.title, `${fmtDate(x.d.expiryDate)} (${relDays(x.days)})`, x.d.owner]),
    },
    links,
  };
};

interface Step {
  words: string[];
  /** Pieces of text instead of single words. */
  parts?: string[];
  /** With one of these words the question is about something else. */
  not?: string[];
  text: string;
  label: string;
  /** What it takes to do it. */
  op: string;
  to: string;
}
/** Putting a mistake right: nothing that is in the books is ever edited or deleted. */
const FIX = ['صحح', 'اصحح', 'نصحح', 'تصحيح', 'عدل', 'اعدل', 'نعدل', 'تعديل', 'الغي', 'نلغي', 'الغاء', 'احذف', 'نحذف', 'حذف'];
const FACTORY = ['شراء', 'اطلب', 'مشتريات', 'مورد', 'موردين', 'مصنع'],
  ORDER = ['طلب', 'طلبات', 'طلبيه', 'طلبيات', 'اوردر'];
const MEND: Step[] = [
  {
    words: [],
    parts: QUOTE_WORDS,
    text: 'افتح العرض واضغط «تعديل». العرض المرسل يبقى سعره ثابتاً للعميل، والسعر الأقل من قائمته يحتاج موافقة. وإذا لم يعجب العميل فاضغط «لم يتم» مع السبب.',
    label: 'عروض الأسعار',
    op: 'quoteSave',
    to: '/sales/orders?tab=quotes',
  },
  {
    words: ORDER,
    not: [...FACTORY, 'فاتوره', 'فواتير'],
    text: 'قبل التجهيز افتح الطلب واضغط «تعديل». وإذا بدأ تجهيزه فاضغط «إرجاع للتعديل» أولاً، فتُفك كراتينه المحجوزة. و«إلغاء الطلب» يطلب السبب، ويبقى الطلب في السجل ملغى.',
    label: 'الطلبات',
    op: 'orderSave',
    to: '/sales/orders?tab=list',
  },
  {
    words: ['شحنه', 'شحنات', 'شاحنه', 'حموله'],
    text: 'قبل انطلاق الشاحنة تعدّل الشحنة أو تحذفها من ملفها. وبعد الانطلاق اضغط «تراجع عن الانطلاق»، فتُلغى فاتورة المصنع بقيد عكسي، ثم عدّل الحمولة وسجّل الانطلاق من جديد. والمصروف الخطأ يُستبعد من مصاريف الشحنة نفسها.',
    label: 'كل الشحنات',
    op: 'shipmentSave',
    to: '/shipments/list',
  },
  {
    words: ['مورد', 'المورد', 'موردين', 'مصنع'],
    text: 'من ذمم الموردين افتح الفاتورة واضغط «إلغاء الفاتورة»، فيُكتب قيد عكسي وتبقى في السجل ملغاة. وفاتورة البضاعة أو النقل على شحنة تُصحح من ملف الشحنة.',
    label: 'ذمم الموردين',
    op: 'billCancel',
    to: '/finance/payables',
  },
  {
    words: ['تاريخ', 'تواريخ', 'صلاحيه', 'انتهاء', 'دفعه', 'دفعات'],
    text: 'من صفحة الدفعات والتتبع افتح الدفعة واضغط «تصحيح التواريخ»، ثم اكتب التاريخ الصحيح والسبب. التغيير يبقى في سجل التدقيق.',
    label: 'الدفعات والتتبع',
    op: 'batchDates',
    to: '/inventory/batches',
  },
  {
    words: ['سند', 'سندات', 'قبض', 'صرف'],
    text: 'السند لا يُعدَّل ولا يُحذف. افتحه واضغط «إلغاء السند»، فيُكتب قيد عكسي وحده، ثم سجّل السند الصحيح.',
    label: 'سندات القبض والصرف',
    op: 'cancelVoucher',
    to: '/finance/vouchers',
  },
  {
    words: ['فاتوره', 'فواتير', 'بيع'],
    text: 'الفاتورة الصادرة لا تُعدَّل ولا تُحذف. سجّل لها مرتجعاً بالكمية كلها، ثم اكتب الفاتورة الصحيحة.',
    label: 'المرتجعات',
    op: 'creditNote',
    to: '/sales/returns',
  },
];

/** Where to do each thing. The first line that has one of the question's words is the answer. */
const HOW: Step[] = [
  {
    words: [],
    parts: QUOTE_WORDS,
    text: 'اضغط «إنشاء» في أعلى الشاشة ثم «عرض سعر». اختر العميل، أو العميل المحتمل من صفحته، ثم الأصناف والكميات. يُطبع بشعار الشركة أو يُرسل بالواتساب، وعند موافقة العميل يتحول إلى طلب بضغطة.',
    label: 'عرض سعر جديد',
    op: 'quoteSave',
    to: '/sales/orders?new=quote',
  },
  {
    words: [],
    parts: ['جهز', 'حضر', 'تجهيز', 'تحضير'].flatMap(w => [`${w} طلب`, `${w} الطلب`]),
    text: 'من المخزون افتح «تجهيز الطلبات» واختر الأقرب موعداً. النظام يبيّن مكان كل دفعة وتاريخها، والتي تنتهي أولاً قبل غيرها. علّم كل سطر تأخذه أو اقرأ باركوده، ثم اضغط «تم التجهيز» فتُحجز الكراتين لهذا الطلب.',
    label: 'تجهيز الطلبات',
    op: 'orderPick',
    to: '/inventory/picking',
  },
  {
    words: ORDER,
    not: FACTORY,
    text: 'اضغط «إنشاء» في أعلى الشاشة ثم «طلب عميل». اختر العميل والأصناف وموعد التسليم، والنظام يبيّن الموجود وما مع الشاحنة. أمين المستودع يجهّزه من «تجهيز الطلبات»، ثم تُصدر الفاتورة منه.',
    label: 'طلب جديد',
    op: 'orderSave',
    to: '/sales/orders?new=order',
  },
  {
    words: ['جمركي', 'جمركيه', 'جمارك', 'جمرك', 'تخليص', 'فسح', 'رسوم'],
    text: 'من صفحة الجمارك والفسح اضغط مستند الشحنة واكتب رقمه وحالته. والرسوم والضريبة تُسجَّل من ملف الشحنة بزر «إضافة مصروف»، فتدخل الرسوم في تكلفة الكرتونة والضريبة في الإقرار.',
    label: 'الجمارك والفسح',
    op: 'shipmentDoc',
    to: '/purchasing/customs',
  },
  {
    words: ['مقدمه', 'مقدم', 'عربون'],
    text: 'من أوامر الشراء افتح الأمر المعتمد واضغط «دفعة مقدمة للمورد». تبقى رصيداً لك عنده، وتُخصم من فاتورته عند انطلاق الشاحنة.',
    label: 'أوامر الشراء',
    op: 'voucher',
    to: '/purchasing/orders',
  },
  {
    words: ['شحنه', 'شحنات', 'شاحنه', 'تريلا'],
    text: 'اضغط «إنشاء» ثم «شحنة من المصنع»، أو «تجهيز شحنة» من أمر الشراء. اكتب السائق والشاحنة والحمولة مع تاريخ صلاحية كل صنف. وبعد الانطلاق تكتب مكانها من «تحديث المكان»، وعند وصولها «استلام في المستودع».',
    label: 'شحنة جديدة',
    op: 'shipmentSave',
    to: '/shipments/new',
  },
  {
    words: ['شراء', 'اطلب', 'طلبيه', 'مشتريات'],
    text: 'من صفحة أوامر الشراء اضغط «أمر شراء». النظام يقترح الكميات من سرعة البيع والموجود وما هو في الطريق، وبعد الاعتماد ترسله للمصنع بالواتساب وتفتح له شحنة.',
    label: 'أمر شراء جديد',
    op: 'poAdd',
    to: '/purchasing/orders?new=1',
  },
  {
    words: ['شيك', 'شيكات'],
    text: 'سجّل سند قبض واختر الطريقة «شيك» مع رقمه وموعده، فيبقى تحت التحصيل. وفي «البنوك والشيكات» اضغط «تم التحصيل» عند دخوله الحساب، أو «رجع من البنك» إذا ارتجع، فيعود المبلغ على العميل.',
    label: 'الشيكات',
    op: 'clearCheque',
    to: '/finance/banks?tab=cheques',
  },
  {
    words: ['محتمل', 'محتملين', 'فرصه', 'فرص'],
    text: 'من صفحة العملاء المحتملين اضغط «عميل محتمل»، ثم انقله من مرحلة إلى مرحلة. وعند الاتفاق يتحول إلى عميل بضغطة واحدة.',
    label: 'العملاء المحتملون',
    op: 'leadSave',
    to: '/customers/leads',
  },
  {
    words: ['فرع', 'فروع', 'معرض', 'معارض'],
    text: 'من صفحة معارض العملاء وفروعهم اضغط «معرض أو فرع»، واختر العميل وتصنيف الفرع وحالة العرض فيه.',
    label: 'معارض العملاء وفروعهم',
    op: 'branchSave',
    to: '/customers/branches',
  },
  {
    words: ['مرتجع', 'مرتجعات', 'ارجاع', 'رجع'],
    text: 'من صفحة المرتجعات اضغط «مرتجع»، واختر الفاتورة والكمية. السليم يرجع إلى المخزون والتالف لا يرجع، والقيد يُكتب وحده.',
    label: 'المرتجعات',
    op: 'creditNote',
    to: '/sales/returns',
  },
  {
    words: ['زاتكا', 'الهيئه', 'الكترونيه', 'فوتره'],
    text: 'من الإعدادات افتح «زاتكا» وأكمل بيانات الشركة. بعدها تأخذ رمزاً من بوابة فاتورة بحساب الشركة وتكتبه هناك، فيجرّب السيرفر نسخاً من آخر الفواتير ثم يبدأ الإرسال.',
    label: 'الربط مع زاتكا',
    op: 'admin',
    to: '/settings?tab=zatca',
  },
  {
    words: ['فاتوره', 'ابيع', 'بيع'],
    text: 'اضغط «إنشاء» في أعلى الشاشة ثم فاتورة. اختر العميل والأصناف، والنظام يسحب من الدفعة الأقرب انتهاءً ويحسب العروض والضريبة.',
    label: 'فاتورة جديدة',
    op: 'sales.create',
    to: '/sales/invoices?new=1',
  },
  {
    words: ['سند', 'قبض', 'صرف', 'تحصيل'],
    text: 'اضغط «إنشاء» في أعلى الشاشة ثم سند قبض أو سند صرف. اختر الطرف والمبلغ، والقيد المحاسبي يُكتب وحده.',
    label: 'سند قبض جديد',
    op: 'voucher',
    to: '/finance/vouchers/new?kind=receipt',
  },
  {
    words: ['جرد'],
    text: 'من صفحة الجرد اضغط «جرد جديد» واختر المنطقة. اكتب العدد الموجود فعلاً، وعند الترحيل يُسجَّل الفرق وحده.',
    label: 'الجرد',
    op: 'stockStart',
    to: '/inventory/stocktake',
  },
  {
    words: ['بضاعه', 'استلام', 'استلم', 'صلاحيه', 'تاريخ', 'كميه', 'مخزون'],
    text: 'من صفحة استلام البضاعة اكتب الصنف والكمية وتاريخ الصلاحية. الموجود عندك من قبل يدخل كرصيد أول المدة، وما يصل من مورد يدخل مع فاتورته.',
    label: 'استلام بضاعة',
    op: 'stockOpening',
    to: '/inventory/receive',
  },
  {
    words: ['مندوب', 'مناديب', 'هدف', 'اهداف', 'عموله', 'عمولات'],
    text: 'من خطة المبيعات افتح «توزيع الأهداف»، وفيها إضافة المندوب وهدفه وعدد زياراته ونسبة عمولته.',
    label: 'توزيع الأهداف',
    op: 'repSave',
    to: '/distribution/plan?tab=targets',
  },
  {
    words: ['زياره', 'زيارات', 'متابعه', 'اتصال', 'موعد'],
    text: 'من صفحة الزيارات والمتابعة اضغط «جدولة» لموعد قادم، أو «تسجيل متابعة» لزيارة أو اتصال تم مع نتيجته.',
    label: 'الزيارات والمتابعة',
    op: 'visitAdd',
    to: '/distribution/visits',
  },
  {
    words: ['عرض', 'عروض', 'بونص', 'خصم'],
    text: 'من صفحة العروض والأسعار اضغط «عرض»: خصم على السعر أو كمية مجانية مثل 10 + 1، مع أصنافه ومدته. الفاتورة تطبقه وحدها.',
    label: 'العروض والأسعار',
    op: 'promoAdd',
    to: '/sales/promotions',
  },
  {
    words: ['صنف', 'اصناف', 'منتج', 'منتجات', 'سعر', 'اسعار', 'الاسعار'],
    text: 'من صفحة الأصناف اضغط «صنف» لإضافة واحد، أو افتح الصنف نفسه لتعديل سعره وحد التنبيه.',
    label: 'الأصناف',
    op: 'purchasing.create|sales.approve',
    to: '/inventory/products',
  },
  {
    words: ['عميل', 'عملاء', 'زبون', 'زباين'],
    text: 'من صفحة كل العملاء اضغط «عميل»، أو استورد القائمة كاملة من ملف إكسل.',
    label: 'عميل جديد',
    op: 'customerAdd',
    to: '/customers?new=1',
  },
  {
    words: ['موظف', 'موظفين', 'راتب', 'رواتب'],
    text: 'أضف الموظفين من صفحة الموظفين بزر «موظف»، ثم جهّز مسير الشهر من صفحة الرواتب.',
    label: 'الموظفون',
    op: 'employeeSave',
    to: '/hr',
  },
  {
    words: ['مورد', 'موردين', 'مصنع'],
    text: 'من صفحة الموردين اضغط «مورد»، واكتب عملته وشروط الدفع ومدة التوريد.',
    label: 'الموردون',
    op: 'supplierSave',
    to: '/purchasing/suppliers',
  },
  {
    words: ['وثيقه', 'وثائق', 'رخصه', 'سجل', 'اقامه'],
    text: 'من مركز الوثائق اضغط «وثيقة»، واكتب رقمها وتاريخ انتهائها. النظام ينبهك قبل الموعد بشهر.',
    label: 'مركز الوثائق',
    op: 'docSave',
    to: '/compliance',
  },
  {
    words: ['سياره', 'مركبه', 'فان'],
    text: 'من صفحة الأسطول اضغط «مركبة»، واكتب لوحتها وتواريخ الاستمارة والتأمين والفحص.',
    label: 'الأسطول',
    op: 'vehicleSave',
    to: '/distribution/fleet',
  },
  {
    words: ['حساب', 'حسابات'],
    text: 'من دليل الحسابات اضغط «حساب» لإضافة واحد تحت المجموعة المناسبة، أو غيّر اسم حساب موجود.',
    label: 'دليل الحسابات',
    op: 'accountSave',
    to: '/finance/accounts',
  },
  {
    words: ['نسخه', 'احتياطي', 'احتياطيه', 'احفظ', 'حفظ'],
    text: `من الإعدادات افتح «البيانات» ثم اضغط «${SERVER ? 'تنزيل نسخة' : 'نسخة احتياطية'}». ينزل ملف على جهازك ترجع منه كل بيانات الشركة.`,
    label: 'بيانات النظام',
    op: 'admin',
    to: '/settings?tab=data',
  },
  {
    words: ['اكسل', 'استيراد', 'استورد', 'ملف', 'ملفات'],
    text: 'من صفحة الاستيراد ضع ملفات الإكسل كما هي. يعرض لك النظام ما قرأه والأخطاء التي فيها قبل أن يحفظ أي شيء.',
    label: 'استيراد من إكسل',
    op: 'admin',
    to: '/import',
  },
];
/** Whether a step is what the question is about. */
const about = ({ has, word }: Question, x: Step) => (word(...x.words) || has(...(x.parts ?? []))) && !word(...(x.not ?? []));
const how: Rule = x => {
  const { q, word, may } = x;
  if (
    !/(^|\s)(كيف (?!ال(?!غ))(ا|ن|ب|ممكن|فيني)|وين (الاقي|بلاقي|اضيف|بضيف|اسجل|بسجل|اعمل|بعمل|اكتب|بكتب|ممكن|فيني)|طريقه)/.test(q)
  )
    return;
  const h = [...(word(...FIX) ? MEND : []), ...HOW].find(s => about(x, s));
  return h && (may(h.op) ? { guide: true, text: h.text, links: [{ label: h.label, to: h.to, primary: true }] } : NO);
};
/** «المبيعات حسب المدينة»: opens the report whose title shares the most words with the question. */
const report: Rule = ({ q, has, may }) => {
  if (!has('تقرير', 'حسب', 'كشف')) return;
  if (!may('reports.view')) return has('تقرير') ? NO : undefined;
  const words = wordsOf(q).map(stem),
    [best] = REPORTS.map(r => ({ r, n: wordsOf(norm(r.title)).filter(w => w !== 'حسب' && words.includes(stem(w))).length }))
      .filter(x => x.n)
      .sort((a, b) => b.n - a.n);
  if (!best)
    return has('تقرير')
      ? {
          guide: true,
          text: 'كل التقارير في صفحة واحدة، تُصدّر إلى إكسل وتُطبع.',
          links: [{ label: 'التقارير', to: '/reports', primary: true }],
        }
      : undefined;
  if (!may(best.r.op)) return NO;
  return {
    guide: true,
    text: `عندنا تقرير «${best.r.title}»: ${best.r.sub}.`,
    links: [{ label: 'فتح التقرير', to: `/reports?r=${best.r.id}`, primary: true }],
  };
};
export const GUIDE_RULES = { today, setup, papers, how, report };
