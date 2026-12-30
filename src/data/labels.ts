// Arabic words for codes that both the screens and the activity log show.

export const MODULE_LABEL: Record<string, string> = {
  dashboard: 'لوحة التحكم',
  shipments: 'الشحنات',
  purchasing: 'المشتريات',
  inventory: 'المخزون',
  sales: 'المبيعات',
  pos: 'نقطة البيع',
  customers: 'العملاء',
  distribution: 'التوزيع',
  finance: 'المالية',
  hr: 'الموارد البشرية',
  compliance: 'الوثائق',
  reports: 'التقارير',
  settings: 'الإعدادات',
};
export const PERM_LABEL = { view: 'عرض', create: 'إضافة', approve: 'اعتماد', delete: 'حذف' } as const;

/** What a status change means, for the activity log. */
export const BATCH_ACTION: Record<string, string> = { available: 'فسح للبيع', hold: 'إيقاف البيع', recalled: 'استدعاء' };
export const CUSTOMER_ACTION: Record<string, string> = {
  active: 'نشط',
  hold: 'إيقاف البيع الآجل',
  new: 'جديد',
  review: 'قيد المراجعة',
};
export const ORDER_ACTION: Record<string, string> = {
  new: 'جديد',
  picking: 'قيد التجهيز',
  ready: 'جاهز للتسليم',
  delivered: 'تم التسليم',
};
export const PO_ACTION: Record<string, string> = {
  draft: 'إعادة إلى مسودة',
  pending: 'طلب اعتماد',
  approved: 'اعتماد',
  loading: 'بدء التحميل',
  shipped: 'شُحن',
  received: 'استُلم',
  closed: 'أُغلق',
};
export const LEAVE_ACTION: Record<string, string> = { pending: 'قيد الدراسة', approved: 'موافقة', rejected: 'رفض' };
