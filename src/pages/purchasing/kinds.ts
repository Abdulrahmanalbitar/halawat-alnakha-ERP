import type { POStatus, Supplier } from '../../data/types';
import type { Tone } from '../../components/ui';
import { PO_LABEL } from '../../lib/selectors';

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
export const PO_STATUS: Record<POStatus, { label: string; tone: Tone }> = {
  draft: { label: PO_LABEL.draft, tone: 'neutral' },
  pending: { label: PO_LABEL.pending, tone: 'gold' },
  approved: { label: PO_LABEL.approved, tone: 'plum' },
  loading: { label: PO_LABEL.loading, tone: 'warn' },
  shipped: { label: PO_LABEL.shipped, tone: 'info' },
  received: { label: PO_LABEL.received, tone: 'ok' },
  closed: { label: PO_LABEL.closed, tone: 'neutral' },
};
