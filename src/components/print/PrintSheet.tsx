import type { ReactNode } from 'react';
import { Logo } from '../brand';
import { cn } from '../ui';

/** The part of a screen that goes on paper, under the company's logo and the name of the list. On the screen it changes nothing. */
export function PrintSheet({
  title,
  sub,
  wide,
  children,
}: {
  title: string;
  sub?: string;
  /** Turns the sheet on its side, for tables with many columns. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn('print-sheet print-titled', wide && 'print-wide')}>
      <div className="print-only mb-4">
        <div className="flex items-start justify-between gap-3">
          <Logo />
          <div className="text-left">
            <div className="text-base font-bold">{title}</div>
            {sub && <div className="text-xs text-ink-3">{sub}</div>}
          </div>
        </div>
        <div className="print-note mt-2 border-t border-dashed border-line pt-1 text-center text-2xs text-ink-3" />
      </div>
      {children}
    </div>
  );
}

/** Lines to sign at the foot of a paper. */
export const SignLines = ({ names }: { names: string[] }) => (
  <div className="print-only mt-12 break-before-avoid">
    <div className="flex gap-10">
      {names.map(n => (
        <div key={n} className="flex-1 border-t border-ink-4 pt-1.5 text-center text-xs text-ink-3">
          {n}
        </div>
      ))}
    </div>
  </div>
);
