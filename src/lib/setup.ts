import type { DB } from '../data/types';
import { SERVER, useSession } from '../data/remote';
import { mayTry, roleOf } from './access';
import { openingCash } from './accounts';
import { arCount, arCustomers, arItemsAlone, arReps } from './ar';
import { realCustomers } from './customers';
import { addressLine } from './einvoice/paper';
import { memo } from './selectors';

export interface Step {
  key: string;
  title: string;
  sub: string;
  done: boolean;
  /** What it takes to do it. */
  op: string | string[];
  to: string;
  cta: string;
}
/** Names that came from a template and are waiting for the real person, such as «المندوب 1». */
export const isPlaceholderName = (name: string) => /^(ال)?مندوب\s*\d*$/.test(name.trim());

/** What is still missing before a company can work on the system, in the order that makes sense to fill it in. Each sees his own part. */
export function setupSteps(db: DB): Step[] {
  const people = SERVER ? (useSession.getState().people ?? 0) : undefined;
  return memo(db, `setup-${people}`, () => {
    const role = roleOf(db),
      files = mayTry(role, 'admin'),
      pending = db.pendingStock?.length ?? 0,
      unnamed = db.reps.filter(r => isPlaceholderName(r.name)).length,
      customers = realCustomers(db).length,
      c = db.company,
      missing = [
        [c.vatNo, 'الرقم الضريبي'],
        [c.crNo, 'السجل التجاري'],
        [addressLine(c), 'العنوان الوطني'],
        [c.phone, 'الهاتف'],
      ].filter(([v]) => !v);
    const steps: Step[] = [
      {
        key: 'products',
        title: 'الأصناف والأسعار',
        sub: db.products.length ? arItemsAlone(db.products.length) : 'من ملف إكسل أو من شاشة الأصناف',
        done: db.products.length > 0,
        op: ['productSave', 'purchasing.create|sales.approve'],
        to: files ? '/import' : '/inventory/products',
        cta: files ? 'استيراد' : 'إضافة',
      },
      {
        key: 'stock',
        title: pending ? 'تواريخ الصلاحية' : 'رصيد المستودع',
        sub: pending
          ? `بانتظار كتابة التاريخ: ${arItemsAlone(pending)}`
          : db.batches.length
            ? arCount(db.batches.length, ['دفعة واحدة', 'دفعتان', 'دفعات', 'دفعة'])
            : 'الكمية الموجودة مع تاريخ انتهائها',
        done: !pending && db.batches.length > 0,
        op: 'stockOpening',
        to: pending ? '/inventory/receive' : '/inventory/receive?open=1',
        cta: pending ? 'كتابة التواريخ' : 'إدخال الرصيد',
      },
      {
        key: 'company',
        title: 'بيانات الشركة',
        sub: missing.length ? `ناقص: ${missing.map(([, l]) => l).join('، ')}` : 'تظهر في الفواتير والسندات',
        done: !missing.length,
        op: 'companySave',
        to: '/settings?tab=company&edit=1',
        cta: 'إكمال',
      },
      {
        key: 'cash',
        title: 'أرصدة الصندوق والبنوك',
        sub: openingCash(db).size ? 'مسجلة' : 'الموجود يوم بدء العمل',
        done: openingCash(db).size > 0,
        op: 'openBalances',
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
        op: ['repSave', 'money'],
        to: '/distribution/plan?tab=targets',
        cta: unnamed ? 'كتابة الأسماء' : 'إضافة',
      },
      {
        key: 'customers',
        title: 'العملاء',
        sub: customers ? arCustomers(customers) : 'من ملف إكسل أو واحداً واحداً',
        done: customers > 0,
        op: 'customerAdd',
        to: '/customers?new=1',
        cta: 'إضافة',
      },
    ];
    if (people !== undefined)
      steps.push({
        key: 'people',
        title: 'المستخدمون',
        sub: people > 1 ? arCount(people, ['مستخدم واحد', 'مستخدمان', 'مستخدمين', 'مستخدماً']) : 'اسم دخول وصلاحيات لكل موظف',
        done: people > 1,
        op: 'admin',
        to: '/settings?tab=users',
        cta: 'إضافة',
      });
    return steps.filter(s => mayTry(role, s.op));
  });
}
