import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, PackageCheck, Plus, Trash2 } from 'lucide-react';
import { useAct, useDB, useMay } from '../../data/store';
import { invoiceTotals, minExpiry, pickFEFO } from '../../data/engine';
import { Badge, Button, Field, IconButton, Modal, NumberInput, Progress, Segmented, Select } from '../../components/ui';
import { ORDER_STATE, buyers, isOpen, promised } from '../../lib/salesOrders';
import { custBalances, productMap, stockByProduct } from '../../lib/selectors';
import { TODAY, daysFromToday, fmtDate, fmtDateShort, timeNow } from '../../lib/dates';
import { money, money0, num, pct } from '../../lib/format';
import { bestOffer, offerLabel, runningOffer, toNextBonus, type OfferLine } from '../../lib/offers';
import { arCartons } from '../../lib/ar';
import { customerLabel, priceFor, shelfRule } from '../../lib/customers';
import { issuesTax, sendsPapers, taxGaps } from '../../lib/einvoice/paper';
import { CardGaps } from '../../components/einvoice';

interface L {
  productId: string;
  /** Cartons the customer pays for; free ones come from the offer. */
  qty: number | '';
  price: number | '';
  /** null follows the running offers, a number is the seller's own discount. */
  disc: number | '' | null;
}
const BLANK: L = { productId: '', qty: '', price: '', disc: null };
export function InvoiceEditor({
  onClose,
  customerId,
  visitId,
}: {
  onClose: () => void;
  customerId?: string;
  /** The visit this sale closes. */
  visitId?: string;
}) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    // Prices and discounts of one's own are for the people who approve sales; the others sell at the list price and its offers
    pricing = useMay()('sales.approve'),
    pm = productMap(db),
    stock = stockByProduct(db);
  const custs = buyers(db);
  const [cid, setCid] = useState(customerId ?? '');
  const [lines, setLines] = useState<L[]>([BLANK]);
  const [pay, setPay] = useState<'credit' | 'cash' | 'mada'>('credit');
  const c = db.customers.find(x => x.id === cid);
  /** Another customer can have another price list: prices the seller did not touch follow it. */
  const pickCustomer = (id: string) => {
    const to = db.customers.find(x => x.id === id);
    setLines(
      lines.map(l => {
        const p = pm.get(l.productId);
        return p && l.price === priceFor(p, c) ? { ...l, price: priceFor(p, to) } : l;
      }),
    );
    setCid(id);
  };
  const terms = (l: L): OfferLine =>
    l.disc === null
      ? bestOffer(db, l.productId, Number(l.qty))
      : { qty: Number(l.qty), free: 0, discPct: Math.min(100, Number(l.disc)) };
  const good = lines.filter(l => l.productId && Number(l.qty) > 0);
  const items = good.map(l => {
    const { free: _free, ...x } = terms(l);
    return { productId: l.productId, price: Number(l.price), ...x };
  });
  const t = invoiceTotals(items.map(x => ({ ...x, batchId: '' })));
  const bal = c ? (custBalances(db).get(c.id) ?? 0) : 0,
    waiting = db.orders.filter(o => o.customerId === cid && isOpen(o)),
    asked = promised(db);
  const canCredit = !!c && c.creditLimit > 0 && c.status === 'active';
  const mode = canCredit ? pay : pay === 'credit' ? 'cash' : pay;
  const over = mode === 'credit' && c ? bal + t.total > c.creditLimit : false;
  const picks = useMemo(
    () =>
      new Map(
        items.map(l => {
          const p = pm.get(l.productId)!;
          return [l.productId, pickFEFO(db, l.productId, l.qty, TODAY, minExpiry(p, c, TODAY))];
        }),
      ),
    [items, db, c, pm],
  );
  const short = good.some(l => (picks.get(l.productId)?.short ?? 0) > 0);
  const set = (i: number, x: Partial<L>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  const post = async () => {
    const r = await act('invoice', {
      date: TODAY,
      time: timeNow(),
      customerId: cid,
      repId: c!.repId || undefined,
      channel: 'warehouse',
      payment: mode,
      items,
      visitId,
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
      title={issuesTax(db) ? 'فاتورة ضريبية جديدة' : 'فاتورة جديدة'}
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
          <Button variant="primary" disabled={!c || !good.length || short || over || taxGaps(db, c).length > 0} onClick={post}>
            {sendsPapers(db) ? 'ترحيل وإرسال لزاتكا' : 'ترحيل الفاتورة'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
        <Field label="العميل">
          <Select value={cid} onChange={e => pickCustomer(e.target.value)}>
            <option value="">اختر العميل...</option>
            {custs.map(x => (
              <option key={x.id} value={x.id}>
                {customerLabel(x)}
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
            <b>{shelfRule(c.minShelfPct)}</b>
          </div>
        </div>
      )}
      <CardGaps c={c} className="mt-2" />
      {waiting.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-plum-50 px-3 py-2 text-xs text-plum-800">
          <PackageCheck className="h-4 w-4 shrink-0" />
          <span>
            {waiting.length > 1
              ? 'لهذا العميل طلبات مفتوحة، وتصدر فاتورة كل طلب من صفحته بعد تجهيزه:'
              : 'لهذا العميل طلب مفتوح، وتصدر فاتورته من صفحته بعد تجهيزه:'}
          </span>
          {waiting.map(o => (
            <button
              key={o.id}
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => (onClose(), nav(`/sales/orders/${o.id}`))}
            >
              <span className="num">{o.id}</span> ({ORDER_STATE[o.status].label})
            </button>
          ))}
        </div>
      )}
      {c && !canCredit && c.creditLimit > 0 && (
        <div className="mt-2 rounded-xl bg-warn-bg px-3 py-2 text-xs text-warn">
          {c.status === 'review'
            ? 'أوراق الحساب الآجل لم تكتمل، فيشتري نقداً حتى تكتمل'
            : c.status === 'hold'
              ? 'البيع الآجل موقوف لهذا العميل، فيشتري نقداً'
              : 'يُفتح الآجل بعد تفعيل الحساب من بطاقة العميل'}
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
          const pk = l.productId ? picks.get(l.productId) : undefined,
            o = l.productId && Number(l.qty) > 0 ? terms(l) : undefined,
            offer = l.productId && l.disc === null ? runningOffer(db, l.productId) : undefined,
            step = offer && Number(l.qty) > 0 ? toNextBonus(db, l.productId, Number(l.qty)) : undefined,
            // What this sale leaves for the orders that wait for the same item
            wait = asked.get(l.productId) ?? 0,
            rest = Math.max(0, (stock.get(l.productId)?.sellable ?? 0) - (o?.qty ?? 0));
          return (
            <div key={i} className="rounded-xl border border-line p-2.5">
              <div className="grid grid-cols-[1fr_1fr_1fr_minmax(64px,auto)] items-center gap-2 md:grid-cols-[minmax(0,1fr)_80px_100px_80px_110px_32px]">
                <Select
                  className="col-span-3 md:col-span-1"
                  disabled={!c}
                  value={l.productId}
                  onChange={e =>
                    set(i, {
                      productId: e.target.value,
                      price: priceFor(pm.get(e.target.value), c),
                      disc: null,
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
                <NumberInput
                  whole
                  className="order-1 md:order-none"
                  aria-label="الكمية"
                  placeholder="الكمية"
                  value={l.qty}
                  onValue={v => set(i, { qty: v })}
                />
                <NumberInput
                  className="order-1 md:order-none"
                  aria-label="السعر"
                  placeholder="السعر"
                  disabled={!pricing}
                  value={l.price}
                  onValue={v => set(i, { price: v })}
                />
                <NumberInput
                  most={100}
                  className="order-1 md:order-none"
                  aria-label="خصم %"
                  placeholder={pricing ? 'خصم%' : '0'}
                  disabled={!pricing}
                  value={l.disc ?? (o && !o.free ? o.discPct : '')}
                  onValue={v => set(i, { disc: v })}
                />
                <div className="order-last text-left font-semibold tabular-nums md:order-none">
                  {money(o ? o.qty * Number(l.price) * (1 - o.discPct / 100) : 0)}
                </div>
                <IconButton label="حذف" onClick={() => setLines(lines.filter((_, k) => k !== i))}>
                  <Trash2 className="h-4 w-4 text-ink-4" />
                </IconButton>
              </div>
              {offer && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-gold-700">
                  <Badge tone="gold">{offerLabel(offer)}</Badge>
                  {o?.free ? `تخرج ${arCartons(o.qty)}، منها ${arCartons(o.free)} مجاناً. ` : ''}
                  {step && step.missing <= 5 && `أضف ${arCartons(step.missing)} ليأخذ ${arCartons(step.free)} مجاناً`}
                </div>
              )}
              {pk && Number(l.qty) > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-ink-3">
                  يُصرف من:{' '}
                  {pk.picks.map(x => (
                    <Badge key={x.batch.id} tone={daysFromToday(x.batch.expiryDate) <= 90 ? 'gold' : 'neutral'}>
                      <span className="num">{x.batch.lot}</span> · {x.qty} · تنتهي {fmtDateShort(x.batch.expiryDate)}{' '}
                      {x.batch.expiryDate.slice(0, 4)}
                    </Badge>
                  ))}
                  {pk.short > 0 && (
                    <Badge tone="bad">
                      {c?.minShelfPct && !pickFEFO(db, l.productId, o!.qty, TODAY).short
                        ? `${arCartons(pk.short)} صلاحيتها الباقية أقل من شرط العميل`
                        : `ينقص ${arCartons(pk.short)}`}
                    </Badge>
                  )}
                  {!pk.short && wait > rest && (
                    <Badge tone="warn">
                      {rest ? `يبقى ${arCartons(rest)}` : 'لا يبقى شيء'} لطلبات مسجلة تحتاج {arCartons(wait)}
                    </Badge>
                  )}
                </div>
              )}
            </div>
          );
        })}
        <Button disabled={!c} icon={<Plus className="h-4 w-4" />} onClick={() => setLines([...lines, BLANK])}>
          إضافة صنف
        </Button>
        {!c && (
          <span className="ms-2 text-xs text-ink-3">
            {!custs.length
              ? 'أضف عميلاً أولاً من شاشة العملاء'
              : !db.batches.some(b => b.qty > 0)
                ? 'لا يوجد مخزون للبيع بعد، سجّل استلام البضاعة أولاً'
                : 'اختر العميل أولاً ليظهر سعره'}
          </span>
        )}
      </div>
    </Modal>
  );
}
