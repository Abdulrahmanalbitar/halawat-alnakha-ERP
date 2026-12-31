import { arCount, arDays, arItemsAlone } from '../../lib/ar';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutGrid, List, Plus } from 'lucide-react';
import type { Product } from '../../data/types';
import { useDB } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Empty,
  PageHeader,
  Progress,
  SearchInput,
  Segmented,
  Select,
  Stat,
  type Column,
} from '../../components/ui';
import { CsvButton, ProductCell } from '../../components/common';
import { ProductIcon } from '../../components/brand';
import { stockByProduct, velocity } from '../../lib/selectors';
import { productCosts } from '../../lib/stock';
import { TODAY, fmtDate } from '../../lib/dates';
import { money, num, pct } from '../../lib/format';
import { ProductForm } from './ProductForm';

export default function Products() {
  const db = useDB(),
    nav = useNavigate();
  const [mode, setMode] = useState<'grid' | 'list'>('grid');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState(''),
    [add, setAdd] = useState(false);
  const stock = stockByProduct(db),
    vel = velocity(db),
    costs = productCosts(db);
  const cats = [...new Set(db.products.map(p => p.category))];
  const info = useMemo(
    () =>
      new Map(
        db.products.map(p => {
          const bs = db.batches
            .filter(b => b.productId === p.id && b.qty > 0)
            .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
          const s = stock.get(p.id)!,
            v = vel.get(p.id) ?? 0;
          const cost = costs.get(p.id)!;
          return [
            p.id,
            {
              s,
              v,
              cover: v ? s.sellable / v : 999,
              next: bs.find(b => b.expiryDate > TODAY)?.expiryDate,
              cost,
              margin: 1 - cost / p.priceWholesale,
            },
          ] as const;
        }),
      ),
    [db, stock, vel, costs],
  );
  const rows = db.products.filter(
    p =>
      (!cat || p.category === cat) &&
      (!q || `${p.name} ${p.nameEn} ${p.id} ${p.barcode}`.toLowerCase().includes(q.toLowerCase())),
  );
  const cols: Column<Product>[] = [
    {
      key: 'n',
      header: 'الصنف',
      cell: p => (
        <ProductCell
          p={p}
          sub={
            <>
              <span className="num">{p.id}</span> · {p.pack}
            </>
          }
        />
      ),
      sort: p => p.name,
    },
    { key: 'c', header: 'الفئة', hideSm: true, cell: p => p.category, sort: p => p.category },
    {
      key: 'q',
      header: 'المتاح',
      align: 'end',
      cell: p => num(info.get(p.id)!.s.sellable),
      sort: p => info.get(p.id)!.s.sellable,
    },
    {
      key: 'cv',
      header: 'يغطي',
      align: 'end',
      cell: p => {
        const c = info.get(p.id)!.cover;
        return <Badge tone={c < 7 ? 'bad' : c < 21 ? 'warn' : 'ok'}>{c > 365 ? '—' : `${arDays(Math.floor(c))}`}</Badge>;
      },
      sort: p => info.get(p.id)!.cover,
    },
    { key: 'e', header: 'أقرب انتهاء', cell: p => fmtDate(info.get(p.id)!.next), sort: p => info.get(p.id)!.next ?? '9' },
    {
      key: 'co',
      op: 'cost',
      header: 'التكلفة',
      align: 'end',
      cell: p => money(info.get(p.id)!.cost),
      sort: p => info.get(p.id)!.cost,
    },
    { key: 'w', header: 'سعر الجملة', align: 'end', cell: p => money(p.priceWholesale), sort: p => p.priceWholesale },
    { key: 'r', header: 'سعر التجزئة', align: 'end', cell: p => money(p.priceRetail) },
    {
      key: 'm',
      op: 'cost',
      header: 'هامش الجملة',
      align: 'end',
      cell: p => <span className={info.get(p.id)!.margin < 0.15 ? 'text-bad' : 'text-ok'}>{pct(info.get(p.id)!.margin)}</span>,
      sort: p => info.get(p.id)!.margin,
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['المخزون', 'الأصناف']}
        title="الأصناف"
        sub={
          db.products.length
            ? `${arItemsAlone(db.products.length)} في ${arCount(cats.length, ['فئة واحدة', 'فئتين', 'فئات', 'فئة'])}`
            : undefined
        }
        actions={
          <>
            <CsvButton
              name="الأصناف"
              header={['الرقم', 'الاسم', 'الفئة', 'الباركود', 'المتاح', 'سعر الجملة', 'سعر التجزئة', 'التكلفة']}
              rows={() =>
                rows.map(p => [
                  p.id,
                  p.name,
                  p.category,
                  p.barcode,
                  info.get(p.id)!.s.sellable,
                  p.priceWholesale,
                  p.priceRetail,
                  Math.round(info.get(p.id)!.cost * 100) / 100,
                ])
              }
            />
            <Segmented
              value={mode}
              onChange={setMode}
              items={[
                { value: 'grid', label: <LayoutGrid className="h-4 w-4" /> },
                { value: 'list', label: <List className="h-4 w-4" /> },
              ]}
            />
            <Button
              op="purchasing.create|sales.approve"
              variant="primary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setAdd(true)}
            >
              صنف
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Stat label="أصناف نافدة" value={db.products.filter(p => info.get(p.id)!.s.sellable === 0).length} />
        <Stat label="تغطي أقل من 14 يوماً" value={db.products.filter(p => info.get(p.id)!.cover < 14).length} />
        <Stat
          op="cost"
          label="متوسط هامش الجملة"
          value={db.products.length ? pct(db.products.reduce((s, p) => s + info.get(p.id)!.margin, 0) / db.products.length) : '—'}
        />
        <Stat label="كراتين متاحة" value={num(db.products.reduce((s, p) => s + info.get(p.id)!.s.sellable, 0))} />
      </Card>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput className="w-64" value={q} onChange={setQ} placeholder="اسم أو باركود..." />
        <Select className="!h-8 !w-44 !rounded-full" value={cat} onChange={e => setCat(e.target.value)}>
          <option value="">كل الفئات</option>
          {cats.map(c => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </div>
      {!rows.length ? (
        <Card>
          <Empty
            title={db.products.length ? 'لا توجد أصناف بهذه الشروط' : 'لا توجد أصناف بعد'}
            sub={db.products.length ? undefined : 'أضف أول صنف، أو استورد القائمة من ملف إكسل'}
          />
        </Card>
      ) : mode === 'list' ? (
        <DataTable
          empty="لا توجد أصناف بهذا الاختيار"
          rows={rows}
          columns={cols}
          rowKey={p => p.id}
          rowTo={p => `/inventory/products/${p.id}`}
          pageSize={24}
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5 xl:grid-cols-4">
          {rows.map(p => {
            const x = info.get(p.id)!;
            return (
              <button
                key={p.id}
                onClick={() => nav(`/inventory/products/${p.id}`)}
                className="group rounded-2xl border border-line bg-white p-3 text-right transition-shadow hover:shadow-pop"
              >
                <div
                  className="relative flex h-28 items-center justify-center rounded-xl"
                  style={{ background: `linear-gradient(135deg, ${p.color}1f, ${p.color2}33)` }}
                >
                  <div className="transition-transform group-hover:scale-110">
                    <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={74} />
                  </div>
                  {x.cover < 14 && (
                    <Badge className="absolute end-2 top-2" tone={x.s.sellable === 0 ? 'bad' : 'warn'}>
                      {x.s.sellable === 0 ? 'نافد' : `يكفي ${arDays(Math.floor(x.cover))}`}
                    </Badge>
                  )}
                </div>
                <div className="mt-2.5 truncate text-sm font-semibold">{p.name}</div>
                <div className="truncate text-2xs text-ink-3">{p.pack}</div>
                <div className="mt-2 flex items-end justify-between">
                  <div>
                    <span className="text-base font-semibold tabular-nums">{money(p.priceWholesale)}</span>
                    <span className="ms-1 text-2xs text-ink-3">ر.س للكرتونة</span>
                  </div>
                  <span className="text-2xs text-ink-3 tabular-nums">{num(x.s.sellable)} متاح</span>
                </div>
                <Progress
                  className="mt-2"
                  height={4}
                  value={Math.min(1, x.s.sellable / Math.max(1, p.minStock * 3))}
                  tone={x.cover < 7 ? 'bad' : x.cover < 21 ? 'warn' : 'ok'}
                />
                <div className="mt-1.5 text-2xs text-ink-3">
                  أقرب انتهاء: <b className="text-ink">{fmtDate(x.next)}</b>
                </div>
              </button>
            );
          })}
        </div>
      )}
      {add && <ProductForm onClose={() => setAdd(false)} onSaved={id => nav(`/inventory/products/${encodeURIComponent(id)}`)} />}
    </div>
  );
}
