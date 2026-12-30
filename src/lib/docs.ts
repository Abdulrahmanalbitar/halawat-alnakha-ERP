import type { ComplianceDoc, Employee, Vehicle } from '../data/types';
import { addDays } from './dates';

type Papers = Omit<ComplianceDoc, 'id'>;
const doc = (
  kind: string,
  title: string,
  ref: string,
  entity: string,
  expiryDate: string,
  days: number,
  owner: string,
  authority: string,
): Papers => ({
  kind,
  title,
  ref,
  entity,
  issueDate: addDays(expiryDate, -days),
  expiryDate,
  owner,
  authority,
});
/** The papers of an employee that expire: the residence permit and, for those who touch food, the health certificate. */
export const staffDocs = (e: Employee, owner: string): Papers[] => [
  ...(!e.saudi && e.idExpiry ? [doc('إقامات', `إقامة ${e.name}`, e.idNo, e.id, e.idExpiry, 365, owner, 'الجوازات')] : []),
  ...(e.healthCertExpiry
    ? [
        doc(
          'شهادات صحية',
          `شهادة صحية - ${e.name}`,
          `HC-${e.id}`,
          e.id,
          e.healthCertExpiry,
          365,
          owner,
          'أمانة منطقة الرياض (بلدي)',
        ),
      ]
    : []),
];
/** The papers of a vehicle. The operating card is only for vehicles that carry goods. */
export const vehicleDocs = (v: Vehicle, owner: string): Papers[] => [
  ...(v.istimaraExpiry
    ? [doc('مركبات', `استمارة ${v.model} (${v.plate})`, v.plateEn, v.id, v.istimaraExpiry, 1095, owner, 'المرور')]
    : []),
  ...(v.insuranceExpiry
    ? [doc('مركبات', `تأمين ${v.model} (${v.plate})`, `INS-${v.plateEn}`, v.id, v.insuranceExpiry, 365, owner, 'شركة التأمين')]
    : []),
  ...(v.opCardExpiry && v.type !== 'رافعة شوكية' && v.type !== 'سيارة إدارية'
    ? [doc('مركبات', `بطاقة تشغيل ${v.plate}`, `OPC-${v.plateEn}`, v.id, v.opCardExpiry, 365, owner, 'هيئة النقل العام')]
    : []),
];
export const DOC_KINDS = [
  'سجل تجاري',
  'رخصة بلدية',
  'الدفاع المدني',
  'الغذاء والدواء',
  'الغرفة التجارية',
  'الزكاة والضريبة',
  'الموارد البشرية',
  'شهادات الموردين',
  'علامة تجارية',
  'عقود',
  'تأمين',
];
