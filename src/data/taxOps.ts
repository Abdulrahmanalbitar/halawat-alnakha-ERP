import type { DB, ZatcaInfo, ZatcaLink } from './types';
import type { Now, Run } from './opsKit';
import { isNote, saleOf, taxDoc } from '../lib/einvoice/paper';

export const STAGE: Record<ZatcaLink['stage'], string> = {
  phase1: 'فواتير ضريبية بدون ربط (المرحلة الأولى)',
  linked: 'فواتير ضريبية مربوطة مع زاتكا (المرحلة الثانية)',
};
/** What the system writes down by itself: nobody can send an entry of these. */
export const SYSTEM_OPS = ['zatcaAnswer'];
export interface Answer {
  /** The invoice or the credit note. */
  id: string;
  status: Extract<ZatcaInfo['status'], 'cleared' | 'reported' | 'rejected'>;
  error?: string;
}
const at = ({ today, time }: Now) => `${today}T${time}`,
  find = (db: DB, id: string) => {
    const d = taxDoc(db, id);
    if (!d) throw new Error('المستند غير موجود');
    return d;
  },
  name = (db: DB, id: string) => (isNote(find(db, id)) ? 'إشعار دائن' : 'فاتورة');

export const TAX_OPS: Record<string, Run> = {
  /** From here on the sales papers of this system are the company's tax invoices. */
  zatcaStart(db, p: { stage: ZatcaLink['stage']; seq?: Record<string, number> }, now) {
    // Numbers that went out before these books were put back from an older copy are not given again
    for (const [k, n] of Object.entries(p.seq ?? {})) db.seq[k] = Math.max(db.seq[k] ?? 0, n);
    if (db.zatca?.stage !== p.stage) db.zatca = { stage: p.stage, since: at(now) };
    return { message: `بدأ العمل: ${STAGE[p.stage]}`, log: ['تشغيل الفوترة الإلكترونية', 'زاتكا', '', STAGE[p.stage]] };
  },
  /** The next papers are copies for the office again. The ones that went out stay what they are. */
  zatcaStop(db) {
    const was = db.zatca;
    db.zatca = undefined;
    return {
      message: 'الفواتير القادمة نسخ داخلية',
      log: ['إيقاف الفوترة الإلكترونية', 'زاتكا', '', was ? STAGE[was.stage] : ''],
    };
  },
  zatcaAnswer(db, p: Answer) {
    const { zatca } = find(db, p.id);
    zatca.status = p.status;
    if (p.error) zatca.error = p.error;
    else delete zatca.error;
    return p.status === 'rejected' ? { log: ['رفض من زاتكا', name(db, p.id), p.id, p.error ?? ''] } : {};
  },
  /** After a correction: the same number goes to the authority once more, as a new document. */
  zatcaAgain(db, p: { id: string }, now) {
    const d = find(db, p.id),
      { zatca } = d;
    zatca.status = 'pending';
    zatca.again = (zatca.again ?? 0) + 1;
    // A full invoice counts from the moment it is approved. A simplified one is in the customer's hand and keeps its hour
    if (saleOf(db, d).kind === 'standard') zatca.issued = at(now);
    delete zatca.error;
    return { ref: p.id, message: 'ستُرسل من جديد خلال لحظات', log: ['إعادة إرسال لزاتكا', name(db, p.id), p.id, ''] };
  },
};
