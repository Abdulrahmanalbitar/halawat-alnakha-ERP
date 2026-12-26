import type { ZatcaInfo } from '../../data/types';
import type { Tone } from '../../components/ui';

export const ZATCA: Record<ZatcaInfo['status'], { label: string; tone: Tone }> = {
  cleared: { label: 'معتمدة', tone: 'ok' },
  reported: { label: 'مُبلّغة', tone: 'ok' },
  pending: { label: 'بانتظار الإرسال', tone: 'gold' },
  rejected: { label: 'مرفوضة', tone: 'bad' },
};
export const CHANNEL = { van: 'مندوب', warehouse: 'مستودع', pos: 'المعرض' } as const;
export const PAYMENT = { credit: 'آجل', cash: 'نقد', mada: 'مدى' } as const;
export const hhmm = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
