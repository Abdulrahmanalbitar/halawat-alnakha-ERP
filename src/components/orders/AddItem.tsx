import { useMemo, useRef, useState } from 'react';
import { ScanBarcode } from 'lucide-react';
import type { Customer, Product } from '../../data/types';
import { useDB } from '../../data/store';
import { ProductCell } from '../common';
import { Badge, Input, cn } from '../ui';
import { arCartons } from '../../lib/ar';
import { priceFor } from '../../lib/customers';
import { money } from '../../lib/format';
import { normalizeDigits } from '../../lib/num';
import { offerLabel, runningOffer } from '../../lib/offers';
import { canPromise } from '../../lib/salesOrders';

/** The letters that people write in more than one way are the same to a search. */
const plain = (s: string) =>
  normalizeDigits(s)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064b-\u0652]/g, '');
const MOST = 30;

/**
 * Finds an item by a part of its name, its code or its barcode, and hands it over. A barcode reader types the code and presses Enter.
 * Before anything is typed, the items come in the order given: what this customer usually buys.
 */
export function AddItem({
  terms,
  day,
  first,
  taken,
  except,
  disabled,
  onPick,
}: {
  terms: Pick<Customer, 'priceList' | 'minShelfPct'> | undefined;
  /** When the customer wants the goods. */
  day: string;
  first: string[];
  taken: string[];
  /** The order that is being written: its own goods are free for it. */
  except?: string;
  disabled?: boolean;
  onPick: (p: Product) => void;
}) {
  const db = useDB(),
    box = useRef<HTMLInputElement>(null),
    [q, setQ] = useState(''),
    [open, setOpen] = useState(false),
    [at, setAt] = useState(0);
  const found = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean),
      free = db.products.filter(p => p.active && !taken.includes(p.id)),
      rank = new Map(first.map((id, i) => [id, i]));
    return free
      .filter(p => {
        const text = plain(`${p.name} ${p.nameEn} ${p.id} ${p.barcode} ${p.category}`);
        return words.every(w => text.includes(w));
      })
      .sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6))
      .slice(0, MOST);
  }, [q, db, first, taken]);
  const pick = (p: Product | undefined) => {
    if (!p) return;
    setQ('');
    setAt(0);
    setOpen(false);
    onPick(p);
  };
  const exact = () => {
    const c = plain(q).trim();
    return c ? found.find(p => p.barcode === c || p.id.toLowerCase() === c) : undefined;
  };
  return (
    <div className="rounded-xl border border-dashed border-line-2 bg-canvas/50 p-2">
      <div className="flex items-center gap-2">
        <ScanBarcode className="h-5 w-5 shrink-0 text-ink-3" />
        <Input
          ref={box}
          data-add-item
          role="combobox"
          aria-expanded={open}
          aria-label="أضف صنفاً"
          placeholder="أضف صنفاً: اسمه أو كوده أو الباركود"
          disabled={disabled}
          value={q}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={e => {
            setQ(e.target.value);
            setAt(0);
            setOpen(true);
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              pick(exact() ?? (open ? found[at] : undefined));
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              setAt(Math.max(0, Math.min(found.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))));
            } else if (e.key === 'Escape' && open) {
              // Only the list closes, not the window with the order in it
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
      </div>
      {open && (
        // The box keeps the focus while the list is scrolled or pressed
        <div
          role="listbox"
          className="mt-2 max-h-72 overflow-auto rounded-xl border border-line bg-white"
          onMouseDown={e => e.preventDefault()}
        >
          {found.map((p, i) => {
            const { here, old, road } = canPromise(db, p, { terms, day, except }),
              offer = runningOffer(db, p.id);
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={i === at}
                tabIndex={-1}
                onClick={() => pick(p)}
                className={cn(
                  'flex w-full items-center gap-3 border-b border-line px-3 py-2 text-right last:border-0 hover:bg-plum-50/60',
                  i === at && 'bg-plum-50/60',
                )}
              >
                <span className="min-w-0 flex-1">
                  <ProductCell
                    p={p}
                    size={30}
                    sub={
                      <span className={here ? 'text-ink-3' : 'text-bad'}>
                        {here ? `متاح ${arCartons(here)}` : 'لا يوجد متاح'}
                        {!here && old > 0 && `، و${arCartons(old)} صلاحيتها لا تكفيه`}
                        {road > 0 && ` · مع الشاحنات ${arCartons(road)}`}
                      </span>
                    }
                  />
                  {/* A phone has no room for it beside the name */}
                  {offer && (
                    <Badge tone="gold" className="ms-10 mt-1 sm:hidden">
                      {offerLabel(offer)}
                    </Badge>
                  )}
                </span>
                {offer && (
                  <Badge tone="gold" className="max-sm:hidden">
                    {offerLabel(offer)}
                  </Badge>
                )}
                <b className="shrink-0 text-sm tabular-nums">{money(priceFor(p, terms))}</b>
              </button>
            );
          })}
          {!found.length && <div className="px-3 py-5 text-center text-xs text-ink-3">لا يوجد صنف بهذا الاسم أو الكود</div>}
        </div>
      )}
    </div>
  );
}
