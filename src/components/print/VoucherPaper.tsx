import type { ReactNode } from 'react';
import type { Voucher } from '../../data/types';
import { useDB } from '../../data/store';
import { PageLink, cn } from '../ui';
import { METHOD } from '../../pages/finance/shared';
import { fmtDate, fmtDateShort, fmtHijri } from '../../lib/dates';
import { money } from '../../lib/format';
import { tafqit } from '../../lib/tafqit';
import { PaperHead } from './PaperHead';

const Line = ({ k, en, children }: { k: string; en: string; children: ReactNode }) => (
  <div className="flex items-baseline gap-3 border-b border-dotted border-ink-4/60 py-2.5">
    <span className="w-24 shrink-0 text-xs text-ink-3">{k}</span>
    <span className="flex-1 font-semibold">{children}</span>
    <span className="hidden text-2xs text-ink-4 sm:block print:block">{en}</span>
  </div>
);
/** A receipt or a payment as the company hands it over, with the amount in words and the papers it settles. */
export function VoucherPaper({ v, className }: { v: Voucher; className?: string }) {
  const db = useDB(),
    R = v.kind === 'receipt',
    dead = v.status === 'cancelled';
  return (
    <div
      className={cn('print-sheet relative overflow-hidden rounded-2xl border border-line bg-white p-8 shadow-card', className)}
    >
      <PaperHead title={R ? 'سند قبض' : 'سند صرف'} en={R ? 'Receipt Voucher' : 'Payment Voucher'} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 text-sm">
          <div>
            <span className="me-2 text-ink-3">الرقم</span>
            <b className="num">{v.id}</b>
          </div>
          <div>
            <span className="me-2 text-ink-3">التاريخ</span>
            <b>{fmtDate(v.date)}</b> <span className="text-xs text-ink-3">{fmtHijri(v.date)}</span>
          </div>
        </div>
        <div
          className={cn(
            'rounded-2xl border-2 px-6 py-3 text-center',
            R ? 'border-ok/50 bg-ok-bg/50' : 'border-gold-400/60 bg-gold-50',
          )}
        >
          <div className="text-3xl font-bold tabular-nums">{money(v.amount)}</div>
          <div className="text-2xs text-ink-3">
            {v.currency === 'USD' ? `دولار أمريكي (${money(v.amountSar)} ر.س بسعر ${v.rate})` : 'ريال سعودي'}
          </div>
        </div>
      </div>
      <div className="mt-4 text-sm">
        <Line k={R ? 'استلمنا من' : 'صرفنا إلى'} en={R ? 'Received from' : 'Paid to'}>
          {v.partyName}
        </Line>
        <Line k="مبلغاً وقدره" en="The sum of">
          {tafqit(v.amount, v.currency)}
        </Line>
        <Line k="طريقة الدفع" en="Method">
          {METHOD[v.method].label}
          {v.chequeNo && (
            <>
              {' '}
              رقم <span className="num">{v.chequeNo}</span>
              {v.chequeBank ? ` على ${v.chequeBank}` : ''} يستحق {fmtDate(v.chequeDue)}
            </>
          )}
          {v.ref && <span className="num mr-2 text-xs font-normal text-ink-3">{v.ref}</span>}
        </Line>
        <Line k="وذلك عن" en="Being">
          {v.memo}
        </Line>
      </div>
      {v.allocations.length > 0 && (
        <table className="mt-4 w-full text-xs">
          <thead>
            <tr className="bg-plum-50 text-plum-800">
              <th className="rounded-s-lg px-3 py-2 text-right font-medium">المستند المسدد</th>
              <th className="px-3 text-right font-medium">تاريخه</th>
              <th className="rounded-e-lg px-3 text-left font-medium">المبلغ المسدد</th>
            </tr>
          </thead>
          <tbody>
            {v.allocations.map(a => {
              const d = db.invoices.find(i => i.id === a.docId) ?? db.bills.find(b => b.id === a.docId);
              return (
                <tr key={a.docId} className="border-b border-line">
                  <td className="px-3 py-1.5">
                    <PageLink
                      to={a.docId.startsWith('INV') ? `/sales/invoices/${a.docId}` : '/finance/payables'}
                      className="num font-medium"
                      look="hover:underline"
                    >
                      {a.docId}
                    </PageLink>
                  </td>
                  <td className="px-3">{fmtDateShort(d?.date)}</td>
                  <td className="px-3 text-left tabular-nums">{money(a.amount)}</td>
                </tr>
              );
            })}
            {v.unallocated > 0.005 && (v.partyType === 'customer' || v.partyType === 'supplier') && (
              <tr>
                <td className="px-3 py-1.5" colSpan={2}>
                  دفعة مقدمة
                </td>
                <td className="px-3 text-left tabular-nums">{money(v.unallocated)}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      <div className="mt-12 grid grid-cols-3 gap-8 text-center text-xs text-ink-3">
        {[R ? 'المستلم' : 'المستفيد', 'المحاسب', 'المدير المالي'].map((s, i) => (
          <div key={s}>
            {/* A rep signs for what he took himself */}
            {i === (v.repId ? 0 : 1) && <div className="-mt-6 mb-1 text-sm font-medium text-ink">{v.createdBy}</div>}
            <div className="border-t border-ink-4 pt-2">{s}</div>
          </div>
        ))}
      </div>
      <div
        className={cn(
          'stamp absolute bottom-10 left-16 -rotate-12 opacity-80 print:bottom-[88px] print:left-24',
          dead ? 'text-bad' : 'text-ok',
        )}
      >
        {v.chequeStatus === 'bounced' ? 'شيك مرتجع' : dead ? 'ملغي' : R ? 'مقبوض' : 'مدفوع'}
      </div>
    </div>
  );
}
