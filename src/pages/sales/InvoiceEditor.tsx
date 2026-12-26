import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import { invoiceTotals, pickFEFO } from '../../data/engine';
import { Badge, Button, Field, IconButton, Modal, NumberInput, Progress, Segmented, Select } from '../../components/ui';
import { custBalances, productMap, stockByProduct } from '../../lib/selectors';
import { TODAY, addDays, daysFromToday, fmtDate, fmtDateShort } from '../../lib/dates';
import { money, money0, num, pct } from '../../lib/format';
import { hhmm } from './shared';

interface L {
  productId: string;
  qty: number | '';
  price: number | '';
  disc: number | '';
}
export function InvoiceEditor({ onClose, customerId }: { onClose: () => void; customerId?: string }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    pm = productMap(db),
    stock = stockByProduct(db);
  const custs = db.customers.filter(c => c.id !== 'C-0001').sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const [cid, setCid] = useState(customerId ?? '');
  const [lines, setLines] = useState<L[]>([]);
  const [pay, setPay] = useState<'credit' | 'cash' | 'mada'>('credit');
  const c = db.customers.find(x => x.id === cid);
  const priceOf = (pid: string) => {
    const p = pm.get(pid)!;
    return c?.priceList === 'key' ? p.priceKey : c?.priceList === 'retail' ? p.priceRetail : p.priceWholesale;
  };
  const promoOf = (pid: string) =>
    db.promotions.find(p => p.status === 'active' && p.productIds.includes(pid) && p.from <= TODAY && p.to >= TODAY)?.discPct ??
    0;
  const good = lines.filter(l => l.productId && Number(l.qty) > 0);
  const t = invoiceTotals(
    good.map(l => ({ productId: l.productId, batchId: '', qty: Number(l.qty), price: Number(l.price), discPct: Number(l.disc) })),
  );
  const bal = c ? (custBalances(db).get(c.id) ?? 0) : 0;
  const canCredit = !!c && c.creditLimit > 0 && c.status === 'active';
  const mode = canCredit ? pay : pay === 'credit' ? 'cash' : pay;
  const over = mode === 'credit' && c ? bal + t.total > c.creditLimit : false;
  const picks = useMemo(
    () =>
      new Map(
        good.map(l => {
          const p = pm.get(l.productId)!;
          const min = c ? addDays(TODAY, Math.ceil(p.shelfLifeMonths * 30.4 * (c.minShelfPct / 100) * 0.5)) : undefined;
          return [l.productId, pickFEFO(db, l.productId, Number(l.qty), TODAY, min)];
        }),
      ),
    [good, db, c, pm],
  );
  const short = good.some(l => (picks.get(l.productId)?.short ?? 0) > 0);
  const set = (i: number, x: Partial<L>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  const post = () => {
    const r = act('invoice', {
      date: TODAY,
      time: hhmm(),
      customerId: cid,
      repId: c!.repId || undefined,
      channel: 'warehouse',
      payment: mode,
      items: good.map(l => ({ productId: l.productId, qty: Number(l.qty), price: Number(l.price), discPct: Number(l.disc) })),
    });
    if (r.ok) {
      onClose();
      nav(`/sales/invoices/${r.ref}`);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      width={900}
      title="فاتورة ضريبية جديدة"
      sub={fmtDate(TODAY)}
      footer={
        <>
          <div className="me-auto flex items-baseline gap-4 text-sm">
            <span className="text-ink-3">
              الصافي <b className="text-ink tabular-nums">{money(t.net)}</b>
            </span>
            <span className="text-ink-3">
              الضريبة <b className="text-ink tabular-nums">{money(t.vat)}</b>
            </span>
            <span>
              الإجمالي <b className="text-lg tabular-nums">{money(t.total)}</b> ر.س
            </span>
          </div>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={!c || !good.length || short || over} onClick={post}>
            ترحيل وإرسال لزاتكا
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
        <Field label="العميل">
          <Select value={cid} onChange={e => setCid(e.target.value)}>
            <option value="">اختر العميل...</option>
            {custs.map(x => (
              <option key={x.id} value={x.id}>
                {x.name} · {x.district}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="طريقة الدفع">
          <Segmented
            value={mode}
            onChange={setPay}
            items={[
              ...(canCredit || !c ? [{ value: 'credit' as const, label: 'آجل' }] : []),
              { value: 'cash', label: 'نقد' },
              { value: 'mada', label: 'مدى' },
            ]}
          />
        </Field>
      </div>
      {c && (
        <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl bg-canvas p-3 text-xs md:grid-cols-4">
          <div>
            <div className="text-ink-3">الرصيد الحالي</div>
            <b className="tabular-nums">{money(bal)} ر.س</b>
          </div>
          <div className="md:col-span-2">
            <div className="mb-1.5 flex justify-between text-ink-3">
              <span>حد الائتمان {money0(c.creditLimit)}</span>
              <span>{c.creditLimit ? pct((bal + (mode === 'credit' ? t.total : 0)) / c.creditLimit, 0) : 'نقدي فقط'}</span>
            </div>
            <Progress
              className="!bg-white"
              value={c.creditLimit ? (bal + (mode === 'credit' ? t.total : 0)) / c.creditLimit : 0}
              tone={over ? 'bad' : 'plum'}
            />
          </div>
          <div>
            <div className="text-ink-3">شرط الصلاحية</div>
            <b>لا يقل عن {c.minShelfPct}% من العمر</b>
          </div>
        </div>
      )}
      {over && (
        <div className="mt-2 flex items-center gap-2 rounded-xl bg-bad-bg px-3 py-2 text-xs text-bad">
          <AlertTriangle className="h-4 w-4" />
          الفاتورة تتجاوز حد الائتمان بـ {money(bal + t.total - c!.creditLimit)} ر.س. حصّل دفعة أولاً أو حوّلها لنقد.
        </div>
      )}
      <div className="mt-4 space-y-2">
        {lines.map((l, i) => {
          const pk = l.productId ? picks.get(l.productId) : undefined;
          return (
            <div key={i} className="overflow-x-auto rounded-xl border border-line p-2.5">
              <div className="grid min-w-[600px] grid-cols-[minmax(0,1fr)_80px_100px_80px_110px_32px] items-center gap-2">
                <Select
                  value={l.productId}
                  onChange={e =>
                    set(i, {
                      productId: e.target.value,
                      price: priceOf(e.target.value),
                      disc: promoOf(e.target.value),
                      qty: l.qty || 1,
                    })
                  }
                >
                  <option value="">اختر الصنف...</option>
                  {db.products.map(p => (
                    <option
                      key={p.id}
                      value={p.id}
                      disabled={!stock.get(p.id)!.sellable || lines.some((x, k) => k !== i && x.productId === p.id)}
                    >
                      {p.name} ({num(stock.get(p.id)!.sellable)} متاح)
                    </option>
                  ))}
                </Select>
                <NumberInput aria-label="الكمية" placeholder="الكمية" value={l.qty} onValue={v => set(i, { qty: v })} />
                <NumberInput aria-label="السعر" placeholder="السعر" value={l.price} onValue={v => set(i, { price: v })} />
                <NumberInput aria-label="خصم %" placeholder="خصم%" value={l.disc} onValue={v => set(i, { disc: v })} />
                <div className="text-left font-semibold tabular-nums">
                  {money(Number(l.qty) * Number(l.price) * (1 - Number(l.disc) / 100))}
                </div>
                <IconButton label="حذف" onClick={() => setLines(lines.filter((_, k) => k !== i))}>
                  <Trash2 className="h-4 w-4 text-ink-4" />
                </IconButton>
              </div>
              {pk && Number(l.qty) > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-ink-3">
                  يُصرف من:{' '}
                  {pk.picks.map(x => (
                    <Badge key={x.batch.id} tone={daysFromToday(x.batch.expiryDate) <= 90 ? 'gold' : 'neutral'}>
                      <span className="num">{x.batch.lot}</span> · {x.qty} · تنتهي {fmtDateShort(x.batch.expiryDate)}{' '}
                      {x.batch.expiryDate.slice(0, 4)}
                    </Badge>
                  ))}
                  {pk.short > 0 && <Badge tone="bad">ناقص {pk.short} كرتونة بشرط صلاحية العميل</Badge>}
                </div>
              )}
            </div>
          );
        })}
        <Button
          disabled={!c}
          icon={<Plus className="h-4 w-4" />}
          onClick={() => setLines([...lines, { productId: '', qty: '', price: '', disc: 0 }])}
        >
          إضافة صنف
        </Button>
        {!c && <span className="ms-2 text-xs text-ink-3">اختر العميل أولاً ليظهر سعره</span>}
      </div>
    </Modal>
  );
}
