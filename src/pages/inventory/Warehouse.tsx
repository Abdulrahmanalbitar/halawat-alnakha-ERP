import { useState } from 'react';
import { MoveRight, Thermometer } from 'lucide-react';
import type { Batch } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  Field,
  IconButton,
  Modal,
  PageHeader,
  Progress,
  Segmented,
  Select,
  Stat,
} from '../../components/ui';
import { BatchBadge, ProductCell } from '../../components/common';
import { arCartons, arCount } from '../../lib/ar';
import { expiryInfo, productMap, type ExpiryBucket } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money0, num, pct } from '../../lib/format';
import { BatchDrawer } from './BatchDrawer';
import { BIN_CAP, binMap } from './shared';

const LETTERS = ['A', 'B', 'C', 'D'];
/** What the demo company keeps in each zone, with the reading of its thermometer. */
const DEMO_ZONES = [
  { id: 'A', name: 'المنطقة A', use: 'سكاكر ومصاصات', temp: 19.2 },
  { id: 'B', name: 'المنطقة B', use: 'شوكولا وويفر (مكيّفة)', temp: 17.4 },
  { id: 'C', name: 'المنطقة C', use: 'جيلي ومارشميلو وعلكة', temp: 18.8 },
  { id: 'D', name: 'المنطقة D', use: 'بسكويت وحلويات شامية', temp: 19.6 },
];
const EXP: Record<ExpiryBucket, string> = { expired: '#8E1F1F', d30: '#C83A3A', d60: '#D98A1C', d90: '#E8BE6E', ok: '#7FBFA0' };
const FILL = ['#EFE6EE', '#D9BFD5', '#B98BB1', '#8E4F84', '#5A2652'];

export default function Warehouse() {
  const db = useDB(),
    may = useMay(),
    pm = productMap(db);
  const [mode, setMode] = useState<'expiry' | 'fill'>('expiry');
  const [bin, setBin] = useState<string | null>(null);
  const [openId, setOpen] = useState<string | null>(null),
    [move, setMove] = useState<Batch | null>(null);
  const bins = binMap(db);
  const total = db.batches.reduce((s, b) => s + b.qty, 0),
    used = bins.size,
    all = 4 * 12 * 4;
  const cur = bin ? (bins.get(bin) ?? []) : [];
  const open = db.batches.find(b => b.id === openId);
  const wh = db.warehouses[0],
    // A company has no thermometers connected and has not said what it keeps where
    zones = db.mode === 'demo' ? DEMO_ZONES : LETTERS.map(id => ({ id, name: `المنطقة ${id}`, use: '', temp: undefined }));
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'المستودع']}
        title="خريطة المستودع"
        sub={[wh.name, wh.areaM2 > 0 && `${num(wh.areaM2)} م²`, 'كل مربع موقع طبلية'].filter(Boolean).join(' · ')}
        actions={
          <Segmented
            value={mode}
            onChange={setMode}
            items={[
              { value: 'expiry', label: 'حسب الصلاحية' },
              { value: 'fill', label: 'حسب الامتلاء' },
            ]}
          />
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Stat label="مواقع مشغولة" value={`${used} / ${all}`} hint={pct(used / all, 0)} />
        <Stat label="كراتين" value={num(total)} />
        {db.mode === 'demo' ? (
          <Stat label="أعلى منطقة حرارة" value="19.6°" hint="الحد المسموح 22°" />
        ) : (
          <Stat label="دفعات في المستودع" value={num(db.batches.filter(b => b.qty > 0).length)} />
        )}
        <Stat label="فروع ومستودعات" value={db.warehouses.length} hint={db.warehouses.map(w => w.city).join('، ')} />
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {zones.map(z => {
              const zb = [...bins].filter(([k]) => k.startsWith(z.id));
              const q = zb.reduce((s, [, b]) => s + b.reduce((a, x) => a + x.qty, 0), 0);
              return (
                <Card key={z.id}>
                  <CardHeader
                    title={
                      <span className="flex items-center gap-2">
                        {z.name}
                        {z.use && <Badge>{z.use}</Badge>}
                      </span>
                    }
                    sub={`${arCartons(q)} في ${arCount(zb.length, ['موقع واحد', 'موقعين', 'مواقع', 'موقعاً'])}`}
                    actions={
                      z.temp !== undefined && (
                        <Badge tone="info">
                          <Thermometer className="h-3 w-3" />
                          {z.temp}°
                        </Badge>
                      )
                    }
                  />
                  <div className="overflow-x-auto">
                    <div className="min-w-[380px] space-y-1" dir="ltr">
                      {[4, 3, 2, 1].map(l => (
                        <div key={l} className="flex items-center gap-1">
                          <span className="w-5 text-[9px] text-ink-4">L{l}</span>
                          {Array.from({ length: 12 }).map((_, r) => {
                            const k = `${z.id}-${String(r + 1).padStart(2, '0')}-${l}`,
                              b = bins.get(k);
                            const qty = b?.reduce((s, x) => s + x.qty, 0) ?? 0;
                            const worst = b ? [...b].sort((x, y) => x.b.expiryDate.localeCompare(y.b.expiryDate))[0].b : null;
                            const bg = !worst
                              ? undefined
                              : mode === 'expiry'
                                ? EXP[expiryInfo(worst).bucket]
                                : FILL[Math.min(4, Math.floor((qty / BIN_CAP) * 5))];
                            return (
                              <button
                                key={k}
                                title={`${k}${qty ? ` · ${arCartons(qty)}` : ' · فارغ'}`}
                                onClick={() => setBin(k)}
                                className={cn(
                                  'h-8 flex-1 rounded-md transition-all',
                                  worst ? 'hover:opacity-80' : 'border border-dashed border-line-2 bg-white',
                                  bin === k && 'ring-2 ring-ink ring-offset-1',
                                )}
                                style={{ background: bg }}
                              />
                            );
                          })}
                        </div>
                      ))}
                      <div className="flex gap-1">
                        <span className="w-5" />
                        {Array.from({ length: 12 }).map((_, i) => (
                          <span key={i} className="flex-1 text-center text-[9px] text-ink-4">
                            {i + 1}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <Progress className="mt-3" value={zb.length / 48} height={4} />
                </Card>
              );
            })}
          </div>
          <Card className="flex flex-wrap items-center gap-4 !py-3 text-2xs text-ink-2">
            {mode === 'expiry'
              ? (
                  [
                    ['منتهية', 'expired'],
                    ['أقل من 30 يوماً', 'd30'],
                    ['31 - 60', 'd60'],
                    ['61 - 90', 'd90'],
                    ['سليمة', 'ok'],
                  ] as const
                ).map(([l, k]) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded" style={{ background: EXP[k] }} />
                    {l}
                  </span>
                ))
              : ['فارغ تقريباً', '', '', '', 'ممتلئ'].map((l, i) => (
                  <span key={i} className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded" style={{ background: FILL[i] }} />
                    {l}
                  </span>
                ))}
            <span className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded border border-dashed border-line-2" />
              موقع فارغ
            </span>
          </Card>
        </div>
        <Card className="self-start">
          <CardHeader
            title={
              bin ? (
                <>
                  الموقع <span className="num">{bin}</span>
                </>
              ) : (
                'اختر موقعاً'
              )
            }
            sub={
              bin ? `${arCartons(cur.reduce((s, b) => s + b.qty, 0))} من ${BIN_CAP}` : 'اضغط أي مربع لترى الدفعات الموجودة فيه'
            }
          />
          {bin && !cur.length && <div className="py-6 text-center text-xs text-ink-3">الموقع فارغ وجاهز للتخزين</div>}
          <div className="space-y-2">
            {cur.map(({ b, qty }) => (
              <div key={b.id} className="relative">
                <IconButton
                  op="batchMove"
                  label="نقل لموقع آخر"
                  className="absolute end-2 top-2 z-10 !h-7 !w-7"
                  onClick={() => setMove(b)}
                >
                  <MoveRight className="h-3.5 w-3.5 -scale-x-100" />
                </IconButton>
                <button
                  onClick={() => setOpen(b.id)}
                  className="w-full rounded-xl border border-line p-3 text-right hover:bg-canvas/60"
                >
                  <ProductCell p={pm.get(b.productId)!} sub={<span className="num">{b.lot}</span>} />
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span>
                      ينتهي <b>{fmtDate(b.expiryDate)}</b>
                    </span>
                    <BatchBadge b={b} />
                  </div>
                  <div className="mt-1 flex justify-between text-2xs text-ink-3">
                    <span>{arCartons(qty)} في هذا الموقع</span>
                    {may('cost') && <span>{money0(qty * b.unitCost)} ر.س</span>}
                  </div>
                </button>
              </div>
            ))}
          </div>
        </Card>
      </div>
      {open && <BatchDrawer batch={open} onClose={() => setOpen(null)} />}
      {move && (
        <MoveModal
          b={move}
          onClose={() => setMove(null)}
          onDone={to => {
            setMove(null);
            setBin(to);
          }}
        />
      )}
    </div>
  );
}

/** Changes the shelf of a batch, for goods that were put somewhere else than the system suggested. */
function MoveModal({ b, onClose, onDone }: { b: Batch; onClose: () => void; onDone: (to: string) => void }) {
  const db = useDB(),
    act = useAct(),
    [zone0, rack0, level0] = b.location.split('-');
  const [zone, setZone] = useState(zone0),
    [rack, setRack] = useState(rack0),
    [level, setLevel] = useState(level0);
  const to = `${zone}-${rack}-${level}`,
    there = (binMap(db).get(to) ?? []).filter(x => x.b.id !== b.id).reduce((s, x) => s + x.qty, 0);
  return (
    <Modal
      open
      onClose={onClose}
      width={420}
      title="نقل لموقع آخر"
      sub={
        <>
          {productMap(db).get(b.productId)!.name} · <span className="num">{b.lot}</span>
        </>
      }
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={to === b.location}
            onClick={async () => (await act('batchMove', { id: b.id, location: to })).ok && onDone(to)}
          >
            نقل إلى {to}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3">
        <Field label="المنطقة">
          <Select value={zone} onChange={e => setZone(e.target.value)}>
            {LETTERS.map(x => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="الرف">
          <Select value={rack} onChange={e => setRack(e.target.value)}>
            {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map(x => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="الطابق">
          <Select value={level} onChange={e => setLevel(e.target.value)}>
            {['1', '2', '3', '4'].map(x => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="mt-3 rounded-xl bg-canvas p-3 text-xs text-ink-2">
        {there ? `في هذا الموقع ${arCartons(there)} من ${BIN_CAP}، وما يزيد عن السعة يظهر في المواقع التالية` : 'الموقع فارغ'}
      </div>
    </Modal>
  );
}
