import type { DB } from '../data/types';
import { openingCash } from './accounts';
import { arCount, arCustomers, arItems, arReps } from './ar';
import { realCustomers } from './customers';
import { memo } from './selectors';

export interface Step {
  key: string;
  title: string;
  sub: string;
  done: boolean;
  to: string;
  cta: string;
}
/** Names that came from a template and are waiting for the real person, such as «المندوب 1». */
export const isPlaceholderName = (name: string) => /^(ال)?مندوب\s*\d*$/.test(name.trim());

/** What is still missing before a company can work on the system, in the order that makes sense to fill it in. */
export const setupSteps = (db: DB): Step[] =>
  memo(db, 'setup', () => {
    const pending = db.pendingStock?.length ?? 0,
      unnamed = db.reps.filter(r => isPlaceholderName(r.name)).length,
      customers = realCustomers(db).length,
      c = db.company,
      missing = [
        [c.vatNo, 'الرقم الضريبي'],
        [c.crNo, 'السجل التجاري'],
        [c.address, 'العنوان'],
        [c.phone, 'الهاتف'],
      ].filter(([v]) => !v);
    return [
      {
        key: 'products',
        title: 'الأصناف والأسعار',
        sub: db.products.length ? arItems(db.products.length) : 'من ملف إكسل أو من شاشة الأصناف',
        done: db.products.length > 0,
        to: '/import',
        cta: 'استيراد',
      },
      {
        key: 'stock',
        title: pending ? 'تواريخ الصلاحية' : 'رصيد المستودع',
        sub: pending
          ? `${arItems(pending)} تنتظر التاريخ لتدخل المخزون`
          : db.batches.length
            ? arCount(db.batches.length, ['دفعة واحدة', 'دفعتان', 'دفعات', 'دفعة'])
            : 'الكمية الموجودة مع تاريخ انتهائها',
        done: !pending && db.batches.length > 0,
        to: '/inventory/receive',
        cta: pending ? 'كتابة التواريخ' : 'إدخال الرصيد',
      },
      {
        key: 'company',
        title: 'بيانات الشركة',
        sub: missing.length ? `ناقص: ${missing.map(([, l]) => l).join('، ')}` : 'تظهر في الفواتير والسندات',
        done: !missing.length,
        to: '/settings?tab=company&edit=1',
        cta: 'إكمال',
      },
      {
        key: 'cash',
        title: 'أرصدة الصندوق والبنوك',
        sub: openingCash(db).size ? 'مسجلة' : 'الموجود يوم بدء العمل',
        done: openingCash(db).size > 0,
        to: '/finance/banks?open=1',
        cta: 'إدخال',
      },
      {
        key: 'reps',
        title: 'المناديب والأهداف',
        sub: unnamed
          ? `${arReps(unnamed)} بدون اسم حقيقي`
          : db.reps.length
            ? arReps(db.reps.length)
            : 'الاسم والقطاع والهدف والعمولة',
        done: db.reps.length > 0 && !unnamed,
        to: '/distribution/plan?tab=targets',
        cta: unnamed ? 'كتابة الأسماء' : 'إضافة',
      },
      {
        key: 'customers',
        title: 'العملاء',
        sub: customers ? arCustomers(customers) : 'من ملف إكسل أو واحداً واحداً',
        done: customers > 0,
        to: '/customers?new=1',
        cta: 'إضافة',
      },
    ];
  });
