import type { Invoice, ZatcaInfo } from '../../data/types';
import type { Tone } from '../../components/ui';

export const ZATCA: Record<ZatcaInfo['status'], { label: string; tone: Tone }> = {
  cleared: { label: 'معتمدة', tone: 'ok' },
  reported: { label: 'مُبلّغة', tone: 'ok' },
  pending: { label: 'بانتظار الإرسال', tone: 'gold' },
  rejected: { label: 'مرفوضة', tone: 'bad' },
  off: { label: 'قبل الربط', tone: 'neutral' },
};
/** What to say about a document and ZATCA. Balances carried over from before the system were never issued by it. */
export const zatcaOf = (i: { zatca: ZatcaInfo; opening?: boolean }) =>
  i.opening ? { label: 'قبل النظام', tone: 'neutral' as Tone } : ZATCA[i.zatca.status];
/** What a sales document is called on paper. Only an invoice that went through ZATCA carries the title and the code of a tax invoice. */
export const paperOf = (i: Pick<Invoice, 'kind' | 'zatca'>) =>
  i.zatca.status === 'off'
    ? { title: 'فاتورة مبيعات', en: 'Sales Invoice', official: false }
    : i.kind === 'standard'
      ? { title: 'فاتورة ضريبية', en: 'Tax Invoice', official: true }
      : { title: 'فاتورة ضريبية مبسطة', en: 'Simplified Tax Invoice', official: true };
export const INTERNAL = 'نسخة داخلية قبل الربط مع زاتكا';
export const CHANNEL = { van: 'مندوب', warehouse: 'مستودع', pos: 'المعرض' } as const;
export const PAYMENT = { credit: 'آجل', cash: 'نقد', mada: 'مدى' } as const;
export const hhmm = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
