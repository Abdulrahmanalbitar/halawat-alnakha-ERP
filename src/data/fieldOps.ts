import type { Allocation, Spot, Visit } from './types';
import { ACC, nextSeq, postVoucher, type VoucherInput } from './engine';
import { find, type Run } from './opsKit';
import { arVisits } from '../lib/ar';
import { fmtDate } from '../lib/dates';
import { money } from '../lib/format';

/** Money that a rep takes from one of his customers. Without a choice of invoices it pays the oldest ones first. */
export interface Collected extends Pick<VoucherInput, 'amount' | 'memo' | 'chequeNo' | 'chequeBank' | 'chequeDue'> {
  repId: string;
  customerId: string;
  method: 'cash' | 'mada' | 'cheque';
  allocations?: Allocation[];
}
export type Stop = Pick<Visit, 'customerId' | 'leadId' | 'branchId' | 'kind' | 'goal' | 'plannedTime'>;

/** What the reps do on the road, on top of the visits, orders and leads that the office writes as well. */
export const FIELD_OPS: Record<string, Run> = {
  /** Cash stays in the hands of the rep, and on his account, until the office takes it from him. */
  repCollect(db, p: Collected, { today, time }) {
    const c = find(db.customers, p.customerId, 'العميل'),
      r = find(db.reps, p.repId, 'المندوب');
    const v = postVoucher(db, {
      kind: 'receipt',
      date: today,
      time,
      partyType: 'customer',
      partyId: c.id,
      partyName: c.name,
      method: p.method,
      cashAccount: p.method === 'mada' ? ACC.mada : ACC.repCash,
      amount: p.amount,
      allocations: p.allocations,
      memo: p.memo,
      chequeNo: p.chequeNo,
      chequeBank: p.chequeBank,
      chequeDue: p.chequeDue,
      repId: r.id,
      user: db.me.name,
    });
    return {
      ref: v.id,
      message: `تم تسجيل القبض بالسند ${v.id}`,
      log: ['تحصيل مندوب', 'سند قبض', v.id, `${r.name} من ${c.name}: ${money(v.amountSar)} ر.س`],
    };
  },
  /** The visits of one day, written down together. */
  visitPlan(db, p: { repId: string; date: string; visits: Stop[] }, { today }) {
    const added = p.visits.map((v): Visit => ({
      ...v,
      id: nextSeq(db, 'VS', today, 'VS', 5),
      repId: p.repId,
      date: p.date,
      status: 'planned',
    }));
    db.visits.push(...added);
    const n = added.length;
    return {
      message: `تمت جدولة ${n === 1 ? 'زيارة واحدة' : n === 2 ? 'زيارتين' : n <= 10 ? `${n} زيارات` : `${n} زيارة`}`,
      log: ['جدولة يوم مندوب', 'مندوب', p.repId, `${fmtDate(p.date)}: ${arVisits(n)}`],
    };
  },
  /** He is at the door. The visit he does now is today's, whatever day it was planned for. */
  visitArrive(db, p: { id: string; spot?: Spot }, { today, time }) {
    const v = find(db.visits, p.id, 'سجل الزيارة');
    for (const x of db.visits) if (x.repId === v.repId && x.date === today && x.status === 'next') x.status = 'planned';
    Object.assign(v, { date: today, arrived: time, status: 'next', ...(p.spot ? { spot: p.spot } : {}) });
    return { ref: v.id, log: ['وصول إلى عميل', 'زيارة', v.id, time] };
  },
};
