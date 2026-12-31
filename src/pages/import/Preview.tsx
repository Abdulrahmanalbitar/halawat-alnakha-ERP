import { useState, type ReactNode } from 'react';
import type { CompanyData } from '../../data/companyOps';
import type { Customer, DB } from '../../data/types';
import { Badge, Button, DataTable, Input, Tabs, cn, type Column } from '../../components/ui';
import { ProductCell } from '../../components/common';
import { placeText } from '../../components/visits';
import { CUSTOMER_STATUS } from '../../lib/customers';
import { GRADE, HEAT, SHELF, STAGE, TASK_STATE, VISIT_GOAL, VISIT_KIND } from '../../lib/plan';
import { offerLabel } from '../../lib/offers';
import { TODAY, addDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { arCartons, arDays } from '../../lib/ar';
import { money, num, pct } from '../../lib/format';
import { sumBy } from '../../lib/num';

type Data = Required<CompanyData>;
type Cell<T> = [header: string, value: (x: T) => ReactNode, align?: 'end'];
/** A plain list of what will come in, one line for each record. */
function List<T>({ rows, cols, id }: { rows: T[]; cols: Cell<T>[]; id: (x: T, i: number) => string }) {
  return (
    <DataTable
      dense
      rows={rows}
      rowKey={id}
      pageSize={15}
      columns={cols.map(([header, cell, align], k): Column<T> => ({ key: String(k), header, cell, align }))}
    />
  );
}
const dim = (x: ReactNode) => x || <span className="text-ink-4">—</span>;

export function Preview({
  data,
  base,
  expiry,
  onExpiry,
}: {
  data: Data;
  /** The company the data is added to: a record that is there already is updated, not added. */
  base: DB;
  expiry: Record<string, string>;
  onExpiry: (x: Record<string, string>) => void;
}) {
  const lists = [
    ['products', 'الأصناف'],
    ['customers', 'العملاء'],
    ['branches', 'المعارض'],
    ['leads', 'العملاء المحتملون'],
    ['reps', 'المناديب'],
    ['visits', 'الزيارات'],
    ['dues', 'الفواتير المفتوحة'],
    ['promotions', 'العروض'],
    ['tasks', 'المهام'],
  ] as const;
  const shown = lists.filter(([k]) => data[k].length),
    [tab, setTab] = useState<(typeof lists)[number][0]>('products'),
    cur = shown.some(([k]) => k === tab) ? tab : shown[0]?.[0];
  if (!cur) return null;
  const customer = new Map<string, Pick<Customer, 'name'>>([...base.customers, ...data.customers].map(c => [c.id, c])),
    lead = new Map([...base.leads, ...data.leads].map(l => [l.id, l])),
    rep = new Map([...base.reps, ...data.reps].map(r => [r.id, r.name]));
  /** Marks what is in the system already. */
  const old = (list: { id: string }[], id: string) =>
    list.some(x => x.id === id) && (
      <Badge tone="info" className="ms-2">
        تحديث
      </Badge>
    );
  return (
    <div className="mt-4">
      <Tabs
        className="mb-3"
        value={cur}
        onChange={setTab}
        items={shown.map(([value, label]) => ({ value, label, count: data[value].length }))}
      />
      {cur === 'products' && <Products data={data} base={base} expiry={expiry} onExpiry={onExpiry} />}
      {cur === 'customers' && (
        <List
          rows={data.customers}
          id={c => c.id}
          cols={[
            ['الكود', c => <span className="num">{c.id}</span>],
            [
              'العميل',
              c => (
                <span className="font-medium">
                  {c.name}
                  {old(base.customers, c.id)}
                </span>
              ),
            ],
            ['النوع', c => c.type],
            ['المكان', c => placeText(c)],
            ['المسؤول', c => dim(c.contact)],
            ['الجوال', c => dim(<span className="num">{c.phone}</span>)],
            ['التعامل', c => (c.creditLimit ? `آجل ${arDays(c.termsDays)}، حد ${num(c.creditLimit)}` : 'نقدي')],
            ['المندوب', c => dim(rep.get(c.repId))],
            ['الحالة', c => <Badge tone={CUSTOMER_STATUS[c.status].tone}>{CUSTOMER_STATUS[c.status].label}</Badge>],
          ]}
        />
      )}
      {cur === 'branches' && (
        <List
          rows={data.branches}
          id={b => b.id}
          cols={[
            [
              'المعرض',
              b => (
                <span className="font-medium">
                  {b.name}
                  {old(base.branches, b.id)}
                </span>
              ),
            ],
            ['العميل', b => customer.get(b.customerId)?.name],
            ['المكان', b => placeText(b)],
            ['التصنيف', b => `${b.grade} · ${GRADE[b.grade]}`],
            ['حالة العرض', b => <Badge tone={SHELF[b.shelf].tone}>{SHELF[b.shelf].label}</Badge>],
          ]}
        />
      )}
      {cur === 'leads' && (
        <List
          rows={data.leads}
          id={l => l.id}
          cols={[
            [
              'الاسم',
              l => (
                <span className="font-medium">
                  {l.name}
                  {old(base.leads, l.id)}
                </span>
              ),
            ],
            ['المكان', l => placeText(l)],
            ['الاهتمام', l => <Badge tone={HEAT[l.heat].tone}>{HEAT[l.heat].label}</Badge>],
            ['المرحلة', l => STAGE[l.stage]],
            ['متوقع شهرياً', l => dim(l.monthly ? num(l.monthly) : ''), 'end'],
            ['الخطوة القادمة', l => dim(l.action)],
            ['موعدها', l => dim(l.nextDate && fmtDateShort(l.nextDate))],
            ['المندوب', l => dim(rep.get(l.repId))],
          ]}
        />
      )}
      {cur === 'reps' && (
        <List
          rows={data.reps}
          id={r => r.id}
          cols={[
            [
              'المندوب',
              r => (
                <span className="font-medium">
                  {r.name}
                  {old(base.reps, r.id)}
                </span>
              ),
            ],
            ['القطاع', r => dim(r.sector || r.territory)],
            ['الهدف الشهري', r => dim(r.target ? num(r.target) : ''), 'end'],
            ['زيارات أسبوعياً', r => num(r.weeklyVisits), 'end'],
            ['حسابات جديدة شهرياً', r => num(r.newAccounts), 'end'],
            ['العمولة', r => `${r.commissionPct}%`, 'end'],
          ]}
        />
      )}
      {cur === 'visits' && (
        <List
          rows={data.visits}
          id={(_, i) => String(i)}
          cols={[
            ['التاريخ', v => fmtDate(v.date)],
            ['العميل', v => (v.leadId ? lead.get(v.leadId)?.name : customer.get(v.customerId)?.name)],
            ['المندوب', v => dim(rep.get(v.repId))],
            ['النوع', v => `${VISIT_KIND[v.kind]} · ${VISIT_GOAL[v.goal]}`],
            ['النتيجة', v => <span className="block max-w-xs truncate">{dim(v.result)}</span>],
            ['المتابعة', v => dim(v.nextDate && fmtDateShort(v.nextDate))],
            ['الحالة', v => (v.status === 'done' ? 'تمت' : v.status === 'skipped' ? 'لم تتم' : 'مجدولة')],
          ]}
        />
      )}
      {cur === 'dues' && (
        <List
          rows={data.dues}
          id={d => d.id}
          cols={[
            ['الفاتورة', d => <span className="num font-medium">{d.id}</span>],
            ['العميل', d => customer.get(d.customerId)?.name],
            ['التاريخ', d => fmtDate(d.date)],
            ['الاستحقاق', d => <span className={cn(d.dueDate < TODAY && 'text-bad')}>{fmtDate(d.dueDate)}</span>],
            ['المتبقي', d => <b className="font-semibold">{money(d.amount)}</b>, 'end'],
            ['ملاحظة', d => dim(d.note)],
          ]}
        />
      )}
      {cur === 'promotions' && (
        <List
          rows={data.promotions}
          id={p => p.id}
          cols={[
            [
              'العرض',
              p => (
                <span className="font-medium">
                  {p.name}
                  {old(base.promotions, p.id)}
                </span>
              ),
            ],
            ['المضمون', p => offerLabel(p)],
            ['أصناف', p => num(p.productIds.length), 'end'],
            ['المدة', p => `${fmtDateShort(p.from)} - ${fmtDateShort(p.to)}`],
            ['لمن', p => p.target],
          ]}
        />
      )}
      {cur === 'tasks' && (
        <List
          rows={data.tasks}
          id={t => t.id}
          cols={[
            ['المهمة', t => <span className="block max-w-xl whitespace-normal font-medium leading-6">{t.title}</span>],
            ['المرحلة', t => t.phase],
            ['المسؤول', t => dim(t.owner)],
            ['الموعد', t => t.repeat ?? `${fmtDateShort(t.from)} - ${fmtDateShort(t.to)}`],
            ['الحالة', t => <Badge tone={TASK_STATE[t.status].tone}>{TASK_STATE[t.status].label}</Badge>],
          ]}
        />
      )}
    </div>
  );
}

/** Items with their prices, and the expiry date of what is on the shelves now: the one thing the files do not say. */
function Products({
  data,
  base,
  expiry,
  onExpiry,
}: {
  data: Data;
  base: DB;
  expiry: Record<string, string>;
  onExpiry: (x: Record<string, string>) => void;
}) {
  const [all, setAll] = useState(''),
    stock = new Map([...data.pending, ...data.opening].map(x => [x.productId, x.qty])),
    open = data.pending.length,
    value = sumBy([...data.pending, ...data.opening], x => x.qty * x.unitCost);
  return (
    <DataTable
      dense
      rows={data.products}
      rowKey={p => p.id}
      pageSize={50}
      search={p => `${p.id} ${p.name} ${p.category}`}
      searchPlaceholder="اسم الصنف أو الكود..."
      toolbar={
        stock.size > 0 && (
          <>
            <span className="text-xs text-ink-3">
              {arCartons(sumBy([...stock.values()], x => x))} بتكلفة {money(value)} ر.س
              {open > 0 && ` · ${num(open)} بدون تاريخ صلاحية`}
            </span>
            <Input
              type="date"
              aria-label="تاريخ انتهاء واحد لكل الأصناف"
              className="!h-8 !w-36"
              min={addDays(TODAY, 1)}
              value={all}
              onChange={e => setAll(e.target.value)}
            />
            <Button
              size="sm"
              disabled={all <= TODAY || !open}
              onClick={() =>
                onExpiry({ ...Object.fromEntries(data.pending.map(x => [x.productId, all])), ...onlyFilled(expiry) })
              }
            >
              تعبئة الفارغ
            </Button>
          </>
        )
      }
      columns={[
        { key: 'id', header: 'الكود', cell: p => <span className="num text-xs">{p.id}</span>, sort: p => p.id },
        {
          key: 'n',
          header: 'الصنف',
          cell: p => <ProductCell p={p} sub={p.pack} />,
          sort: p => p.name,
        },
        {
          key: 'c',
          header: 'الفئة',
          hideSm: true,
          cell: p => <span className="text-xs text-ink-2">{p.category}</span>,
          sort: p => p.category,
        },
        { key: 'kg', header: 'وزن الكرتونة', hideSm: true, align: 'end', cell: p => dim(p.cartonKg ? `${p.cartonKg} كغ` : '') },
        { key: 'cost', header: 'التكلفة', align: 'end', cell: p => dim(p.cost ? money(p.cost) : ''), sort: p => p.cost ?? 0 },
        { key: 'w', header: 'الجملة', align: 'end', cell: p => money(p.priceWholesale), sort: p => p.priceWholesale },
        { key: 'r', header: 'التجزئة', align: 'end', cell: p => money(p.priceRetail), sort: p => p.priceRetail },
        {
          key: 'm',
          header: 'ربح الجملة',
          align: 'end',
          cell: p => dim(p.cost && p.priceWholesale ? pct((p.priceWholesale - p.cost) / p.priceWholesale, 0) : ''),
        },
        {
          key: 'q',
          header: 'الرصيد',
          align: 'end',
          cell: p => (stock.has(p.id) ? num(stock.get(p.id)!) : dim(inStock(base, p.id) ? 'موجود' : '')),
        },
        {
          key: 'x',
          header: 'تاريخ الانتهاء',
          width: 160,
          cell: p =>
            stock.has(p.id) ? (
              <Input
                type="date"
                aria-label={`تاريخ انتهاء ${p.name}`}
                className={cn('!h-8 !w-36', !data.opening.some(x => x.productId === p.id) && '!border-warn/60')}
                min={addDays(TODAY, 1)}
                value={expiry[p.id] ?? data.opening.find(x => x.productId === p.id)?.expiryDate ?? ''}
                onChange={e => onExpiry({ ...expiry, [p.id]: e.target.value })}
              />
            ) : (
              dim('')
            ),
        },
      ]}
    />
  );
}
const onlyFilled = (x: Record<string, string>) => Object.fromEntries(Object.entries(x).filter(([, v]) => v));
const inStock = (db: DB, id: string) =>
  db.batches.some(b => b.productId === id) || !!db.pendingStock?.some(x => x.productId === id);
