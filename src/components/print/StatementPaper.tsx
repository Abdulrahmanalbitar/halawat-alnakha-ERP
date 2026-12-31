import type { Customer } from '../../data/types';
import { cn } from '../ui';
import { placeText } from '../visits';
import { TODAY, fmtDate, fmtHijri } from '../../lib/dates';
import { money } from '../../lib/format';
import { MOVE, paperOf, type Statement } from '../../lib/statement';
import { tafqit } from '../../lib/tafqit';
import { PaperHead } from './PaperHead';

const cell = 'px-3 py-1.5';
/** A customer's account as the company hands it over: every invoice and payment, and what is left at the end. */
export function StatementPaper({ c, s, className }: { c: Customer; s: Statement; className?: string }) {
  const owes = s.balance > 0.005;
  return (
    <div className={cn('print-sheet relative rounded-2xl border border-line bg-white p-8 shadow-card', className)}>
      <PaperHead title="كشف حساب" en="Statement of Account" />
      <div className="mt-5 flex flex-wrap items-start justify-between gap-4 text-sm">
        <div>
          <div className="text-base font-bold">{c.name}</div>
          <div className="text-xs leading-5 text-ink-3">
            {[c.id, placeText(c), c.vatNo && `الرقم الضريبي ${c.vatNo}`].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="text-xs leading-5 text-ink-3">
          {s.from ? `من ${fmtDate(s.from)} ` : ''}
          حتى <b className="text-ink">{fmtDate(TODAY)}</b> {fmtHijri(TODAY)}
        </div>
      </div>
      <table className="mt-4 w-full text-xs">
        <thead>
          <tr className="bg-plum-50 text-plum-800">
            <th className={cn(cell, 'rounded-s-lg text-right font-medium')}>التاريخ</th>
            <th className={cn(cell, 'text-right font-medium')}>البيان</th>
            <th className={cn(cell, 'text-right font-medium')}>المستند</th>
            <th className={cn(cell, 'text-left font-medium')}>عليه</th>
            <th className={cn(cell, 'text-left font-medium')}>له</th>
            <th className={cn(cell, 'rounded-e-lg text-left font-medium')}>الرصيد</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {s.before !== undefined && (
            <tr className="border-b border-line">
              <td className={cell}>{fmtDate(s.from)}</td>
              <td className={cell} colSpan={4}>
                رصيد ما قبله
              </td>
              <td className={cn(cell, 'text-left')} dir="ltr">
                {money(s.before)}
              </td>
            </tr>
          )}
          {s.rows.map(r => (
            <tr key={r.jeId} className="break-inside-avoid border-b border-line">
              <td className={cell}>{fmtDate(r.date)}</td>
              <td className={cell}>{MOVE[r.kind] ?? 'قيد'}</td>
              <td className={cn(cell, 'num')}>{paperOf(r)}</td>
              <td className={cn(cell, 'text-left')}>{r.debit ? money(r.debit) : ''}</td>
              <td className={cn(cell, 'text-left')}>{r.credit ? money(r.credit) : ''}</td>
              <td className={cn(cell, 'text-left')} dir="ltr">
                {money(r.balance)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex break-inside-avoid items-center justify-between gap-6 rounded-xl bg-canvas px-4 py-3">
        <div>
          <div className="text-sm font-semibold">{owes ? 'المطلوب منكم' : s.balance < -0.005 ? 'لكم عندنا' : 'الرصيد'}</div>
          {Math.abs(s.balance) > 0.005 && <div className="text-xs text-ink-3">{tafqit(Math.abs(s.balance))}</div>}
        </div>
        <b className="text-lg tabular-nums">{money(Math.abs(s.balance))} ر.س</b>
      </div>
    </div>
  );
}
