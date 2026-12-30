import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, PackagePlus, Plus, Printer, Send, Sparkles, Trash2, Truck } from 'lucide-react';
import type { POStatus, Product, PurchaseOrder } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  Field,
  IconButton,
  Input,
  KV,
  Modal,
  NumberInput,
  PageHeader,
  Progress,
  Segmented,
  Select,
  Stat,
  type Column,
  type Tone,
} from '../../components/ui';
import { ProductCell } from '../../components/common';
import { ModuleSuggestions } from '../../components/ai';
import { Logo } from '../../components/brand';
import { freeId } from '../../data/opsKit';
import { productMap, stockByProduct, supplierMap, velocity, PO_LABEL } from '../../lib/selectors';
import { TODAY, addDays, fmtDate } from '../../lib/dates';
import { compact, money, money0, num } from '../../lib/format';
import { tafqit } from '../../lib/tafqit';
import { printPage } from '../../lib/export';
import { SupplierForm } from './SupplierForm';

export const PO_STATUS: Record<POStatus, { label: string; tone: Tone }> = {
  draft: { label: PO_LABEL.draft, tone: 'neutral' },
  pending: { label: PO_LABEL.pending, tone: 'gold' },
  approved: { label: PO_LABEL.approved, tone: 'plum' },
  loading: { label: PO_LABEL.loading, tone: 'warn' },
  shipped: { label: PO_LABEL.shipped, tone: 'info' },
  received: { label: PO_LABEL.received, tone: 'ok' },
  closed: { label: PO_LABEL.closed, tone: 'neutral' },
};
const totalUsd = (p: PurchaseOrder) => p.lines.reduce((s, l) => s + l.qty * l.priceUsd, 0);
const TRUCK_KG = 24000,
  TRUCK_CBM = 76;

function NewPO({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    pm = productMap(db);
  const goods = db.suppliers.filter(s => s.kind === 'goods');
  const [cover, setCover] = useState<number | ''>(45);
  const stock = stockByProduct(db),
    vel = velocity(db);
  const onWay = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of db.shipments)
      if (s.status !== 'delivered') for (const p of s.pallets) m.set(p.productId, (m.get(p.productId) ?? 0) + p.cartons);
    return m;
  }, [db]);
  const refill = (p: Product, c: number) => ({
    productId: p.id,
    qty: (Math.max(0, Math.ceil(((vel.get(p.id) ?? 0) * c - stock.get(p.id)!.sellable - (onWay.get(p.id) ?? 0)) / 10) * 10) ||
      '') as number | '',
    priceUsd: (p.costUsd || '') as number | '',
  });
  const suggest = (sid: string, c: number) => db.products.filter(p => sid && p.supplierId === sid).map(p => refill(p, c));
  // start from the supplier whose items need the biggest refill
  const need = (sid: string) => suggest(sid, 45).reduce((a, l) => a + Number(l.qty) * Number(l.priceUsd), 0);
  const [sup, setSup] = useState(() => [...goods].sort((a, b) => need(b.id) - need(a.id))[0]?.id ?? '');
  const [lines, setLines] = useState(() => suggest(sup, 45));
  const [note, setNote] = useState('');
  const [newSupplier, setNewSupplier] = useState(false);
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
  const save = (status: POStatus) => {
    const r = act('poAdd', {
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
      sub="الكميات المقترحة محسوبة من سرعة البيع والمتاح وما هو في الطريق"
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
          <div className="flex gap-1.5">
            <Select value={sup} onChange={e => choose(e.target.value)}>
              {!sup && <option value="">اختر المورد...</option>}
              {goods.map(g => (
                <option key={g.id} value={g.id}>
                  {[g.name, g.city].filter(Boolean).join(' - ')}
                </option>
              ))}
            </Select>
            <IconButton
              type="button"
              label="مورد جديد"
              className="!h-9 !w-9 shrink-0 border border-line-2"
              onClick={() => setNewSupplier(true)}
            >
              <Plus className="h-4 w-4" />
            </IconButton>
          </div>
        </Field>
        <Field label="تغطية (أيام)">
          <NumberInput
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
                  </td>
                  <td className="px-3 tabular-nums">{num(stock.get(p.id)!.sellable)}</td>
                  <td className="px-3 tabular-nums text-ink-3">{num(onWay.get(p.id) ?? 0)}</td>
                  <td className="px-3 tabular-nums text-ink-3">{(vel.get(p.id) ?? 0).toFixed(1)}</td>
                  <td className="w-24 px-1">
                    <NumberInput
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
              <div key={t} className="rounded-xl bg-canvas p-3">
                <div className="flex justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <Truck className="h-3.5 w-3.5" />
                    {t}
                  </span>
                  <b className="tabular-nums">
                    {num(v)} / {num(max)} {u}
                  </b>
                </div>
                <Progress className="mt-2 !bg-white" value={v / max} tone={v > max ? 'bad' : v / max > 0.8 ? 'ok' : 'warn'} />
                <div className="mt-1 text-2xs text-ink-3">
                  {v > max
                    ? `يحتاج ${Math.ceil(v / max)} شاحنات`
                    : v / max < 0.8
                      ? `باقي ${Math.round((1 - v / max) * 100)}% فارغة، يمكن دمج مورد آخر`
                      : 'شاحنة ممتلئة بشكل جيد'}
                </div>
              </div>
            ),
        )}
      </div>
      {newSupplier && <SupplierForm onClose={() => setNewSupplier(false)} onSaved={choose} />}
    </Modal>
  );
}

export default function PurchaseOrders() {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    pm = productMap(db),
    sm = supplierMap(db),
    own = db.mode === 'company';
  const [sp, setSp] = useSearchParams();
  const [f, setF] = useState<'all' | 'open' | 'pending' | 'received'>('all');
  const [openId, setOpen] = useState<string | null>(null);
  const isOpen = (p: PurchaseOrder) => !['received', 'closed'].includes(p.status);
  const rows = db.pos.filter(p => f === 'all' || (f === 'open' ? isOpen(p) : p.status === f));
  const po = db.pos.find(p => p.id === openId);
  const cols: Column<PurchaseOrder>[] = [
    { key: 'id', header: 'الأمر', cell: p => <span className="num font-semibold">{p.id}</span>, sort: p => p.id },
    {
      key: 's',
      header: 'المورد',
      cell: p => (
        <div>
          <div className="font-medium">{sm.get(p.supplierId)?.name}</div>
          <div className="text-2xs text-ink-3">{sm.get(p.supplierId)?.city}</div>
        </div>
      ),
      sort: p => sm.get(p.supplierId)?.name ?? '',
    },
    { key: 'd', header: 'التاريخ', cell: p => fmtDate(p.date), sort: p => p.date },
    { key: 'e', header: 'الوصول المتوقع', cell: p => fmtDate(p.expectedDate), hideSm: true },
    { key: 'l', header: 'الأصناف', align: 'center', cell: p => p.lines.length },
    { key: 'q', header: 'كراتين', align: 'end', cell: p => num(p.lines.reduce((s, l) => s + l.qty, 0)) },
    { key: 'u', header: 'القيمة $', align: 'end', cell: p => <b>{money0(totalUsd(p))}</b>, sort: totalUsd },
    {
      key: 'sh',
      header: 'الشحنة',
      cell: p =>
        p.shipmentId ? (
          <button
            className="num text-xs text-plum-700 hover:underline"
            onClick={e => {
              e.stopPropagation();
              nav(`/shipments/${p.shipmentId}`);
            }}
          >
            {p.shipmentId}
          </button>
        ) : (
          '—'
        ),
    },
    {
      key: 'st',
      header: 'الحالة',
      cell: p => (
        <Badge tone={PO_STATUS[p.status].tone} dot>
          {PO_STATUS[p.status].label}
        </Badge>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'أوامر الشراء']}
        title="أوامر الشراء"
        sub="الطلب من المصانع السورية بالدولار، والاعتماد، والربط بالشحنة"
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setSp({ new: '1' })}>
            أمر شراء
          </Button>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Stat label="أوامر مفتوحة" value={db.pos.filter(isOpen).length} />
        <Stat label="بانتظار الاعتماد" value={db.pos.filter(p => p.status === 'pending').length} />
        <Stat label="قيمة المفتوح" value={compact(db.pos.filter(isOpen).reduce((s, p) => s + totalUsd(p), 0))} unit="دولار" />
        <Stat
          label="مشتريات مستلمة"
          value={compact(db.pos.filter(p => p.status === 'received').reduce((s, p) => s + totalUsd(p), 0))}
          unit="دولار"
        />
      </Card>
      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <DataTable
          rows={rows}
          columns={cols}
          empty="لا توجد أوامر شراء هنا"
          rowKey={p => p.id}
          onRow={p => setOpen(p.id)}
          search={p => `${p.id} ${sm.get(p.supplierId)?.name} ${p.shipmentId}`}
          toolbar={
            <Segmented
              size="sm"
              value={f}
              onChange={setF}
              items={[
                { value: 'all', label: 'الكل' },
                { value: 'open', label: 'مفتوحة' },
                { value: 'pending', label: 'بانتظار الاعتماد' },
                { value: 'received', label: 'مستلمة' },
              ]}
            />
          }
        />
        <ModuleSuggestions module="purchasing" />
      </div>
      {sp.get('new') && <NewPO onClose={() => setSp({})} />}
      {po && (
        <Drawer
          open
          onClose={() => setOpen(null)}
          width={620}
          title={<span className="num">{po.id}</span>}
          sub={sm.get(po.supplierId)?.name}
          footer={
            <>
              <Button size="sm" icon={<Printer className="h-3.5 w-3.5" />} onClick={printPage}>
                طباعة
              </Button>
              <div className="flex-1" />
              {po.status === 'draft' && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Send className="h-3.5 w-3.5" />}
                  onClick={() => act('poStatus', { id: po.id, status: 'pending' })}
                >
                  إرسال للاعتماد
                </Button>
              )}
              {po.status === 'pending' && (
                <>
                  <Button size="sm" variant="danger" onClick={() => act('poStatus', { id: po.id, status: 'draft' })}>
                    إرجاع
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Check className="h-3.5 w-3.5" />}
                    onClick={() => act('poStatus', { id: po.id, status: 'approved' })}
                  >
                    اعتماد
                  </Button>
                </>
              )}
              {po.status === 'approved' && (
                <Button
                  size="sm"
                  variant={own ? 'outline' : 'primary'}
                  icon={<Truck className="h-3.5 w-3.5" />}
                  onClick={() => act('poStatus', { id: po.id, status: 'loading' })}
                >
                  بدء التحميل
                </Button>
              )}
              {/* The demo's trucks arrive as shipments; a company writes in what came off the truck */}
              {own && ['approved', 'loading'].includes(po.status) && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<PackagePlus className="h-3.5 w-3.5" />}
                  onClick={() => nav(`/inventory/receive?po=${po.id}`)}
                >
                  استلام البضاعة
                </Button>
              )}
            </>
          }
        >
          <div className="print-sheet">
            <div className="flex items-start justify-between">
              <Logo />
              <div className="text-left">
                <div className="text-lg font-semibold">أمر شراء</div>
                <div className="num text-xs text-ink-3">Purchase Order {po.id}</div>
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between">
              <Badge tone={PO_STATUS[po.status].tone} dot>
                {PO_STATUS[po.status].label}
              </Badge>
              {po.notes && (
                <span className="flex items-center gap-1 text-xs text-ai">
                  <Sparkles className="h-3.5 w-3.5" />
                  {po.notes}
                </span>
              )}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-6">
              <KV k="التاريخ" v={fmtDate(po.date)} />
              <KV k="الوصول المتوقع" v={fmtDate(po.expectedDate)} />
              <KV k="شرط التسليم" v={po.incoterm} />
              <KV k="الدفع" v={po.paymentTerms || '—'} />
              <KV k="سعر الصرف" v={money(po.rate)} />
              <KV k="اعتمده" v={po.approvedBy ?? '—'} />
            </div>
            <table className="mt-4 w-full text-sm">
              <thead className="text-2xs text-ink-3">
                <tr className="border-b border-line">
                  <th className="py-2 text-right font-medium">الصنف</th>
                  <th className="text-left font-medium">كراتين</th>
                  <th className="text-left font-medium">السعر $</th>
                  <th className="text-left font-medium">الإجمالي $</th>
                </tr>
              </thead>
              <tbody>
                {po.lines.map(l => (
                  <tr key={l.productId} className="border-b border-line">
                    <td className="py-2">
                      <ProductCell p={pm.get(l.productId)!} size={28} />
                    </td>
                    <td className="text-left tabular-nums">{num(l.qty)}</td>
                    <td className="text-left tabular-nums">{money(l.priceUsd)}</td>
                    <td className="text-left font-medium tabular-nums">{money(l.qty * l.priceUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 rounded-xl bg-canvas p-3">
              <div className="flex justify-between text-base font-semibold">
                <span>الإجمالي</span>
                <span className="tabular-nums">{money(totalUsd(po))} دولار</span>
              </div>
              <div className="mt-1 text-xs text-ink-3">{tafqit(totalUsd(po), 'USD')}</div>
              <div className="mt-1 text-xs text-ink-3">يعادل {money(totalUsd(po) * po.rate)} ر.س</div>
            </div>
          </div>
        </Drawer>
      )}
    </div>
  );
}
