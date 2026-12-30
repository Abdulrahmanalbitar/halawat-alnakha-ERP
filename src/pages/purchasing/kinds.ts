import type { Supplier } from '../../data/types';

export const SUP_KIND: Record<Supplier['kind'], string> = {
  goods: 'مصنع',
  carrier: 'ناقل',
  customs: 'مخلص جمركي',
  services: 'خدمات',
  landlord: 'مؤجر',
  utility: 'مرافق',
  fuel: 'وقود',
  insurance: 'تأمين',
};
