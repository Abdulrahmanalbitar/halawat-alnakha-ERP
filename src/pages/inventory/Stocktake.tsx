import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Plus, ScanBarcode } from 'lucide-react';
import type { Batch, Stocktake } from '../../data/types';
import { UNREAD, useAct, useDB, useMay, useStore } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  DataTable,
  Empty,
  Input,
  Modal,
  NumberInput,
  PageHeader,
  Progress,
  Stat,
} from '../../components/ui';
import { ExpiryCell, ProductCell } from '../../components/common';
import { batchMap, expiryInfo, productMap } from '../../lib/selectors';
import { fmtDate } from '../../lib/dates';
import { money, num } from '../../lib/format';
import { normalizeDigits } from '../../lib/num';
import { arBatches, arCartons } from '../../lib/ar';

export default function StocktakePage() {
  const db = useDB(),
    act = useAct();
  const [pick, setId] = useState(''),
    [start, setStart] = useState(false);
  const counts = db.stocktakes,
    st = counts.find(s => s.id === pick) ?? counts.find(s => s.status !== 'posted') ?? counts[counts.length - 1],
    goods = db.batches.some(b => b.qty > 0),
    add = (
      <Button
        op="stockStart"
        variant="primary"
        icon={<Plus className="h-4 w-4" />}
        disabled={!goods}
        onClick={() => setStart(true)}
      >
        جرد جديد
      </Button>
    );
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'الجرد']}
        title="الجرد"
        sub="عدّ المواقع ثم ترحيل الفروقات بقيد محاسبي"
        actions={st && add}
      />
      {st ? (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {counts
              .slice(-8)
              .reverse()
              .map(s => (
                <button
                  key={s.id}
                  onClick={() => setId(s.id)}
                  className={cn(
                    'rounded-2xl border bg-white px-4 py-3 text-right',
                    s.id === st.id ? 'border-plum-800 ring-1 ring-plum-800' : 'border-line hover:bg-canvas/50',
                  )}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <span className="num">{s.id}</span>
                    <Badge tone={s.status === 'posted' ? 'ok' : 'gold'}>{s.status === 'posted' ? 'مُرحّل' : 'قيد العد'}</Badge>
                  </div>
                  <div className="mt-1 text-2xs text-ink-3">
                    {s.zone} · {fmtDate(s.date)} · {s.user}
                  </div>
                </button>
              ))}
          </div>
          <Sheet st={st} />
        </>
      ) : (
        <Card>
          <Empty
            title="لم يُعمل أي جرد بعد"
            sub={
              goods
                ? 'ابدأ الجرد لمنطقة أو للمستودع كله، اكتب العدد الفعلي لكل دفعة، والنظام يحسب الفرق وقيمته'
                : 'يبدأ الجرد بعد إدخال المخزون من استلام البضاعة'
            }
            action={add}
          />
        </Card>
      )}
      {start && (
        <StartModal
          onClose={() => setStart(false)}
          onStart={async zone => {
            const r = await act('stockStart', { zone });
            if (!r.ok) return;
            setStart(false);
            setId(r.ref!);
          }}
        />
      )}
    </div>
  );
}

function StartModal({ onClose, onStart }: { onClose: () => void; onStart: (zone: string) => void }) {
  const db = useDB(),
    live = db.batches.filter(b => b.qty > 0),
    zones = [...new Set(live.map(b => b.location[0]))].sort();
  return (
    <Modal open onClose={onClose} title="جرد جديد" sub="تُؤخذ كميات النظام الآن، والبيع أثناء العد لا يؤثر على الفرق" width={440}>
      <div className="space-y-2">
        {['', ...zones].map(z => {
          const list = live.filter(b => b.location.startsWith(z));
          return (
            <button
              key={z}
              onClick={() => onStart(z)}
              className="flex w-full items-center justify-between rounded-xl border border-line px-4 py-3 text-right hover:bg-canvas/60"
            >
              <span className="font-medium">{z ? `المنطقة ${z}` : 'كل المستودع'}</span>
              <span className="text-xs text-ink-3">
                {arBatches(list.length)} · {arCartons(list.reduce((s, b) => s + b.qty, 0))}
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

type Line = Stocktake['lines'][number];
/** The cartons of one batch. They are recorded when the box is left or Enter is pressed, not with every digit. */
function Count({
  st,
  line,
  onEnter,
  ...rest
}: {
  st: Stocktake;
  line: Line;
  onEnter: (box: HTMLInputElement) => void;
  autoFocus?: boolean;
}) {
  const act = useAct(),
    was = line.counted ?? '',
    [n, setN] = useState<number | ''>(was);
  useEffect(() => setN(was), [was]);
  const odd = (box: HTMLInputElement) => box.hasAttribute(UNREAD);
  return (
    <NumberInput
      whole
      {...rest}
      data-count
      aria-label="العدد الفعلي"
      className="!h-8"
      placeholder="—"
      value={n}
      onValue={setN}
      onBlur={e =>
        !odd(e.currentTarget) &&
        n !== was &&
        void act('stockCount', { id: st.id, batchId: line.batchId, counted: n === '' ? undefined : n })
      }
      onKeyDown={e => e.key === 'Enter' && !odd(e.currentTarget) && onEnter(e.currentTarget)}
    />
  );
}
/** From one shelf to the next without touching the mouse. */
const nextCount = (box: HTMLInputElement) => {
  const all = [...document.querySelectorAll<HTMLInputElement>('table input[data-count]')],
    next = all[all.indexOf(box) + 1];
  if (next) next.focus();
  else box.blur();
};

/** Cartons that wait beside the door for an order. They still belong to the batch, so they are counted with it. */
const Aside = ({ b }: { b: Batch }) =>
  !!b.held && <span className="text-plum-700"> · منها {arCartons(b.held)} مجهّزة لطلب، عدّها معها</span>;

/** A barcode reader types the code and presses Enter. The batch comes up, its cartons are typed, and Enter goes back for the next code. */
function Scan({ st }: { st: Stocktake }) {
  const db = useDB(),
    bm = batchMap(db),
    pm = productMap(db),
    box = useRef<HTMLInputElement>(null),
    [code, setCode] = useState(''),
    [found, setFound] = useState<string[]>([]),
    [at, setAt] = useState('');
  const line = st.lines.find(l => l.batchId === at);
  const look = () => {
    const c = normalizeDigits(code).trim().toLowerCase();
    if (!c) return;
    const hits = st.lines
      .filter(l => {
        const b = bm.get(l.batchId)!;
        return [b.lot, b.id, b.productId, pm.get(b.productId)!.barcode].some(x => x.toLowerCase() === c);
      })
      .sort((x, y) => bm.get(x.batchId)!.expiryDate.localeCompare(bm.get(y.batchId)!.expiryDate));
    setFound(hits.map(l => l.batchId));
    // The batches of an item one after the other
    setAt((hits.find(l => l.counted === undefined) ?? hits[0])?.batchId ?? '');
    if (!hits.length) useStore.getState().toast(`لا يوجد ${code.trim()} في هذا الجرد`, 'bad');
    box.current?.select();
  };
  const done = () => {
    setAt('');
    setCode('');
    box.current?.focus();
  };
  return (
    <div className="mb-4 rounded-xl border border-line bg-white p-3">
      <div className="flex items-center gap-2">
        <ScanBarcode className="h-5 w-5 shrink-0 text-ink-3" />
        <Input
          ref={box}
          aria-label="باركود الصنف أو رقم الدفعة"
          placeholder="امسح باركود الصنف أو رقم الدفعة"
          value={code}
          onChange={e => setCode(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && look()}
        />
        <Button onClick={look} disabled={!code.trim()}>
          بحث
        </Button>
      </div>
      {line && (
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_110px] items-center gap-3">
          <ProductCell p={pm.get(bm.get(at)!.productId)!} sub={<span className="num">{bm.get(at)!.lot}</span>} />
          <Count key={at} autoFocus st={st} line={line} onEnter={done} />
          <div className="col-span-2 text-xs text-ink-2">
            الموقع <b className="num">{bm.get(at)!.location}</b> · تنتهي {fmtDate(bm.get(at)!.expiryDate)}
            <Aside b={bm.get(at)!} />
          </div>
          {found.length > 1 && (
            <div className="col-span-2 flex flex-wrap items-center gap-1.5 text-2xs text-ink-3">
              دفعات أخرى من نفس الصنف:
              {found
                .filter(id => id !== at)
                .map(id => (
                  <Button key={id} size="sm" onClick={() => setAt(id)}>
                    <span className="num">{bm.get(id)!.lot}</span> · {fmtDate(bm.get(id)!.expiryDate)}
                  </Button>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The counting sheet: what the system expects on each shelf against what was counted. */
function Sheet({ st }: { st: Stocktake }) {
  const db = useDB(),
    may = useMay(),
    act = useAct(),
    bm = batchMap(db),
    pm = productMap(db),
    [drop, setDrop] = useState(false);
  const done = st.lines.filter(l => l.counted !== undefined),
    diffs = done.filter(l => l.counted !== l.system),
    val = diffs.reduce((s, l) => s + (l.counted! - l.system) * bm.get(l.batchId)!.unitCost, 0),
    editable = st.status !== 'posted',
    counts = editable && may('stockCount');
  return (
    <>
      <Card>
        <CardHeader
          icon={<ClipboardCheck className="h-4 w-4" />}
          title={<>جرد {st.zone}</>}
          sub={`عُدّ ${num(done.length)} من ${num(st.lines.length)}`}
          actions={
            editable && (
              <>
                <Button op="stockCancel" onClick={() => setDrop(true)}>
                  إلغاء الجرد
                </Button>
                <Button
                  op="stockPost"
                  variant="primary"
                  disabled={done.length < st.lines.length}
                  onClick={() => act('stockPost', { id: st.id })}
                >
                  ترحيل الجرد
                </Button>
              </>
            )
          }
        />
        <div className="mb-4 grid grid-cols-2 items-center gap-6 rounded-xl bg-canvas p-4 md:grid-cols-4">
          <div>
            <div className="text-2xs text-ink-3">التقدم</div>
            <Progress className="mt-2 !bg-white" value={done.length / st.lines.length} />
          </div>
          <Stat label="دفعات فيها فرق" value={diffs.length} />
          <Stat
            op="cost"
            label="قيمة الفرق"
            value={
              <span className={val < 0 ? 'text-bad' : ''} dir="ltr">
                {money(val)}
              </span>
            }
            unit="ر.س"
          />
          <Stat label="باقٍ للعد" value={num(st.lines.length - done.length)} />
        </div>
        {counts && <Scan st={st} />}
        <DataTable
          rows={st.lines}
          rowKey={l => l.batchId}
          pageSize={20}
          columns={[
            { key: 'loc', header: 'الموقع', cell: l => <span className="num">{bm.get(l.batchId)!.location}</span> },
            {
              key: 'p',
              header: 'الصنف',
              cell: l => (
                <ProductCell
                  p={pm.get(bm.get(l.batchId)!.productId)!}
                  sub={
                    <>
                      <span className="num">{bm.get(l.batchId)!.lot}</span>
                      {editable && <Aside b={bm.get(l.batchId)!} />}
                    </>
                  }
                />
              ),
            },
            {
              key: 'e',
              header: 'الانتهاء',
              cell: l => <ExpiryCell date={bm.get(l.batchId)!.expiryDate} days={expiryInfo(bm.get(l.batchId)!).days} />,
              hideSm: true,
            },
            { key: 's', header: 'حسب النظام', align: 'end', cell: l => num(l.system) },
            {
              key: 'c',
              header: 'العدد الفعلي',
              width: 130,
              cell: l =>
                counts ? <Count st={st} line={l} onEnter={nextCount} /> : l.counted === undefined ? '—' : num(l.counted),
            },
            {
              key: 'd',
              header: 'الفرق',
              align: 'end',
              cell: l =>
                l.counted === undefined ? (
                  <span className="text-ink-4">لم يُعد</span>
                ) : l.counted === l.system ? (
                  <Badge tone="ok">مطابق</Badge>
                ) : (
                  <Badge tone="bad">
                    <span dir="ltr">
                      {l.counted - l.system > 0 ? '+' : ''}
                      {l.counted - l.system}
                    </span>
                  </Badge>
                ),
            },
            {
              key: 'v',
              op: 'cost',
              header: 'قيمة الفرق',
              align: 'end',
              cell: l =>
                l.counted === undefined || l.counted === l.system ? (
                  '—'
                ) : (
                  <span dir="ltr">{money((l.counted - l.system) * bm.get(l.batchId)!.unitCost)}</span>
                ),
            },
          ]}
        />
        {editable && done.length < st.lines.length && (
          <div className="mt-3 text-xs text-ink-3">
            أكمل عدّ كل الدفعات ليصبح زر الترحيل متاحاً. الفرق يُقيّد على حساب التالف بالتكلفة الواصلة.
          </div>
        )}
      </Card>
      {drop && (
        <Modal
          open
          onClose={() => setDrop(false)}
          title={`إلغاء الجرد ${st.id}؟`}
          width={400}
          footer={
            <>
              <Button onClick={() => setDrop(false)}>رجوع</Button>
              <Button variant="danger" onClick={async () => (await act('stockCancel', { id: st.id })).ok && setDrop(false)}>
                إلغاء الجرد
              </Button>
            </>
          }
        >
          <div className="text-sm leading-6 text-ink-2">
            {done.length ? `يُحذف عدّ ${arBatches(done.length, 'of')}، ` : ''}ولا تتغير كميات المخزون.
          </div>
        </Modal>
      )}
    </>
  );
}
