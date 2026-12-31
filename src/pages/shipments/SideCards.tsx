import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, Check, Clock, Minus, Pencil, Phone, Plus } from 'lucide-react';
import type { ShipDoc, Shipment, Truck } from '../../data/types';
import { landedCost } from '../../data/engine';
import { useAct, useDB, useMay } from '../../data/store';
import { Avatar, Badge, Button, Card, CardHeader, IconButton, KV, LinkButton, cn, initials, PageLink } from '../../components/ui';
import { fmtDate } from '../../lib/dates';
import { money, money0, pct } from '../../lib/format';
import { supplierMap } from '../../lib/selectors';
import {
  COSTS,
  PAPER_STATE,
  destination,
  driverName,
  fmtAt,
  isLoading,
  lastNews,
  paperState,
  papersDone,
  truckOf,
  usualCosts,
} from '../../lib/shipments';

/** The driver with his plate, and a tap to call him. */
export function DriverRow({ t, sub, size = 30 }: { t: Truck; sub?: ReactNode; size?: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <Avatar text={t.driver ? initials(t.driver) : '؟'} color={t.driver ? undefined : '#9A93A1'} size={size} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{driverName(t)}</div>
        <div className="truncate text-2xs text-ink-3">
          {sub ?? ([t.plate, t.trailer].filter(Boolean).join(' · ') || 'بدون رقم لوحة')}
        </div>
      </div>
      {t.phone && (
        <LinkButton href={`tel:${t.phone.replace(/[^\d+]/g, '')}`} size="sm" icon={<Phone className="h-3.5 w-3.5" />}>
          اتصال
        </LinkButton>
      )}
    </div>
  );
}

/** Who carries the goods, on which orders, and under which seal. */
export function TripCard({ s, onEdit }: { s: Shipment; onEdit?: () => void }) {
  const db = useDB(),
    sm = supplierMap(db),
    now = truckOf(s),
    trucks: [string, Truck][] = s.truckSy
      ? [
          ['من المصنع إلى نصيب', s.truckSy],
          [`من نصيب إلى ${destination(s)}`, s.truckSa],
        ]
      : [[`من المصنع إلى ${destination(s)}`, s.truckSa]];
  return (
    <Card>
      <CardHeader
        title="الشاحنة والسائق"
        actions={
          onEdit && (
            <Button op="shipmentMove" size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit}>
              تعديل
            </Button>
          )
        }
      />
      <div className="space-y-3">
        {trucks.map(([where, t]) => (
          <div key={where}>
            <div className="mb-1 flex items-center gap-1.5 text-2xs text-ink-3">
              {where}
              {trucks.length > 1 && t === now && s.status !== 'delivered' && <Badge tone="plum">معها البضاعة</Badge>}
            </div>
            <DriverRow t={t} />
          </div>
        ))}
      </div>
      <div className="mt-3 border-t border-line pt-1.5">
        <KV k="المورد" v={sm.get(s.supplierId)?.name ?? '—'} />
        {s.poIds.length > 0 && (
          <KV
            k={s.poIds.length > 1 ? 'أوامر الشراء' : 'أمر الشراء'}
            v={
              <PageLink to="/purchasing/orders" className="num text-xs">
                {s.poIds.join('، ')}
              </PageLink>
            }
          />
        )}
        <KV k={isLoading(s) ? 'الانطلاق المخطط' : 'انطلقت'} v={fmtDate(s.departDate)} />
        {now.carrierId && <KV k="الناقل" v={sm.get(now.carrierId)?.name ?? '—'} />}
        {s.reeferSet !== undefined && <KV k="التبريد المطلوب" v={`${s.reeferSet} درجة`} />}
        {s.seal && <KV k="ختم الرصاص" v={<span className="num">{s.seal}</span>} />}
        {s.declarationNo && <KV k="البيان الجمركي" v={<span className="num">{s.declarationNo}</span>} />}
      </div>
      {s.note && <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">{s.note}</p>}
    </Card>
  );
}

const PAPER_BOX: Record<ShipDoc['status'], string> = {
  ok: 'border-ok bg-ok text-white',
  review: 'border-warn text-warn',
  missing: 'border-bad',
  pending: 'border-line-2',
  na: 'border-dashed border-line-2 text-ink-4',
};
/** The papers the truck needs. The box marks one as ready, and a press on its name writes its number and its date. */
export function PapersCard({ s, onOpen }: { s: Shipment; onOpen: (doc?: ShipDoc) => void }) {
  const act = useAct(),
    writes = useMay()('shipmentDoc'),
    { ok, all } = papersDone(s);
  return (
    <Card>
      <CardHeader
        title="المستندات"
        sub={
          ok === all ? 'كلها جاهزة' : `${ok} من ${all} جاهزة${writes ? '. ضع إشارة على الجاهز، واضغط على الاسم لكتابة رقمه' : ''}`
        }
        actions={
          <Button op="shipmentDoc" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => onOpen()}>
            مستند
          </Button>
        }
      />
      <div className="-mx-1 space-y-0.5">
        {s.docs.map(d => {
          const st = paperState(s, d),
            ready = st === 'ok';
          return (
            <div key={d.key} className="flex items-center rounded-lg text-sm hover:bg-canvas">
              <button
                type="button"
                role="checkbox"
                aria-checked={ready}
                aria-label={`${d.label} جاهز`}
                title={writes ? (ready ? 'إلغاء الجاهزية' : 'جاهز') : undefined}
                disabled={!writes}
                className="shrink-0 px-1.5 py-2"
                onClick={() => act('shipmentDoc', { id: s.id, doc: { ...d, status: ready ? 'pending' : 'ok' } })}
              >
                <span
                  className={cn('flex h-[18px] w-[18px] items-center justify-center rounded-md border-[1.5px]', PAPER_BOX[st])}
                >
                  {ready ? (
                    <Check className="h-3 w-3" strokeWidth={3} />
                  ) : st === 'review' ? (
                    <Clock className="h-2.5 w-2.5" strokeWidth={2.5} />
                  ) : st === 'na' ? (
                    <Minus className="h-2.5 w-2.5" strokeWidth={2.5} />
                  ) : null}
                </span>
              </button>
              <button
                type="button"
                disabled={!writes}
                onClick={() => onOpen(d)}
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pe-1 text-right"
              >
                <span className={cn('min-w-0 flex-1', st === 'na' && 'text-ink-4')}>
                  <span className="block truncate">{d.label}</span>
                  {d.ref && <span className="num block truncate text-2xs text-ink-3">{d.ref}</span>}
                </span>
                <Badge tone={PAPER_STATE[st].tone}>{PAPER_STATE[st].label}</Badge>
              </button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** What the goods cost at the factory and on the way, bill by bill. */
export function CostsCard({
  s,
  onAdd,
  onDrop,
}: {
  s: Shipment;
  onAdd: (cost?: string) => void;
  onDrop: (billId: string) => void;
}) {
  const db = useDB(),
    nav = useNavigate(),
    sm = supplierMap(db),
    lc = landedCost(db, s),
    bills = db.bills.filter(b => s.billIds?.includes(b.id)),
    missing = usualCosts(s);
  return (
    <Card>
      <CardHeader
        title="التكلفة الواصلة"
        sub={
          s.costs.length
            ? `المصاريف +${pct(lc.uplift)} فوق ثمن البضاعة`
            : 'أضف أجرة الشاحنة والجمارك لتعرف التكلفة الحقيقية للكرتونة'
        }
        actions={
          <Button op="shipmentCost" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => onAdd()}>
            مصروف
          </Button>
        }
      />
      <div className="divide-y divide-line text-sm">
        {bills.length ? (
          bills.map(b => (
            <Line
              key={b.id}
              label="ثمن البضاعة"
              sub={`${sm.get(b.supplierId)?.name}، ${money0(b.amountFx)} $${b.ref ? `، فاتورة ${b.ref}` : ''}`}
              amount={b.amount}
            />
          ))
        ) : (
          <Line
            label="ثمن البضاعة"
            sub={`${money0(s.goodsUsd)} $ × ${s.rate}${isLoading(s) ? '، تُسجَّل عند الانطلاق' : ''}`}
            amount={lc.goodsSar}
          />
        )}
        {s.costs.map((c, i) => (
          <Line
            // One invoice can carry several costs
            key={i}
            label={c.label}
            sub={(c.partyId && sm.get(c.partyId)?.name) || undefined}
            amount={c.currency === 'USD' ? c.amount * s.rate : c.amount}
            onDrop={c.billId ? () => onDrop(c.billId!) : undefined}
          />
        ))}
        {missing.map(k => (
          <div key={k} className="flex items-center justify-between gap-2 py-2">
            <span className="min-w-0">
              <span className="block truncate text-ink-3">{COSTS[k].label}</span>
              <span className="block text-2xs text-warn">لم تُسجَّل بعد</span>
            </span>
            <Button op="shipmentCost" size="sm" variant="soft" onClick={() => onAdd(k)}>
              تسجيل
            </Button>
          </div>
        ))}
      </div>
      <div className="mt-1 border-t border-line pt-1.5">
        <KV k={<b className="text-ink">الإجمالي</b>} v={<b>{money0(lc.total)} ر.س</b>} />
        <KV k="متوسط الكرتونة" v={s.cartons ? `${money(lc.total / s.cartons)} ر.س` : '—'} />
        {lc.importVat > 0 && <KV k="ضريبة استيراد تُسترد" v={`${money0(lc.importVat)} ر.س`} />}
      </div>
      <Button op="purchasing.view" size="sm" className="mt-2 w-full" onClick={() => nav(`/purchasing/landed-cost?s=${s.id}`)}>
        تكلفة كل صنف وهامش ربحه
      </Button>
    </Card>
  );
}
const Line = ({ label, sub, amount, onDrop }: { label: string; sub?: string; amount: number; onDrop?: () => void }) => (
  <div className="group flex items-center gap-2 py-2">
    <span className="min-w-0 flex-1">
      <span className="block truncate">{label}</span>
      {sub && <span className="block truncate text-2xs text-ink-3">{sub}</span>}
    </span>
    <b className="shrink-0 tabular-nums">{money0(amount)}</b>
    {onDrop && (
      <IconButton
        op="shipmentCostDrop"
        label={`استبعاد ${label}`}
        className="-me-2 !h-7 !w-7 text-ink-4 hover:text-bad"
        onClick={onDrop}
      >
        <Ban className="h-3.5 w-3.5" />
      </IconButton>
    )}
  </div>
);

const EVENT = { ok: 'bg-ok', info: 'bg-info', warn: 'bg-warn', bad: 'bg-bad', ai: 'bg-ai' };
/** Everything that was written about the trip, the latest first. */
export function DiaryCard({ s }: { s: Shipment }) {
  const first = lastNews(s),
    list = s.events.length
      ? s.events
      : s.stages.flatMap(x => (x.actual ? [{ time: x.actual, text: x.label, kind: 'ok' as const }] : [])),
    // News that is entered late still belongs to its own time
    sorted = list.map((e, i) => ({ e, i })).sort((a, b) => b.e.time.localeCompare(a.e.time) || b.i - a.i);
  if (!first) return null;
  return (
    <Card>
      <CardHeader title="سجل الشحنة" />
      <ol className="space-y-3">
        {sorted.map(({ e, i }) => (
          <li key={i} className="flex gap-2.5">
            <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', EVENT[e.kind])} />
            <div>
              <div className="text-sm leading-5">{e.text}</div>
              <div className="text-2xs tabular-nums text-ink-4">{fmtAt(e.time)}</div>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
