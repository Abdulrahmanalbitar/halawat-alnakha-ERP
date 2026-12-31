import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BadgePercent, Wand2 } from 'lucide-react';
import { useAct, useDB, useMay } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Empty,
  NumberInput,
  PageHeader,
  Segmented,
  Select,
  Stat,
  cn,
  type Column,
} from '../../components/ui';
import { CsvButton, PrintButton, ProductCell } from '../../components/common';
import { PrintSheet } from '../../components/print/PrintSheet';
import { NewOffer } from '../sales/Promotions';
import { MOVE_CLASS, STOCK_STATE, stateLabel, turnover, type MoveClass, type StockState, type TurnRow } from '../../lib/stock';
import { TODAY, addDays, fmtDate } from '../../lib/dates';
import { arCartons, arDays, arItems } from '../../lib/ar';
import { money0, num, pct } from '../../lib/format';
import { sumBy } from '../../lib/num';

const CLASS_BAR: Record<MoveClass, string> = { fast: 'bg-ok', medium: 'bg-info', slow: 'bg-warn', idle: 'bg-bad' };

export default function Turnover() {
  const db = useDB(),
    may = useMay(),
    act = useAct(),
    nav = useNavigate(),
    [days, setDays] = useState<'30' | '60' | '90'>('30'),
    [cls, setCls] = useState<MoveClass | ''>(''),
    [state, setState] = useState<StockState | ''>(''),
    [cat, setCat] = useState(''),
    [draft, setDraft] = useState<Record<string, number | ''>>({}),
    [offer, setOffer] = useState<string[] | null>(null);
  const all = turnover(db, Number(days)),
    rows = useMemo(
      () => all.filter(r => (!cls || r.cls === cls) && (!state || r.state === state) && (!cat || r.p.category === cat)),
      [all, cls, state, cat],
    ),
    // The stock is weighed by its cost, or by cartons for a person who does not see the costs
    byCost = may('cost'),
    worth = (r: TurnRow) => (byCost ? r.value : r.balance),
    total = sumBy(all, worth),
    stuck = all.filter(r => r.balance > 0 && (r.cls === 'slow' || r.cls === 'idle')),
    // a limit is worth changing when it is far from what the sales of the period call for
    off = rows.filter(r => r.sold > 0 && Math.abs(r.suggested - r.p.minStock) > Math.max(5, r.p.minStock * 0.2)),
    changed = Object.entries(draft).filter(([id, v]) => v !== '' && v !== all.find(r => r.p.id === id)?.p.minStock);
  const save = async () => {
    if ((await act('minStock', { items: changed.map(([id, min]) => ({ id, min: Number(min) })) })).ok) setDraft({});
  };
  const cols: Column<TurnRow>[] = [
    {
      key: 'p',
      header: 'الصنف',
      cell: r => (
        <button className="text-right hover:text-plum-700" onClick={() => nav(`/inventory/products/${r.p.id}`)}>
          <ProductCell p={r.p} sub={r.p.category} />
        </button>
      ),
      sort: r => r.p.name,
    },
    { key: 'o', header: 'أول المدة', align: 'end', cell: r => num(r.opening), sort: r => r.opening },
    { key: 'i', header: 'الوارد', align: 'end', cell: r => (r.received ? num(r.received) : '—'), sort: r => r.received },
    { key: 's', header: 'المبيعات', align: 'end', cell: r => (r.sold ? num(r.sold) : '—'), sort: r => r.sold },
    {
      key: 'x',
      header: 'مرتجع وتسوية',
      align: 'end',
      hideSm: true,
      cell: r => (r.other ? <span dir="ltr">{num(r.other)}</span> : '—'),
      sort: r => r.other,
    },
    {
      key: 'b',
      header: 'الرصيد',
      align: 'end',
      cell: r => <b className="font-semibold">{num(r.balance)}</b>,
      sort: r => r.balance,
    },
    { key: 'v', op: 'cost', header: 'القيمة', align: 'end', hideSm: true, cell: r => money0(r.value), sort: r => r.value },
    {
      key: 'r',
      header: 'معدل الدوران',
      cell: r => (
        <div className="flex items-center gap-2">
          <Badge tone={MOVE_CLASS[r.cls].tone}>{MOVE_CLASS[r.cls].label}</Badge>
          <span className="text-xs tabular-nums text-ink-3">{pct(r.rate, 0)}</span>
        </div>
      ),
      sort: r => r.rate,
    },
    { key: 'k', header: 'الترتيب', align: 'center', hideSm: true, cell: r => r.rank ?? '—', sort: r => -(r.rank ?? 999) },
    {
      key: 't',
      header: 'المخزون',
      cell: r => <Badge tone={STOCK_STATE[r.state].tone}>{stateLabel(r)}</Badge>,
      sort: r => r.sellable - r.p.minStock,
    },
    {
      key: 'm',
      header: 'حد التنبيه',
      width: 170,
      cell: r =>
        !may('minStock') ? (
          num(r.p.minStock)
        ) : (
          <div className="flex items-center gap-2">
            <NumberInput
              whole
              aria-label={`حد التنبيه ${r.p.name}`}
              className={cn(
                '!h-8 !w-20',
                draft[r.p.id] !== undefined && draft[r.p.id] !== r.p.minStock && '!border-plum-400 bg-plum-50',
              )}
              value={draft[r.p.id] ?? r.p.minStock}
              onValue={v => setDraft({ ...draft, [r.p.id]: v })}
            />
            {r.sold > 0 && r.suggested !== (draft[r.p.id] ?? r.p.minStock) && (
              <button
                className="no-print text-2xs text-plum-700 hover:underline"
                title={`يغطي مدة التوريد وأسبوعاً احتياطياً ببيع ${r.daily.toFixed(1)} كرتونة يومياً`}
                onClick={() => setDraft({ ...draft, [r.p.id]: r.suggested })}
              >
                المقترح {num(r.suggested)}
              </button>
            )}
          </div>
        ),
      sort: r => r.p.minStock,
    },
  ];
  const period = `من ${fmtDate(addDays(TODAY, 1 - Number(days)))}`;
  return (
    <div>
      <PageHeader
        crumbs={['المخزون']}
        title="دوران الأصناف وحد التنبيه"
        sub={`${period} حتى اليوم، بالكراتين`}
        actions={
          <>
            <Segmented
              value={days}
              onChange={setDays}
              items={[
                { value: '30', label: '30 يوماً' },
                { value: '60', label: '60' },
                { value: '90', label: '90' },
              ]}
            />
            <CsvButton
              name={`دوران-الأصناف-${days}-يوم`}
              header={[
                'الكود',
                'الصنف',
                'الفئة',
                'أول المدة',
                'الوارد',
                'المبيعات',
                'مرتجع وتسوية',
                'الرصيد',
                'القيمة',
                'معدل الدوران',
                'التصنيف',
                'الترتيب',
                'حد التنبيه',
                'الحد المقترح',
                'حالة المخزون',
              ]}
              rows={() =>
                rows.map(r => [
                  r.p.id,
                  r.p.name,
                  r.p.category,
                  r.opening,
                  r.received,
                  r.sold,
                  r.other,
                  r.balance,
                  Math.round(r.value),
                  pct(r.rate, 1),
                  MOVE_CLASS[r.cls].label,
                  r.rank,
                  r.p.minStock,
                  r.sold ? r.suggested : '',
                  stateLabel(r),
                ])
              }
            />
            <PrintButton />
          </>
        }
      />
      <PrintSheet title="دوران الأصناف وحد التنبيه" sub={`${period} إلى ${fmtDate(TODAY)}، بالكراتين`} wide>
        <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader
              title={byCost ? 'توزيع قيمة المخزون حسب سرعة البيع' : 'توزيع المخزون حسب سرعة البيع'}
              sub={`سريع من ${pct(db.plan.fast, 0)} ومتوسط من ${pct(db.plan.medium, 0)} من الكمية المتاحة في الفترة`}
            />
            <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-canvas">
              {(Object.keys(MOVE_CLASS) as MoveClass[]).map(k => {
                const v = sumBy(
                  all.filter(r => r.cls === k),
                  worth,
                );
                return v > 0 ? <span key={k} className={CLASS_BAR[k]} style={{ width: `${(v / total) * 100}%` }} /> : null;
              })}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
              {(Object.keys(MOVE_CLASS) as MoveClass[]).map(k => {
                const list = all.filter(r => r.cls === k);
                return (
                  <button
                    key={k}
                    aria-pressed={cls === k}
                    onClick={() => setCls(cls === k ? '' : k)}
                    className={cn('rounded-xl p-2.5 text-right hover:bg-canvas', cls === k && 'bg-plum-50 hover:bg-plum-50')}
                  >
                    <div className="flex items-center gap-1.5 text-2xs text-ink-3">
                      <span className={cn('h-2 w-2 rounded-full', CLASS_BAR[k])} />
                      {MOVE_CLASS[k].label}
                    </div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{num(list.length)}</div>
                    <div className="text-2xs tabular-nums text-ink-3">
                      {money0(sumBy(list, worth))} {byCost ? 'ر.س' : 'كرتونة'}
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>
          <Card className="flex flex-col justify-between gap-4">
            <div className="grid grid-cols-2 gap-5">
              <Stat
                label="وصل حد التنبيه"
                value={num(all.filter(r => r.state !== 'ok').length)}
                hint={`منها ${num(all.filter(r => r.state === 'out').length)} نفدت`}
              />
              <Stat
                label="بضاعة بطيئة وراكدة"
                value={money0(sumBy(stuck, worth))}
                unit={byCost ? 'ر.س' : 'كرتونة'}
                hint={`${byCost ? `${arCartons(sumBy(stuck, r => r.balance))} ` : ''}في ${arItems(stuck.length, 'of')}`}
              />
            </div>
            <Button
              op="promoAdd"
              variant="soft"
              className="no-print self-start"
              disabled={!stuck.length}
              icon={<BadgePercent className="h-4 w-4" />}
              onClick={() => setOffer(stuck.map(r => r.p.id))}
            >
              عرض لتحريك الأصناف البطيئة
            </Button>
          </Card>
        </div>
        {off.length > 0 && !changed.length && (
          <div className="no-print mb-3 flex flex-wrap items-center gap-3 rounded-2xl bg-ai-bg px-4 py-2.5 text-sm text-ai">
            <Wand2 className="h-4 w-4 shrink-0" />
            <span className="flex-1">
              حد التنبيه بعيد عن حركة البيع في {arItems(off.length, 'of')}، والمقترح يغطي مدة التوريد وأسبوعاً احتياطياً
            </span>
            <Button
              op="minStock"
              size="sm"
              variant="ai"
              onClick={() => setDraft(Object.fromEntries(off.map(r => [r.p.id, r.suggested])))}
            >
              تعبئة المقترح
            </Button>
          </div>
        )}
        {changed.length > 0 && (
          <div className="no-print sticky top-[72px] z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-plum-200 bg-white px-4 py-2.5 text-sm shadow-pop">
            <span className="flex-1">تغيير حد التنبيه في {arItems(changed.length, 'of')}</span>
            <Button size="sm" onClick={() => setDraft({})}>
              تراجع
            </Button>
            <Button size="sm" variant="primary" onClick={save}>
              حفظ
            </Button>
          </div>
        )}
        <DataTable
          rows={rows}
          columns={cols}
          rowKey={r => r.p.id}
          pageSize={25}
          dense
          initialSort={{ key: 's', dir: -1 }}
          search={r => `${r.p.name} ${r.p.nameEn} ${r.p.id} ${r.p.barcode}`}
          searchPlaceholder="اسم الصنف أو الكود..."
          toolbar={
            <>
              <Select className="!h-8 !w-44" aria-label="الفئة" value={cat} onChange={e => setCat(e.target.value)}>
                <option value="">كل الفئات</option>
                {[...new Set(db.products.map(p => p.category))].map(c => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
              <Select
                className="!h-8 !w-36"
                aria-label="حالة المخزون"
                value={state}
                onChange={e => setState(e.target.value as StockState | '')}
              >
                <option value="">كل الحالات</option>
                {(Object.keys(STOCK_STATE) as StockState[]).map(k => (
                  <option key={k} value={k}>
                    {STOCK_STATE[k].label}
                  </option>
                ))}
              </Select>
            </>
          }
          empty={<Empty title={db.products.length ? 'لا توجد أصناف بهذه الشروط' : 'لا توجد أصناف بعد'} />}
        />
      </PrintSheet>
      {offer && (
        <NewOffer products={offer} reason={`بضاعة بطيئة الحركة خلال ${arDays(Number(days))}`} onClose={() => setOffer(null)} />
      )}
    </div>
  );
}
