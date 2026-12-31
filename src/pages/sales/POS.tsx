import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  CreditCard,
  Minus,
  PauseCircle,
  Plus,
  ScanBarcode,
  ShoppingBasket,
  Trash2,
  UserRound,
  WifiOff,
} from 'lucide-react';
import { SERVER } from '../../data/remote';
import { useAct, useDB, useMay, useStore } from '../../data/store';
import { batchAvailable, invoiceTotals } from '../../data/engine';
import { Badge, Button, Card, cn, Empty, IconButton, LinkButton, Modal, NumberInput, Select } from '../../components/ui';
import { CardGaps, PaperSeal, PrintTax } from '../../components/einvoice';
import { Logo, ProductIcon } from '../../components/brand';
import { productMap, stockByProduct } from '../../lib/selectors';
import { bestOffer, discText, freeIn, offerLabel, runningOffer } from '../../lib/offers';
import { arCartons } from '../../lib/ar';
import { TODAY, fmtDate, timeNow } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { customerPlace, sendsPapers, taxGaps } from '../../lib/einvoice/paper';
import { priceFor } from '../../lib/customers';
import { INTERNAL, paperOf, zatcaOf } from './shared';

/** Cartons the customer pays for. Offers are worked out on top, so the free ones are never typed. */
interface Item {
  id: string;
  qty: number;
}
export default function POS() {
  const db = useDB(),
    act = useAct(),
    sells = useMay()('pos.create'),
    toast = useStore(s => s.toast),
    pm = productMap(db),
    stock = stockByProduct(db);
  const [cart, setCart] = useState<Item[]>([]);
  const [held, setHeld] = useState<Item[][]>([]);
  const [cat, setCat] = useState(''),
    [q, setQ] = useState(''),
    [cid, setCid] = useState('C-0001');
  const [pay, setPay] = useState<'cash' | 'mada' | null>(null);
  const [got, setGot] = useState<number | ''>('');
  const [sold, setSold] = useState<string>(),
    // The authority may answer while the receipt is on the screen
    done = db.invoices.find(i => i.id === sold);
  const box = useRef<HTMLInputElement>(null);
  const cats = [...new Set(db.products.map(p => p.category))];
  const c = db.customers.find(x => x.id === cid)!,
    buyer = done && db.customers.find(x => x.id === done.customerId);
  const price = (id: string) => priceFor(pm.get(id), c);
  const nextExp = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of db.batches)
      if (batchAvailable(b) && b.expiryDate > TODAY && (!m.has(b.productId) || b.expiryDate < m.get(b.productId)!))
        m.set(b.productId, b.expiryDate);
    return m;
  }, [db]);
  const list = db.products.filter(
    p =>
      (!cat || p.category === cat) &&
      (!q || `${p.name} ${p.nameEn} ${p.barcode} ${p.id}`.toLowerCase().includes(q.toLowerCase())),
  );
  const lines = cart.map(x => ({ ...bestOffer(db, x.id, x.qty), id: x.id, price: price(x.id) }));
  const t = invoiceTotals(lines.map(l => ({ ...l, productId: l.id, batchId: '' })));
  const setQty = (id: string, n: number) =>
    setCart(items =>
      n <= 0
        ? items.filter(x => x.id !== id)
        : items.some(x => x.id === id)
          ? items.map(x => (x.id === id ? { ...x, qty: n } : x))
          : [...items, { id, qty: n }],
    );
  const add = (id: string) => {
    const n = (cart.find(x => x.id === id)?.qty ?? 0) + 1;
    if (bestOffer(db, id, n).qty > stock.get(id)!.sellable) toast('لا يوجد رصيد كافٍ', 'bad');
    else setQty(id, n);
  };
  const scan = () => {
    const p =
      db.products.find(x => x.barcode === q.trim() || x.id.toLowerCase() === q.trim().toLowerCase()) ??
      (list.length === 1 ? list[0] : undefined);
    if (p) {
      add(p.id);
      setQ('');
    }
  };
  const ready = cart.length > 0 && !taxGaps(db, c).length;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        box.current?.focus();
      }
      if (e.key === 'F8' && sells && ready) {
        e.preventDefault();
        setPay('cash');
      }
      if (e.key === 'F9' && sells && ready) {
        e.preventDefault();
        setPay('mada');
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [ready, sells]);
  const finish = async () => {
    const r = await act('invoice', {
      date: TODAY,
      time: timeNow(),
      customerId: cid,
      channel: 'pos',
      payment: pay,
      items: lines.map(l => ({ productId: l.id, qty: l.qty, price: l.price, discPct: l.discPct, promoId: l.promoId })),
    });
    if (r.ok) {
      setSold(r.ref);
      setCart([]);
      setPay(null);
      setGot('');
      setCid('C-0001');
    }
  };
  const change = Number(got || 0) - t.total;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h1 className="text-[21px] font-semibold">نقطة البيع</h1>
          <Badge tone="ok" dot>
            الوردية مفتوحة · {db.mode === 'demo' ? 'منيرة القحطاني' : db.me.name}
          </Badge>
          {!SERVER && (
            <Badge>
              <WifiOff className="h-3 w-3" />
              {db.mode === 'demo' ? 'يكمل البيع بدون إنترنت ويرسل لاحقاً' : 'يعمل بدون إنترنت'}
            </Badge>
          )}
        </div>
        <div className="relative mb-3">
          <ScanBarcode className="absolute start-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-4" />
          <input
            ref={box}
            autoFocus
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && scan()}
            placeholder="امسح الباركود أو اكتب اسم الصنف ثم Enter (F2)"
            className="h-12 w-full rounded-2xl border border-line-2 bg-white ps-12 text-base focus:border-plum-400 focus:outline-none focus:ring-2 focus:ring-plum-100"
          />
        </div>
        <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
          {['', ...cats].map(x => (
            <button
              key={x}
              onClick={() => setCat(x)}
              className={cn(
                'whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium',
                cat === x ? 'bg-plum-800 text-white' : 'border border-line bg-white text-ink-2 hover:bg-canvas',
              )}
            >
              {x || 'الكل'}
            </button>
          ))}
        </div>
        {!list.length && (
          <Card>
            {db.products.length ? (
              <Empty title="لا يوجد صنف بهذا الاسم أو الباركود" sub="تأكد من الباركود أو امسح خانة البحث" />
            ) : (
              <Empty
                title="لا توجد أصناف بعد"
                sub="تظهر الأصناف هنا مع الصورة والسعر والرصيد وتاريخ الصلاحية"
                action={
                  <>
                    <LinkButton op="purchasing.create|sales.approve" href="#/inventory/products">
                      إضافة صنف
                    </LinkButton>
                    <LinkButton op="admin" href="#/import">
                      استيراد من إكسل
                    </LinkButton>
                  </>
                }
              />
            )}
          </Card>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5 lg:grid-cols-4">
          {list.map(p => {
            const s = stock.get(p.id)!.sellable,
              pr = runningOffer(db, p.id),
              n = cart.find(x => x.id === p.id)?.qty;
            return (
              <button
                key={p.id}
                disabled={!s}
                onClick={() => add(p.id)}
                className={cn(
                  'relative rounded-2xl border bg-white p-3 text-right transition-all active:scale-[.97] disabled:opacity-45',
                  n ? 'border-plum-800 ring-1 ring-plum-800' : 'border-line hover:shadow-card',
                )}
              >
                {n && (
                  <span className="absolute -start-2 -top-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-plum-800 px-1.5 text-sm font-semibold text-white">
                    {n}
                  </span>
                )}
                {pr && (
                  <Badge tone="gold" className="absolute end-2 top-2">
                    {offerLabel(pr)}
                  </Badge>
                )}
                <div
                  className="flex h-20 items-center justify-center rounded-xl"
                  style={{ background: `linear-gradient(135deg, ${p.color}1f, ${p.color2}33)` }}
                >
                  <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={56} />
                </div>
                <div className="mt-2 truncate text-sm font-semibold">{p.name}</div>
                <div className="mt-1 flex items-baseline justify-between">
                  <b className="tabular-nums">{money(price(p.id))}</b>
                  <span className="text-2xs text-ink-3">{s ? `${num(s)} متاح` : 'نافد'}</span>
                </div>
                {nextExp.get(p.id) && <div className="text-2xs text-ink-4">ينتهي {fmtDate(nextExp.get(p.id))}</div>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col self-start rounded-2xl border border-line bg-white shadow-card xl:sticky xl:top-20 xl:h-[calc(100vh-110px)]">
        <div className="flex items-center gap-2 border-b border-line p-3">
          <UserRound className="h-4 w-4 text-ink-3" />
          <Select className="!h-9 flex-1" value={cid} onChange={e => setCid(e.target.value)}>
            {db.customers.map(x => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
          <IconButton
            label="تعليق السلة"
            disabled={!cart.length}
            onClick={() => {
              setHeld([...held, cart]);
              setCart([]);
            }}
          >
            <PauseCircle className="h-4 w-4" />
          </IconButton>
        </div>
        <CardGaps c={c} className="!rounded-none border-b border-line" />
        {held.length > 0 && (
          <div className="flex gap-2 border-b border-line bg-gold-50 px-3 py-2">
            {held.map((h, i) => (
              <button
                key={i}
                className="rounded-full bg-white px-3 py-1 text-xs shadow-sm"
                onClick={() => {
                  setCart(h);
                  setHeld(held.filter((_, k) => k !== i));
                }}
              >
                سلة معلقة {i + 1} ({h.length})
              </button>
            ))}
          </div>
        )}
        <div className="min-h-[180px] flex-1 overflow-auto p-3">
          {!cart.length && (
            <div className="flex h-full flex-col items-center justify-center py-10 text-ink-4">
              <ShoppingBasket className="h-10 w-10" />
              <div className="mt-2 text-sm">السلة فارغة</div>
            </div>
          )}
          {cart.map((x, i) => {
            const p = pm.get(x.id)!,
              l = lines[i];
            return (
              <div key={x.id} className="mb-2 flex items-center gap-2.5 rounded-xl bg-canvas/70 p-2">
                <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="text-2xs text-ink-3 tabular-nums">
                    {money(l.price)}{' '}
                    {l.discPct > 0 && (
                      <span className="text-gold-700">
                        {l.free ? `+ ${arCartons(l.free)} مجاناً` : `خصم ${discText(l.discPct)}`}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center rounded-full border border-line-2 bg-white">
                  <IconButton label="أقل" className="!h-7 !w-7" onClick={() => setQty(x.id, x.qty - 1)}>
                    {x.qty === 1 ? <Trash2 className="h-3.5 w-3.5 text-bad" /> : <Minus className="h-3.5 w-3.5" />}
                  </IconButton>
                  <span className="w-7 text-center text-sm font-semibold tabular-nums">{x.qty}</span>
                  <IconButton label="أكثر" className="!h-7 !w-7" onClick={() => add(x.id)}>
                    <Plus className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
                <b className="w-20 text-left text-sm tabular-nums">{money(l.qty * l.price * (1 - l.discPct / 100))}</b>
              </div>
            );
          })}
        </div>
        <div className="border-t border-line p-4">
          <div className="space-y-1 text-sm text-ink-2">
            <div className="flex justify-between">
              <span>المجموع</span>
              <span className="tabular-nums">{money(t.subtotal)}</span>
            </div>
            {t.discount > 0 && (
              <div className="flex justify-between text-gold-700">
                <span>الخصم</span>
                <span className="tabular-nums">-{money(t.discount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>ضريبة 15%</span>
              <span className="tabular-nums">{money(t.vat)}</span>
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-semibold">الإجمالي</span>
            <span className="text-3xl font-bold tabular-nums text-plum-800">{money(t.total)}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button
              op="pos.create"
              size="lg"
              className="!h-14 !rounded-2xl"
              variant="primary"
              disabled={!ready}
              icon={<Banknote className="h-5 w-5" />}
              onClick={() => setPay('cash')}
            >
              نقد <span className="text-2xs opacity-70">F8</span>
            </Button>
            <Button
              op="pos.create"
              size="lg"
              className="!h-14 !rounded-2xl"
              variant="dark"
              disabled={!ready}
              icon={<CreditCard className="h-5 w-5" />}
              onClick={() => setPay('mada')}
            >
              مدى <span className="text-2xs opacity-70">F9</span>
            </Button>
          </div>
        </div>
      </div>
      {pay && (
        <Modal
          open
          onClose={() => setPay(null)}
          title={pay === 'cash' ? 'الدفع نقداً' : 'الدفع بمدى'}
          width={420}
          footer={
            <>
              <Button onClick={() => setPay(null)}>رجوع</Button>
              <Button variant="primary" size="lg" disabled={pay === 'cash' && got !== '' && change < 0} onClick={finish}>
                تأكيد البيع
              </Button>
            </>
          }
        >
          <div className="text-center">
            <div className="text-xs text-ink-3">المطلوب</div>
            <div className="text-4xl font-bold tabular-nums text-plum-800">{money(t.total)}</div>
          </div>
          {pay === 'cash' ? (
            <>
              <div className="mt-4 grid grid-cols-4 gap-2">
                {[
                  ...new Set([
                    Math.ceil(t.total),
                    Math.ceil(t.total / 50) * 50,
                    Math.ceil(t.total / 100) * 100,
                    Math.ceil(t.total / 500) * 500,
                  ]),
                ].map(n => (
                  <Button key={n} onClick={() => setGot(n)}>
                    {num(n)}
                  </Button>
                ))}
              </div>
              <div className="mt-3">
                <NumberInput autoFocus className="!h-14 !text-2xl" value={got} onValue={setGot} placeholder="المبلغ المستلم" />
              </div>
              <div
                className={cn(
                  'mt-3 flex justify-between rounded-xl p-3 text-lg font-semibold',
                  change >= 0 && got !== '' ? 'bg-ok-bg text-ok' : 'bg-canvas text-ink-3',
                )}
              >
                <span>الباقي للعميل</span>
                <span className="tabular-nums">{got === '' ? '—' : money(Math.max(0, change))}</span>
              </div>
            </>
          ) : (
            <div className="mt-5 rounded-xl bg-canvas p-4 text-center text-sm text-ink-3">
              مرر البطاقة على جهاز مدى ثم اضغط تأكيد بعد قبول العملية
            </div>
          )}
        </Modal>
      )}
      {done && (
        <Modal
          open
          onClose={() => setSold(undefined)}
          title="تم البيع"
          sub={
            !paperOf(done).official
              ? INTERNAL
              : db.mode === 'demo'
                ? 'الفاتورة أُبلغت لزاتكا (محاكاة)'
                : `${paperOf(done).title}${sendsPapers(db) ? `، ${zatcaOf(done).label}` : ''}`
          }
          width={380}
          footer={
            <>
              <Button onClick={() => setSold(undefined)}>بيع جديد</Button>
              <PrintTax d={done} label="طباعة الإيصال" />
            </>
          }
        >
          <div className="print-sheet print-receipt mx-auto w-[280px] text-center text-xs">
            <div className="flex justify-center">
              <Logo />
            </div>
            <div className="mt-2 font-semibold">{paperOf(done).title}</div>
            {db.company.vatNo && (
              <div className="text-2xs text-ink-3">
                الرقم الضريبي <span className="num">{db.company.vatNo}</span>
              </div>
            )}
            <div className="mt-1 text-2xs">
              <span className="num">{done.id}</span> · {fmtDate(done.date)} <span className="num">{done.time}</span>
            </div>
            {done.kind === 'standard' && (
              <div className="mt-1.5 text-2xs leading-4 text-ink-2">
                <div className="font-medium">{buyer?.name}</div>
                {buyer && customerPlace(buyer)}
                {buyer?.vatNo && (
                  <div>
                    الرقم الضريبي <span className="num">{buyer.vatNo}</span>
                  </div>
                )}
              </div>
            )}
            <div className="my-2 border-t border-dashed border-ink-4" />
            {done.lines.map((l, i) => (
              <div key={i} className="py-0.5 text-right">
                <div>
                  {pm.get(l.productId)!.name}
                  {done.lines.findIndex(x => x.productId === l.productId) === i && freeIn(db, done.lines, l) > 0 && (
                    <span className="text-2xs text-ink-3"> (منها {arCartons(freeIn(db, done.lines, l))} مجاناً)</span>
                  )}
                </div>
                <div className="flex justify-between text-2xs text-ink-3">
                  <span>
                    {l.qty} × {money(l.price)}
                  </span>
                  <span className="tabular-nums">{money(l.qty * l.price * (1 - l.discPct / 100))}</span>
                </div>
              </div>
            ))}
            <div className="my-2 border-t border-dashed border-ink-4" />
            <div className="flex justify-between">
              <span>الصافي</span>
              <span className="tabular-nums">{money(done.net)}</span>
            </div>
            <div className="flex justify-between">
              <span>ضريبة 15%</span>
              <span className="tabular-nums">{money(done.vat)}</span>
            </div>
            <div className="mt-1 flex justify-between text-base font-bold">
              <span>الإجمالي</span>
              <span className="tabular-nums">{money(done.total)}</span>
            </div>
            {paperOf(done).official ? (
              <div className="mt-3 flex justify-center">
                <PaperSeal d={done} receipt />
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-dashed border-line-2 py-1.5 text-2xs text-ink-3">{INTERNAL}</div>
            )}
            <div className="mt-2 text-2xs text-ink-3">شكراً لزيارتكم</div>
          </div>
        </Modal>
      )}
    </div>
  );
}
