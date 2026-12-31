import type { ReactNode } from 'react';
import { useDB } from '../../data/store';
import { companyPlace } from '../../lib/einvoice/paper';
import { LogoMark } from '../brand';

/** The heading of an official paper: who the company is on one side, what the paper is on the other. Details not filled in yet are left out. */
export function PaperHead({ title, en }: { title: ReactNode; en: string }) {
  const co = useDB().company,
    place = companyPlace(co),
    ids = [
      ['الرقم الضريبي', co.vatNo],
      ['السجل التجاري', co.crNo],
    ].filter(x => x[1]);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-plum-800 pb-4">
      <div className="flex items-center gap-3">
        <LogoMark size={52} />
        <div>
          <div className="text-xl font-bold text-plum-800">{co.name}</div>
          <div className="text-2xs text-ink-3">{place}</div>
          <div className="flex flex-wrap gap-x-3 text-2xs text-ink-3">
            {ids.map(([k, v]) => (
              <span key={k}>
                {k} <span className="num">{v}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="text-left">
        <div className="text-lg font-bold">{title}</div>
        <div className="text-xs text-ink-3" dir="ltr">
          {en}
        </div>
      </div>
    </div>
  );
}
