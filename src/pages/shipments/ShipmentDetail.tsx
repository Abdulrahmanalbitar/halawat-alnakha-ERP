import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, MapPin, PackageCheck, Pencil, Play, Printer, Share2, Thermometer, Trash2, Truck, Undo2 } from 'lucide-react';
import type { ShipDoc, Shipment } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Badge, Button, Card, CardHeader, Empty, IconButton } from '../../components/ui';
import { ReasonModal, SendText } from '../../components/common';
import { AreaChart } from '../../components/charts';
import { RegionMap } from '../../components/map/RegionMap';
import { ModuleSuggestions } from '../../components/ai';
import type { ColorMode, PalletVis } from '../../components/truck/Truck3D';
import { arCartons } from '../../lib/ar';
import { fmtDateShort } from '../../lib/dates';
import { num, pct } from '../../lib/format';
import { arrival, supplierMap } from '../../lib/selectors';
import { shipChecks } from '../../lib/shipAdvice';
import { formOf, toDraft } from '../../lib/shipForm';
import {
  TRUCK_KG,
  arPallets,
  arrivesIn,
  destination,
  firstExpiry,
  isLoading,
  shipText,
  truckOf,
  whereIs,
} from '../../lib/shipments';
import { CostDialog } from './CostDialog';
import { LeaveDialog } from './LeaveDialog';
import { CountCard, LoadCard } from './LoadCard';
import { MoveDialog } from './MoveDialog';
import { PackingList } from './PackingList';
import { CostsCard, DiaryCard, DriverRow, PapersCard, TripCard } from './SideCards';
import { PaperDialog, TruckDialog } from './SmallDialogs';
import { TruckView } from './TruckView';
import { Checks, SHIP_STATUS, StageBar, mapTruck, palletVis } from './shared';

export default function ShipmentDetail() {
  const { id } = useParams(),
    db = useDB(),
    nav = useNavigate(),
    s = db.shipments.find(x => x.id === id);
  if (!s)
    return (
      <Empty
        title="الشحنة غير موجودة"
        sub="قد تكون حُذفت قبل انطلاقها"
        action={<Button onClick={() => nav('/shipments/list')}>كل الشحنات</Button>}
      />
    );
  return <File key={s.id} s={s} />;
}

type Dialog =
  | { is: 'leave' | 'move' | 'share' | 'truck' | 'print' | 'recall' | 'drop' }
  | { is: 'paper'; doc?: ShipDoc }
  | { is: 'cost'; cost?: string }
  | { is: 'costDrop'; billId: string };

/** Everything about one shipment, from the factory to the shelves. */
function File({ s }: { s: Shipment }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    [dialog, setDialog] = useState<Dialog | null>(null),
    [open, setOpen] = useState(false),
    [mode, setMode] = useState<ColorMode>('expiry'),
    [pallet, setPallet] = useState<PalletVis>();
  const pallets = useMemo(() => palletVis(db, s.pallets), [db, s.pallets]),
    checks = useMemo(() => shipChecks(db, s), [db, s]),
    close = () => setDialog(null),
    status = SHIP_STATUS[s.status],
    loading = isLoading(s),
    done = s.status === 'delivered',
    edit = () => nav(`/shipments/${s.id}/edit`),
    first = firstExpiry(s),
    // Past the Saudi border the next thing to do is to count the goods in
    near = !loading && !done && s.cur >= s.stages.findIndex(x => x.key === 'haditha'),
    show = (p: PalletVis) => {
      setPallet(p);
      setOpen(true);
    };
  const figures: [string, string, string][] = [
    done ? ['استُلمت', fmtDateShort(s.deliveredDate), `المخطط ${fmtDateShort(s.eta)}`] : ['موعد الوصول', ...arrival(s)],
    ['الحمولة', arPallets(s.pallets.length), arCartons(s.cartons)],
    ['الوزن', `${num(s.weightKg)} كغ`, `${pct(s.weightKg / TRUCK_KG, 0)} من السعة`],
    first ? ['أقرب انتهاء', fmtDateShort(first), first.slice(0, 4)] : ['أقرب انتهاء', '—', 'لم يُكتب بعد'],
    ...(s.feed && s.reeferSet !== undefined
      ? [['الحرارة', `${s.feed.temps.at(-1)}°م`, `المضبوط ${s.reeferSet}°م`] as [string, string, string]]
      : []),
  ];
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconButton label="رجوع" onClick={() => nav('/shipments/list')}>
            <ArrowRight className="h-4 w-4" />
          </IconButton>
          <div className="min-w-0">
            <div className="truncate text-2xs text-ink-3">الشحنات / {supplierMap(db).get(s.supplierId)?.name}</div>
            <h1 className="text-[22px] font-semibold tracking-tight">
              الشحنة <span className="num">{s.id}</span>
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.status === 'planned' && (
            <Button
              op="shipmentSave"
              variant="primary"
              icon={<Play className="h-4 w-4" />}
              onClick={() => act('shipmentSave', { shipment: toDraft(db, { ...formOf(s), status: 'loading' }) })}
            >
              بدء التحميل
            </Button>
          )}
          {loading && (
            <>
              <Button
                op="shipmentLeave"
                variant={s.status === 'loading' ? 'primary' : 'outline'}
                icon={<Truck className="h-4 w-4" />}
                onClick={() => setDialog({ is: 'leave' })}
              >
                انطلقت الشاحنة
              </Button>
              <Button op="shipmentSave" icon={<Pencil className="h-4 w-4" />} onClick={edit}>
                تعديل
              </Button>
            </>
          )}
          {!loading && !done && (
            <>
              <Button
                op="shipmentMove"
                variant={near ? 'outline' : 'primary'}
                icon={<MapPin className="h-4 w-4" />}
                onClick={() => setDialog({ is: 'move' })}
              >
                تحديث المكان
              </Button>
              <Button
                op="receiveShipment"
                variant={near ? 'primary' : 'outline'}
                icon={<PackageCheck className="h-4 w-4" />}
                onClick={() => nav(`/shipments/${s.id}/receive`)}
              >
                استلام في المستودع
              </Button>
            </>
          )}
          <Button icon={<Printer className="h-4 w-4" />} onClick={() => setDialog({ is: 'print' })}>
            قائمة التعبئة
          </Button>
          <Button icon={<Share2 className="h-4 w-4" />} onClick={() => setDialog({ is: 'share' })}>
            إرسال
          </Button>
          {loading && (
            <Button
              op="shipmentDrop"
              variant="danger"
              icon={<Trash2 className="h-4 w-4" />}
              onClick={() => setDialog({ is: 'drop' })}
            >
              حذف
            </Button>
          )}
          {!loading && !done && (
            <Button
              op="shipmentRecall"
              variant="ghost"
              icon={<Undo2 className="h-4 w-4" />}
              onClick={() => setDialog({ is: 'recall' })}
            >
              تراجع عن الانطلاق
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card className="overflow-hidden bg-gradient-to-b from-white to-canvas/60">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={status.tone} dot>
                    {status.label}
                  </Badge>
                  {!done && !loading && <span className="text-xs text-ink-3">{arrivesIn(s)}</span>}
                </div>
                <div className="mt-2 text-xl font-semibold">
                  {s.origin} ← {destination(s)}
                </div>
                <div className="mt-2">
                  <DriverRow t={truckOf(s)} />
                </div>
              </div>
              <Figures list={figures} />
            </div>
            <TruckView s={s} pallets={pallets} mode={mode} open={open} onOpen={setOpen} pallet={pallet} onPallet={setPallet} />
            <StageBar s={s} />
          </Card>
          <CountCard s={s} />
          <LoadCard s={s} pallets={pallets} mode={mode} onMode={setMode} pallet={pallet} onPallet={show} />
          <div className={s.feed ? 'grid grid-cols-1 gap-4 lg:grid-cols-2' : ''}>
            {s.feed && (
              <Card>
                <CardHeader
                  icon={<Thermometer className="h-4 w-4" />}
                  title="حرارة المقطورة آخر 24 ساعة"
                  sub={`النطاق المسموح 16° إلى 19°، المضبوط ${s.reeferSet}°`}
                />
                <AreaChart
                  height={170}
                  format={v => `${v.toFixed(0)}°`}
                  labels={s.feed.temps.map((_, i) => `${String(i).padStart(2, '0')}:00`)}
                  series={[
                    { name: 'الحرارة', values: s.feed.temps },
                    { name: 'الحد الأعلى', values: s.feed.temps.map(() => 19), dashed: true },
                  ]}
                />
              </Card>
            )}
            <Card>
              <CardHeader
                icon={<Truck className="h-4 w-4" />}
                title="المكان على الطريق"
                sub={s.feed ? whereIs(s) : `${whereIs(s)}، كما كُتب آخر مرة`}
                actions={
                  !done && (
                    <Button size="sm" onClick={() => nav(`/shipments?s=${s.id}`)}>
                      الخريطة الكاملة
                    </Button>
                  )
                }
              />
              <RegionMap height={s.feed ? 180 : 260} trucks={[mapTruck(s)]} />
            </Card>
          </div>
        </div>

        <div className="min-w-0 space-y-4">
          {(checks.length > 0 || !done) && (
            <Checks
              list={checks}
              fine="لا شيء ينتظر على هذه الشحنة"
              actions={{
                leave: { op: 'shipmentLeave', label: 'تسجيل الانطلاق', run: () => setDialog({ is: 'leave' }) },
                unpriced: { op: 'shipmentSave', label: 'كتابة الأسعار', run: edit },
                ...(loading
                  ? {
                      undated: { op: 'shipmentSave', label: 'كتابة التواريخ', run: edit },
                      short: { op: 'shipmentSave', label: 'تعديل الحمولة', run: edit },
                    }
                  : {}),
                driver: loading
                  ? { op: 'shipmentSave', label: 'كتابة بيانات السائق', run: edit }
                  : { op: 'shipmentMove', label: 'كتابة بيانات السائق', run: () => setDialog({ is: 'truck' }) },
                held: { op: 'shipmentMove', label: 'تحديث المكان أو الموعد', run: () => setDialog({ is: 'move' }) },
                late: { op: 'shipmentMove', label: 'تحديث المكان والموعد', run: () => setDialog({ is: 'move' }) },
                quiet: { op: 'shipmentMove', label: 'كتابة المكان', run: () => setDialog({ is: 'move' }) },
                declare: {
                  op: 'shipmentDoc',
                  label: 'كتابة رقم البيان',
                  run: () => setDialog({ is: 'paper', doc: s.docs.find(d => d.key === 'customs') }),
                },
                costs: { op: 'shipmentCost', label: 'إضافة مصروف', run: () => setDialog({ is: 'cost' }) },
              }}
            />
          )}
          {s.risk && s.risk !== 'low' && <ModuleSuggestions module="shipments" />}
          {may('cost') && (
            <CostsCard
              s={s}
              onAdd={cost => setDialog({ is: 'cost', cost })}
              onDrop={billId => setDialog({ is: 'costDrop', billId })}
            />
          )}
          <PapersCard s={s} onOpen={doc => setDialog({ is: 'paper', doc })} />
          <TripCard s={s} onEdit={done ? undefined : loading ? edit : () => setDialog({ is: 'truck' })} />
          <DiaryCard s={s} />
        </div>
      </div>

      {dialog?.is === 'leave' && <LeaveDialog s={s} onClose={close} />}
      {dialog?.is === 'move' && <MoveDialog s={s} onClose={close} />}
      {dialog?.is === 'share' && (
        <SendText title="إرسال حالة الشحنة" sub="للشريك أو المستودع أو المخلص الجمركي" text={shipText(db, s)} onClose={close} />
      )}
      {dialog?.is === 'truck' && <TruckDialog s={s} onClose={close} />}
      {dialog?.is === 'print' && <PackingList s={s} onClose={close} />}
      {dialog?.is === 'paper' && <PaperDialog s={s} doc={dialog.doc} onClose={close} />}
      {dialog?.is === 'cost' && <CostDialog s={s} cost={dialog.cost} onClose={close} />}
      {dialog?.is === 'costDrop' && (
        <ReasonModal
          title={`استبعاد ${s.costs
            .filter(c => c.billId === dialog.billId)
            .map(c => c.label)
            .join('، ')}`}
          sub="تُلغى فاتورته بقيد عكسي، ولا يبقى في تكلفة البضاعة"
          reasons={['خطأ في المبلغ', 'مسجل مرتين', 'يخص شحنة أخرى']}
          yes="استبعاد"
          onYes={reason => act('shipmentCostDrop', { id: s.id, billId: dialog.billId, reason })}
          onClose={close}
        />
      )}
      {dialog?.is === 'recall' && (
        <ReasonModal
          title={`التراجع عن انطلاق ${s.id}`}
          sub="ترجع الشحنة إلى التحميل، وتُلغى فاتورة البضاعة بقيد عكسي. بعد التصحيح سجّل الانطلاق من جديد"
          reasons={['خطأ في الحمولة', 'خطأ في الأسعار', 'لم تنطلق الشاحنة بعد']}
          yes="تراجع"
          onYes={reason => act('shipmentRecall', { id: s.id, reason })}
          onClose={close}
        />
      )}
      {dialog?.is === 'drop' && <Drop s={s} onClose={close} />}
    </div>
  );
}

function Figures({ list }: { list: [string, ReactNode, ReactNode][] }) {
  return (
    <div className="flex flex-wrap gap-x-7 gap-y-3 max-sm:grid max-sm:w-full max-sm:grid-cols-2">
      {list.map(([label, big, small]) => (
        <div key={label}>
          <div className="text-2xs text-ink-3">{label}</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums">{big}</div>
          <div className="text-2xs tabular-nums text-ink-3">{small}</div>
        </div>
      ))}
    </div>
  );
}

function Drop({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const act = useAct(),
    nav = useNavigate();
  return (
    <ReasonModal
      title={`حذف الشحنة ${s.id}`}
      sub="تُحذف قبل انطلاقها، وأوامر الشراء التي عليها ترجع معتمدة"
      reasons={['أُلغي الطلب', 'مسجلة مرتين', 'خطأ في الإدخال']}
      yes="حذف"
      onYes={async () => (await act('shipmentDrop', { id: s.id })).ok && nav('/shipments/list', { replace: true })}
      onClose={onClose}
    />
  );
}
