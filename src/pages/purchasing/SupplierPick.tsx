import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Supplier } from '../../data/types';
import { useDB } from '../../data/store';
import { IconButton, Select } from '../../components/ui';
import { SupplierForm } from './SupplierForm';

/** Picks a supplier, a carrier or a clearing agent, with a button that adds a new one on the spot. */
export function SupplierPick({
  value,
  onChange,
  kind = 'goods',
  from,
  empty = 'اختر المورد...',
  add = 'مورد جديد',
}: {
  value: string;
  onChange: (id: string) => void;
  /** Who is listed, and what a new one starts as. */
  kind?: Supplier['kind'];
  /** A wider list than one kind. */
  from?: (s: Supplier) => boolean;
  empty?: string;
  add?: string;
}) {
  const db = useDB(),
    [adding, setAdding] = useState(false),
    list = db.suppliers.filter(s => (from ? from(s) : s.kind === kind) || s.id === value);
  return (
    <div className="flex gap-1.5">
      <Select value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{empty}</option>
        {list.map(s => (
          <option key={s.id} value={s.id}>
            {[s.name, s.city].filter(Boolean).join(' - ')}
          </option>
        ))}
      </Select>
      <IconButton
        op="supplierSave"
        type="button"
        label={add}
        className="!h-9 !w-9 shrink-0 border border-line-2 bg-white"
        onClick={() => setAdding(true)}
      >
        <Plus className="h-4 w-4" />
      </IconButton>
      {adding && <SupplierForm kind={kind} onClose={() => setAdding(false)} onSaved={onChange} />}
    </div>
  );
}
