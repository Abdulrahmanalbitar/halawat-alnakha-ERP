import type { Truck } from '../../data/types';
import { useDB } from '../../data/store';
import { Field, Input } from '../../components/ui';
import { knownTrucks } from '../../lib/shipForm';
import { normalizeDigits } from '../../lib/num';
import { SupplierPick } from '../purchasing/SupplierPick';

/** The carrier, the driver and the plate of one truck. A driver who came before brings his details with him. */
export function TruckFields({
  title,
  sub,
  truck: t,
  onChange,
}: {
  title: string;
  sub?: string;
  truck: Truck;
  onChange: (t: Truck) => void;
}) {
  const db = useDB(),
    known = knownTrucks(db),
    set = (x: Partial<Truck>) => onChange({ ...t, ...x }),
    listId = `drivers-${title}`;
  const driver = (name: string) => {
    const k = known.find(x => x.driver === name);
    set(k ? { ...k, carrierId: t.carrierId || k.carrierId } : { driver: name });
  };
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="mb-2.5">
        <div className="text-sm font-semibold">{title}</div>
        {sub && <div className="text-2xs text-ink-3">{sub}</div>}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="الناقل" className="col-span-2">
          <SupplierPick
            kind="carrier"
            empty="غير محدد"
            add="ناقل جديد"
            value={t.carrierId}
            onChange={carrierId => set({ carrierId })}
          />
        </Field>
        <Field label="اسم السائق">
          <Input list={listId} value={t.driver} onChange={e => driver(e.target.value)} />
          <datalist id={listId}>
            {known.map(k => (
              <option key={k.driver} value={k.driver}>
                {k.plate}
              </option>
            ))}
          </datalist>
        </Field>
        <Field label="جواله">
          <Input
            dir="ltr"
            type="tel"
            className="text-right"
            value={t.phone}
            onChange={e => set({ phone: normalizeDigits(e.target.value) })}
          />
        </Field>
        <Field label="رقم اللوحة">
          <Input value={t.plate} onChange={e => set({ plate: e.target.value })} />
        </Field>
        <Field label="المقطورة">
          <Input placeholder="رقمها أو نوعها" value={t.trailer} onChange={e => set({ trailer: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}
