import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Banknote, Building2, CreditCard, FileCheck2, Search } from 'lucide-react';
import type { DB, JLine, PartyType, PayMethod } from '../../data/types';
import { cn, type Tone } from '../../components/ui';
import { accountMap, custBalances, customerMap, empMap, repMap, supplierMap } from '../../lib/selectors';
import { money } from '../../lib/format';

export const METHOD: Record<PayMethod, { label: string; icon: ReactNode }> = {
  cash: { label: 'نقد', icon: <Banknote className="h-4 w-4" /> },
  mada: { label: 'مدى', icon: <CreditCard className="h-4 w-4" /> },
  transfer: { label: 'تحويل بنكي', icon: <Building2 className="h-4 w-4" /> },
  cheque: { label: 'شيك', icon: <FileCheck2 className="h-4 w-4" /> },
};
export const PARTY: Record<PartyType, string> = {
  customer: 'عميل',
  supplier: 'مورد',
  employee: 'موظف',
  rep: 'مندوب',
  expense: 'مصروف',
  other: 'أخرى',
};
export const SOURCE: Record<string, { label: string; tone: Tone }> = {
  invoice: { label: 'فاتورة مبيعات', tone: 'info' },
  pos: { label: 'بيع نقدي', tone: 'info' },
  return: { label: 'مرتجع', tone: 'warn' },
  receipt: { label: 'سند قبض', tone: 'ok' },
  payment: { label: 'سند صرف', tone: 'gold' },
  manual: { label: 'قيد يدوي', tone: 'plum' },
  shipment: { label: 'مشتريات', tone: 'neutral' },
  payroll: { label: 'رواتب', tone: 'neutral' },
  commission: { label: 'عمولات', tone: 'neutral' },
  opening: { label: 'افتتاحي', tone: 'dark' },
  disposal: { label: 'إتلاف', tone: 'bad' },
  depreciation: { label: 'إهلاك', tone: 'neutral' },
  adjustment: { label: 'تسوية', tone: 'neutral' },
  reversal: { label: 'قيد عكسي', tone: 'bad' },
};
export const partyName = (db: DB, id?: string) =>
  !id
    ? ''
    : (customerMap(db).get(id)?.name ??
      supplierMap(db).get(id)?.name ??
      repMap(db).get(id)?.name ??
      empMap(db).get(id)?.name ??
      id);
/** Where a journal's source document opens. */
export const sourceLink = (kind: string, ref?: string) =>
  !ref
    ? null
    : ref.startsWith('INV')
      ? `/sales/invoices/${ref}`
      : ref.startsWith('CN')
        ? `/sales/returns/${ref}`
        : /^(RV|PV)/.test(ref)
          ? `/finance/vouchers/${ref}`
          : ref.startsWith('SH-')
            ? `/shipments/${ref}`
            : kind === 'payroll'
              ? '/hr/payroll'
              : kind === 'commission'
                ? '/distribution/plan?tab=commission'
                : ref.startsWith('BL')
                  ? '/finance/payables'
                  : null;

export function JLines({ db, lines, compact }: { db: DB; lines: JLine[]; compact?: boolean }) {
  const am = accountMap(db),
    d = lines.reduce((s, l) => s + l.debit, 0),
    c = lines.reduce((s, l) => s + l.credit, 0);
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b border-line text-2xs text-ink-3">
          <th className="py-1.5 text-right font-medium">الحساب</th>
          <th className="w-24 text-left font-medium">مدين</th>
          <th className="w-24 text-left font-medium">دائن</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className="border-b border-line/70">
            <td className={cn('py-2', l.credit > 0 && 'ps-5')}>
              <span className="num ml-1.5 text-2xs text-ink-4">{l.account}</span>
              {am.get(l.account)?.name}
              {!compact && l.party && <div className="text-2xs text-ink-3">{partyName(db, l.party)}</div>}
            </td>
            <td className="text-left font-medium tabular-nums">{l.debit ? money(l.debit) : ''}</td>
            <td className="text-left font-medium tabular-nums">{l.credit ? money(l.credit) : ''}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <td className="py-2">المجموع</td>
          <td className="text-left tabular-nums">{money(d)}</td>
          <td className="text-left tabular-nums">{money(c)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export interface PickItem {
  id: string;
  name: string;
  sub: string;
  right?: string;
  keys: string;
}
/** Type-ahead picker made for speed: type two letters, arrows, Enter. */
export function PartyPicker({
  items,
  value,
  onPick,
  placeholder,
  autoFocus,
}: {
  items: PickItem[];
  value: string;
  onPick: (id: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const cur = items.find(x => x.id === value);
  const [q, setQ] = useState(''),
    [open, setOpen] = useState(false),
    [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const norm = (s: string) => s.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
  const list = useMemo(() => {
    const w = norm(q).split(' ').filter(Boolean);
    return items.filter(x => w.every(k => norm(`${x.name} ${x.keys}`).includes(k))).slice(0, 8);
  }, [items, q]);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const pick = (id: string) => {
    onPick(id);
    setOpen(false);
    setQ('');
  };
  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute start-3 top-3.5 h-4 w-4 text-ink-4" />
      <input
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={open}
        aria-label={placeholder}
        className="h-11 w-full rounded-xl border border-line-2 bg-white ps-9 pe-3 text-sm focus:border-plum-400 focus:outline-none focus:ring-2 focus:ring-plum-100"
        placeholder={placeholder}
        value={open ? q : (cur?.name ?? '')}
        onFocus={() => {
          setOpen(true);
          setHi(0);
        }}
        onChange={e => {
          setQ(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHi(Math.min(hi + 1, list.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHi(Math.max(0, hi - 1));
          } else if (e.key === 'Enter' && open && list[hi]) {
            e.preventDefault();
            pick(list[hi].id);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && (
        <div className="absolute inset-x-0 top-12 z-30 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-pop">
          {list.map((x, i) => (
            <button
              type="button"
              key={x.id}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(x.id)}
              className={cn('flex w-full items-center justify-between px-3 py-2 text-right text-sm', i === hi && 'bg-plum-50')}
            >
              <span>
                <span className="font-medium">{x.name}</span>
                <span className="ms-2 text-2xs text-ink-3">{x.sub}</span>
              </span>
              <span className="text-xs tabular-nums text-ink-2">{x.right}</span>
            </button>
          ))}
          {!list.length && <div className="px-3 py-4 text-center text-xs text-ink-3">لا توجد نتائج</div>}
        </div>
      )}
    </div>
  );
}
export const customerItems = (db: DB): PickItem[] => {
  const b = custBalances(db);
  return db.customers
    .filter(c => c.id !== 'C-0001')
    .map(c => ({
      id: c.id,
      name: c.name,
      sub: c.district,
      right: money(b.get(c.id) ?? 0),
      keys: `${c.id} ${c.district} ${c.phone} ${c.contact}`,
    }))
    .sort((x, y) => (b.get(y.id) ?? 0) - (b.get(x.id) ?? 0));
};
