import { useState } from 'react';
import { Send, Trash2 } from 'lucide-react';
import type { POStatus, Product } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Field, IconButton, Input, Modal, NumberInput, Select } from '../../components/ui';
import { ProductCell } from '../../components/common';
import { freeId } from '../../data/opsKit';
import { productMap, stockByProduct, supplierMap, velocity } from '../../lib/selectors';
import { arCartons, arCount } from '../../lib/ar';
import { TODAY, addDays } from '../../lib/dates';
import { money, money0, num } from '../../lib/format';
import { priceOf } from '../../lib/shipForm';
import { shortages } from '../../lib/salesOrders';
import { TRUCK_CBM, TRUCK_KG, onTheWay } from '../../lib/shipments';
import { Capacity } from '../shipments/shared';
import { SupplierPick } from './SupplierPick';

/** A new order: quantities start from what sells, what is on the shelves and what is on the road. */
export function NewOrder({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    pm = productMap(db);
  const goods = db.suppliers.filter(s => s.kind === 'goods');
  const [cover, setCover] = useState<number | ''>(45);
  const stock = stockByProduct(db),
    vel = velocity(db),
    onWay = onTheWay(db),
    asked = shortages(db);
  /** What will sell in these days beyond what is here and on the road, and never less than customers wait for already. */
  const refill = (p: Product, c: number) => ({
    productId: p.id,
    qty: (Math.ceil(
      Math.max(0, (vel.get(p.id) ?? 0) * c - stock.get(p.id)!.sellable - (onWay.get(p.id) ?? 0), asked.get(p.id) ?? 0) / 10,
    ) * 10 || '') as number | '',
    priceUsd: (priceOf(db, p) || '') as number | '',
  });
  const suggest = (sid: string, c: number) => db.products.filter(p => sid && p.supplierId === sid).map(p => refill(p, c));
  // start from the supplier whose items need the biggest refill
  const need = (sid: string) => suggest(sid, 45).reduce((a, l) => a + Number(l.qty) * Number(l.priceUsd), 0);
  const [sup, setSup] = useState(() => [...goods].sort((a, b) => need(b.id) - need(a.id))[0]?.id ?? '');
  const [lines, setLines] = useState(() => suggest(sup, 45));
  const [note, setNote] = useState('');
  const s = supplierMap(db).get(sup),
    others = db.products.filter(p => p.active && !lines.some(l => l.productId === p.id));
  // a supplier with no items of its own yet leaves the list as it is
  const choose = (sid: string) => {
    const own = suggest(sid, Number(cover || 45));
    setSup(sid);
    if (own.length) setLines(own);
  };
  const act2 = lines.filter(l => Number(l.qty) > 0),
    priced = act2.every(l => Number(l.priceUsd) > 0);
  const usd = act2.reduce((a, l) => a + Number(l.qty) * Number(l.priceUsd), 0),
    kg = act2.reduce((a, l) => a + Number(l.qty) * pm.get(l.productId)!.cartonKg, 0),
    cbm = act2.reduce((a, l) => a + Number(l.qty) * pm.get(l.productId)!.cartonCbm, 0);
  const save = async (status: POStatus) => {
    const r = await act('poAdd', {
      id: freeId(db.pos, `PO-${TODAY.slice(0, 4)}`, 4),
      supplierId: sup,
      date: TODAY,
      status,
      currency: 'USD',
      rate: db.company.usdRate,
      incoterm: 'FCA',
      paymentTerms: s!.paymentTerms,
      expectedDate: addDays(TODAY, s!.leadDays),
      notes: note || undefined,
      lines: act2.map(l => ({ productId: l.productId, qty: Number(l.qty), priceUsd: Number(l.priceUsd) })),
    });
    if (r.ok) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={860}
      title="أمر شراء جديد"
      sub="الكميات المقترحة محسوبة من سرعة البيع والمتاح وما هو في الطريق وطلبات العملاء التي تنتظر"
      footer={
        <>
          <div className="me-auto text-sm">
            الإجمالي <b className="tabular-nums">{money(usd)}</b> دولار{' '}
            <span className="text-ink-3">({money0(usd * db.company.usdRate)} ر.س)</span>
          </div>
          <Button disabled={!s || !act2.length} onClick={() => save('draft')}>
            حفظ مسودة
          </Button>
          <Button
            variant="primary"
            disabled={!s || !act2.length || !priced}
            icon={<Send className="h-4 w-4" />}
            onClick={() => save('pending')}
          >
            إرسال للاعتماد
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <Field label="المورد" className="md:col-span-2">
          <SupplierPick value={sup} onChange={choose} />
        </Field>
        <Field label="تغطية (أيام)">
          <NumberInput
            whole
            value={cover}
            onValue={v => {
              setCover(v);
              if (v) setLines(lines.map(l => ({ ...l, qty: refill(pm.get(l.productId)!, Number(v)).qty })));
            }}
          />
        </Field>
        <Field label="ملاحظة">
          <Input value={note} onChange={e => setNote(e.target.value)} placeholder="اختياري" />
        </Field>
      </div>
      <div className="mt-4 overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm">
          <thead className="bg-canvas/70 text-2xs text-ink-3">
            <tr>
              {['الصنف', 'المتاح', 'في الطريق', 'بيع يومي', 'الكمية', 'السعر $', 'الإجمالي $', ''].map((h, i) => (
                <th key={i} className="px-3 py-2 text-right font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const p = pm.get(l.productId)!;
              return (
                <tr key={l.productId} className="border-t border-line">
                  <td className="px-3 py-1.5">
                    <ProductCell p={p} size={28} />
                    {!!asked.get(p.id) && (
                      <Badge tone="bad" className="mt-1">
                        تنقص طلبات العملاء {arCartons(asked.get(p.id)!)}
                      </Badge>
                    )}
                  </td>
                  <td className="px-3 tabular-nums">{num(stock.get(p.id)!.sellable)}</td>
                  <td className="px-3 tabular-nums text-ink-3">{num(onWay.get(p.id) ?? 0)}</td>
                  <td className="px-3 tabular-nums text-ink-3">{(vel.get(p.id) ?? 0).toFixed(1)}</td>
                  <td className="w-24 px-1">
                    <NumberInput
                      whole
                      className="!h-8"
                      value={l.qty}
                      onValue={v => setLines(lines.map((x, k) => (k === i ? { ...x, qty: v } : x)))}
                    />
                  </td>
                  <td className="w-24 px-1">
                    <NumberInput
                      className="!h-8"
                      value={l.priceUsd}
                      onValue={v => setLines(lines.map((x, k) => (k === i ? { ...x, priceUsd: v } : x)))}
                    />
                  </td>
                  <td className="px-3 font-medium tabular-nums">{money0(Number(l.qty) * Number(l.priceUsd))}</td>
                  <td>
                    <IconButton label="حذف" onClick={() => setLines(lines.filter((_, k) => k !== i))}>
                      <Trash2 className="h-4 w-4 text-ink-4" />
                    </IconButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {others.length > 0 && (
          <div className="border-t border-line p-2 first:border-0">
            <Select
              className="md:!w-80"
              aria-label="إضافة صنف"
              value=""
              onChange={e => setLines([...lines, refill(pm.get(e.target.value)!, Number(cover || 45))])}
            >
              <option value="">أضف صنفاً...</option>
              {others.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.id}
                </option>
              ))}
            </Select>
          </div>
        )}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        {(
          [
            ['وزن الشاحنة', kg, TRUCK_KG, 'كغ'],
            ['حجم الشاحنة', cbm, TRUCK_CBM, 'م³'],
          ] as const
        ).map(
          ([t, v, max, u]) =>
            v > 0 && (
              <Capacity
                key={t}
                className="rounded-xl bg-canvas p-3"
                label={t}
                value={v}
                max={max}
                unit={u}
                hint={
                  v > max
                    ? `يحتاج ${arCount(Math.ceil(v / max), ['شاحنة', 'شاحنتين', 'شاحنات', 'شاحنة'])}`
                    : v / max < 0.8
                      ? `باقي ${Math.round((1 - v / max) * 100)}% فارغة، يمكن دمج مورد آخر`
                      : 'شاحنة ممتلئة بشكل جيد'
                }
              />
            ),
        )}
      </div>
    </Modal>
  );
}
