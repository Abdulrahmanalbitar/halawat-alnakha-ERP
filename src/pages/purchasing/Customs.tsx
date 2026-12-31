import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calculator, Check, Clock3, Eye, FileX2, Minus, Plus } from 'lucide-react';
import type { ShipDoc, Shipment } from '../../data/types';
import { useDB, useMay } from '../../data/store';
import { VAT, inSar } from '../../data/engine';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  DataTable,
  Empty,
  Field,
  KV,
  NumberInput,
  PageHeader,
  Select,
  Stat,
  type Tone,
} from '../../components/ui';
import { ProductCell } from '../../components/common';
import { SHIP_STATUS } from '../shipments/shared';
import { PaperDialog } from '../shipments/SmallDialogs';
import { fmtDate, rightNow } from '../../lib/dates';
import { money, money0, pct } from '../../lib/format';
import { arCount } from '../../lib/ar';
import { r2, sumBy } from '../../lib/num';
import { isHeld } from '../../lib/selectors';
import {
  PAPERS,
  PAPER_STATE,
  costGroup,
  expectedAt,
  fmtAt,
  hoursAfter,
  hoursBetween,
  missingPapers,
  paperState,
  stageAt,
  whereIs,
} from '../../lib/shipments';

const LOOK: Record<ShipDoc['status'], { icon: typeof Check; cls: string }> = {
  ok: { icon: Check, cls: 'bg-ok-bg text-ok' },
  review: { icon: Eye, cls: 'bg-warn-bg text-warn' },
  pending: { icon: Clock3, cls: 'bg-canvas text-ink-4' },
  missing: { icon: FileX2, cls: 'bg-bad-bg text-bad' },
  na: { icon: Minus, cls: 'text-ink-4' },
};
const Mark = ({ state, small }: { state: ShipDoc['status']; small?: boolean }) => {
  const { icon: Icon, cls } = LOOK[state];
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center',
        small
          ? 'h-5 w-5 rounded'
          : 'h-8 w-8 rounded-lg transition-shadow group-enabled:group-hover:ring-2 group-hover:ring-plum-200',
        cls,
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </span>
  );
};
const atBorder = (s: Shipment) => stageAt(s, 'haditha')?.actual,
  cleared = (s: Shipment) => stageAt(s, 'onroad')?.actual;
const dutyOf = (s: Shipment) => s.costs.filter(c => c.key === 'duty');
/** How far the clearance of a declared shipment is. */
const progressOf = (s: Shipment): [Tone, string] =>
  isHeld(s)
    ? ['bad', 'محتجزة']
    : cleared(s)
      ? ['ok', 'تم الفسح']
      : atBorder(s)
        ? ['warn', 'قيد التخليص']
        : ['info', 'قُدّم قبل الوصول'];

export default function Customs() {
  const db = useDB(),
    nav = useNavigate(),
    writes = useMay()('shipmentDoc'),
    [paper, setPaper] = useState<{ s: Shipment; doc: ShipDoc }>(),
    active = db.shipments.filter(s => s.status !== 'delivered'),
    hours = db.shipments.filter(s => atBorder(s) && cleared(s)).map(s => hoursBetween(atBorder(s)!, cleared(s)!)),
    paid = db.shipments.filter(s => dutyOf(s).length),
    missing = sumBy(active, s => missingPapers(s).length),
    hs = db.products.filter(p => p.active && p.hsCode).slice(0, 8);
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'الجمارك']}
        title="الجمارك والفسح"
        sub="مستندات كل شحنة، موعد تقديم البيان، حالة الفسح في الحديثة، والرسوم"
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Stat label="شحنات تحت التخليص" value={active.filter(s => atBorder(s) && !cleared(s)).length} />
        <Stat
          label="متوسط زمن الفسح"
          value={hours.length ? (sumBy(hours, h => h) / hours.length).toFixed(0) : '—'}
          unit={hours.length ? 'ساعة' : undefined}
          hint="من الوصول إلى الحديثة حتى الخروج منها"
        />
        <Stat
          label="رسوم جمركية"
          value={money0(sumBy(paid, s => sumBy(dutyOf(s), c => inSar(c, s.rate))))}
          unit="ر.س"
          hint={arCount(paid.length, ['شحنة واحدة', 'شحنتان', 'شحنات', 'شحنة'])}
        />
        <Stat label="مستندات ناقصة الآن" value={missing} />
      </Card>
      <Card className="mb-4">
        {active.length ? (
          <>
            <CardHeader
              title="مصفوفة المستندات"
              sub={writes ? 'اضغط أي مستند لتغيير حالته وكتابة رقمه، أو اضغط الشحنة لفتح ملفها' : undefined}
            />
            <Papers active={active} onPaper={writes ? (s, doc) => setPaper({ s, doc }) : undefined} />
          </>
        ) : (
          <Empty
            title="لا توجد شحنات في الطريق"
            sub="عند إضافة شحنة يظهر هنا كل مستند مطلوب للفسح وحالته: الفاتورة التجارية، شهادة المنشأ، الشهادة الصحية، والبيان الجمركي"
            action={
              <Button
                op="shipmentSave"
                variant="primary"
                icon={<Plus className="h-4 w-4" />}
                onClick={() => nav('/shipments/new')}
              >
                شحنة جديدة
              </Button>
            }
          />
        )}
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader title="سجل البيانات الجمركية" />
          <DataTable
            rows={db.shipments.filter(s => s.declarationNo)}
            rowKey={s => s.id}
            empty="يظهر هنا كل بيان جمركي بعد كتابة رقمه في مستندات الشحنة"
            rowTo={s => `/shipments/${s.id}`}
            columns={[
              {
                key: 'n',
                header: 'رقم البيان',
                cell: s => (
                  <div>
                    <span className="num font-medium">{s.declarationNo}</span>
                    <div className="num text-2xs text-ink-3">{s.id}</div>
                  </div>
                ),
                sort: s => s.id,
              },
              {
                key: 'd',
                header: 'الوصول للمنفذ',
                cell: s => (
                  <span className={atBorder(s) ? '' : 'text-ink-3'}>
                    {fmtDate((atBorder(s) ?? expectedAt(s, 'haditha')).slice(0, 10))}
                    {!atBorder(s) && <span className="block text-2xs">متوقع</span>}
                  </span>
                ),
                sort: s => atBorder(s) ?? expectedAt(s, 'haditha'),
              },
              { key: 'v', header: 'قيمة البضاعة ر.س', align: 'end', cell: s => money0(s.goodsUsd * s.rate) },
              {
                key: 'du',
                header: 'الرسوم',
                align: 'end',
                cell: s => (dutyOf(s).length ? money0(sumBy(dutyOf(s), c => inSar(c, s.rate))) : '—'),
              },
              {
                key: 'vat',
                header: 'ضريبة الاستيراد',
                align: 'end',
                cell: s => (dutyOf(s).length ? money0(sumBy(dutyOf(s), c => c.vatRecoverable ?? 0)) : '—'),
              },
              {
                key: 'h',
                header: 'مدة الفسح',
                align: 'end',
                cell: s =>
                  atBorder(s) && cleared(s) ? `${Math.max(1, Math.round(hoursBetween(atBorder(s)!, cleared(s)!)))} ساعة` : '—',
              },
              {
                key: 'st',
                header: 'الحالة',
                cell: s => (
                  <Badge tone={progressOf(s)[0]} dot>
                    {progressOf(s)[1]}
                  </Badge>
                ),
              },
            ]}
          />
          {hs.length > 0 && (
            <>
              <div className="mt-5 text-xs font-semibold text-ink-3">البنود الجمركية للأصناف</div>
              <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                {hs.map(p => (
                  <div key={p.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
                    <ProductCell p={p} size={28} sub={<span className="num">HS {p.hsCode}</span>} />
                    {p.dutyRate > 0 && <Badge>{pct(p.dutyRate, 0)}</Badge>}
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
        <DutyCalculator active={active} />
      </div>
      {paper && <PaperDialog s={paper.s} doc={paper.doc} onClose={() => setPaper(undefined)} />}
    </div>
  );
}

/** Every active shipment against every paper it needs, with the last moment to send in the customs declaration. */
function Papers({ active, onPaper }: { active: Shipment[]; onPaper?: (s: Shipment, doc: ShipDoc) => void }) {
  const nav = useNavigate(),
    opens = useMay()('shipments.view');
  return (
    <>
      <div className="x-scroll">
        <table className="w-full min-w-[930px] text-sm 2xl:min-w-[1080px]">
          <thead>
            <tr className="align-bottom text-2xs text-ink-3">
              <th className="py-2 text-right font-medium">الشحنة</th>
              <th className="py-2 text-right font-medium">منفذ الحديثة</th>
              {PAPERS.map(p => (
                <th key={p.key} title={p.hint} className="w-[62px] px-1 pb-2 text-center font-medium leading-4 2xl:w-[72px]">
                  {p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {active.map(s => (
              <tr
                key={s.id}
                onClick={opens ? () => nav(`/shipments/${s.id}`) : undefined}
                className={cn('border-t border-line', opens && 'cursor-pointer hover:bg-canvas/50')}
              >
                <td className="py-2.5 pe-3">
                  <div className="flex items-center gap-2">
                    <span className="num font-semibold">{s.id}</span>
                    <Badge tone={SHIP_STATUS[s.status].tone}>{SHIP_STATUS[s.status].label}</Badge>
                  </div>
                  <div className="mt-0.5 text-2xs text-ink-3">{whereIs(s)}</div>
                </td>
                <td className="py-2.5 pe-3 text-xs">
                  <Border s={s} />
                </td>
                {PAPERS.map(p => {
                  const doc = s.docs.find(d => d.key === p.key) ?? { key: p.key, label: p.label, status: 'pending' as const },
                    state = paperState(s, doc),
                    text = `${p.label}: ${PAPER_STATE[state].label}${doc.ref ? ` · ${doc.ref}` : ''}`;
                  return (
                    <td key={p.key} className="px-1 text-center">
                      <button
                        type="button"
                        title={text}
                        aria-label={`${s.id} ${text}`}
                        className="group"
                        disabled={!onPaper}
                        onClick={e => {
                          e.stopPropagation();
                          onPaper?.(s, doc);
                        }}
                      >
                        <Mark state={state} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-2xs text-ink-3">
        {(Object.keys(LOOK) as ShipDoc['status'][]).map(k => (
          <span key={k} className="flex items-center gap-1.5">
            <Mark state={k} small />
            {PAPER_STATE[k].label}
          </span>
        ))}
      </div>
    </>
  );
}
/** Arrival at the Saudi border, and the time left to send the declaration in: two days before it at the latest. */
function Border({ s }: { s: Shipment }) {
  const at = expectedAt(s, 'haditha'),
    last = hoursAfter(at, -48),
    sent = s.docs.find(d => d.key === 'customs')?.status !== 'pending';
  if (atBorder(s)) return <span>وصلت {fmtAt(at)}</span>;
  return (
    <>
      <div>تصل {fmtAt(at)}</div>
      {!sent && (
        <div className={cn('mt-0.5 text-2xs', last <= rightNow() ? 'font-medium text-bad' : 'text-ink-3')}>
          {last <= rightNow() ? 'قدّم البيان الآن' : `قدّم البيان قبل ${fmtAt(last)}`}
        </div>
      )}
    </>
  );
}

/** What the customs will ask for before the goods leave the border, worked out before the truck gets there. */
function DutyCalculator({ active }: { active: Shipment[] }) {
  const db = useDB(),
    demo = db.mode === 'demo',
    waiting = active.filter(s => !cleared(s)),
    figures = (s?: Shipment) => {
      const cost = (group: string) =>
        s
          ? r2(
              sumBy(
                s.costs.filter(c => costGroup(c.key) === group),
                c => inSar(c, s.rate),
              ),
            )
          : 0;
      return {
        id: s?.id ?? '',
        goods: (s ? r2(s.goodsUsd * s.rate) : '') as number | '',
        freight: (cost('freight') || '') as number | '',
        insurance: (cost('ins') || '') as number | '',
      };
    },
    [f, setF] = useState(() => figures(waiting[0])),
    [duty, setDuty] = useState<number | ''>(demo ? 5 : ''),
    [free, setFree] = useState(false),
    cif = Number(f.goods) + Number(f.freight) + Number(f.insurance),
    dutyAmt = free ? 0 : cif * (Number(duty) / 100),
    vat = (cif + dutyAmt) * VAT;
  return (
    <Card className="self-start">
      <CardHeader icon={<Calculator className="h-4 w-4" />} title="حاسبة الرسوم" sub="تقدير قبل وصول الشحنة" />
      <div className="space-y-3">
        {waiting.length > 0 && (
          <Field label="الأرقام من شحنة">
            <Select value={f.id} onChange={e => setF(figures(waiting.find(s => s.id === e.target.value)))}>
              {waiting.map(s => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.origin}
                </option>
              ))}
              <option value="">بدون شحنة</option>
            </Select>
          </Field>
        )}
        <Field label="قيمة البضاعة (ر.س)">
          <NumberInput value={f.goods} onValue={goods => setF({ ...f, goods })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="النقل حتى المنفذ (ر.س)">
            <NumberInput value={f.freight} onValue={freight => setF({ ...f, freight })} />
          </Field>
          <Field label="التأمين (ر.س)">
            <NumberInput value={f.insurance} onValue={insurance => setF({ ...f, insurance })} />
          </Field>
        </div>
        <Field label="نسبة الرسم الجمركي %" hint="يحددها رمز الصنف في التعرفة الجمركية، والمخلص يؤكدها لكل صنف">
          <NumberInput value={duty} onValue={setDuty} disabled={free} />
        </Field>
        <label className="flex items-start gap-2 rounded-xl bg-canvas p-3 text-xs leading-5">
          <input type="checkbox" checked={free} onChange={e => setFree(e.target.checked)} className="mt-1 accent-plum-800" />
          <span>
            إعفاء اتفاقية منطقة التجارة الحرة العربية بشهادة منشأ عربية.{' '}
            <span className="text-ink-3">يتأكد انطباقه مع المخلص الجمركي لكل بند.</span>
          </span>
        </label>
      </div>
      <div className="mt-3 divide-y divide-line">
        <KV k="القيمة مع النقل والتأمين" v={money(cif)} />
        <KV k="الرسم الجمركي" v={duty === '' && !free ? 'اكتب النسبة' : money(dutyAmt)} />
        <KV k="ضريبة القيمة المضافة 15%" v={money(vat)} />
        <KV k={<b className="text-ink">المطلوب للفسح</b>} v={<b>{money(dutyAmt + vat)} ر.س</b>} />
      </div>
      <p className="mt-2 text-2xs leading-5 text-ink-3">الضريبة تُسترد في الإقرار الضريبي، والرسم يدخل في تكلفة البضاعة.</p>
    </Card>
  );
}
