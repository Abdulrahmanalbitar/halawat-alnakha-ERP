import type { Invoice, ZatcaInfo } from '../../data/types';
import type { Tone } from '../../components/ui';

export const ZATCA: Record<ZatcaInfo['status'], { label: string; tone: Tone }> = {
  cleared: { label: 'معتمدة', tone: 'ok' },
  reported: { label: 'مُبلّغة', tone: 'ok' },
  pending: { label: 'بانتظار زاتكا', tone: 'gold' },
  rejected: { label: 'مرفوضة', tone: 'bad' },
  issued: { label: 'ضريبية بدون ربط', tone: 'info' },
  off: { label: 'نسخة داخلية', tone: 'neutral' },
};
/** The same of a credit note, which is another word in Arabic. */
const NOTE: Partial<Record<ZatcaInfo['status'], string>> = {
  cleared: 'معتمد',
  reported: 'مُبلّغ',
  rejected: 'مرفوض',
  issued: 'ضريبي بدون ربط',
};
type Doc = Pick<Invoice, 'zatca'> & { opening?: boolean; invoiceId?: string };
/** What to say about a document and ZATCA. Balances carried over from before the system were never issued by it. */
export const zatcaOf = ({ zatca, opening, invoiceId }: Doc): { label: string; tone: Tone } =>
  opening
    ? { label: 'قبل النظام', tone: 'neutral' }
    : zatca.status === 'off' && zatca.error
      ? { label: 'أُلغيت بعد الرفض', tone: 'neutral' }
      : { ...ZATCA[zatca.status], ...(invoiceId && NOTE[zatca.status] ? { label: NOTE[zatca.status] } : {}) };
export const CHANNEL = { van: 'مندوب', warehouse: 'مستودع', pos: 'المعرض' } as const;
