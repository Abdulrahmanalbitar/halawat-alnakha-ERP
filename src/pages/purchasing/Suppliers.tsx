import { arDays } from '../../lib/ar';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Pencil, Plus, Star, Wallet } from 'lucide-react';
import type { Supplier } from '../../data/types';
import { useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  Empty,
  initials,
  KV,
  PageHeader,
  Progress,
  Section,
  Segmented,
  Stat,
  PageLink,
} from '../../components/ui';
import { ProductCell } from '../../components/common';
import { billsOut, suppBalances } from '../../lib/selectors';
import { TODAY, fmtDate } from '../../lib/dates';
import { compact, money, money0, pct } from '../../lib/format';
import { SUP_KIND } from './kinds';
import { SupplierForm } from './SupplierForm';
import { r2, sumBy } from '../../lib/num';
import { openAdvances } from '../../data/engine';
import { BillDrawer } from '../finance/BillDrawer';

export default function Suppliers() {
  const db = useDB(),
    nav = useNavigate();
  const [k, setK] = useState<'goods' | 'other'>('goods');
  const [id, setId] = useState<string | null>(null),
    [billId, setBillId] = useState<string>(),
    [form, setForm] = useState<Supplier | 'new' | null>(null);
  const bal = suppBalances(db),
    out = billsOut(db),
    s = db.suppliers.find(x => x.id === id);
  const spent = (sid: string) =>
    sumBy(
      db.bills.filter(b => b.supplierId === sid && !b.cancelled),
      b => b.amount + b.vat - (b.credited ?? 0),
    );
  const ahead = s ? r2(sumBy(openAdvances(db, s.id), v => v.unallocated)) : 0;
  const rows = db.suppliers.filter(x => (k === 'goods') === (x.kind === 'goods')),
    rated = db.suppliers.filter(x => x.kind === 'goods' && x.rating > 0);
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'الموردون']}
        title="الموردون"
        sub="مصانع سوريا والناقلون والمخلصون، مع تقييم الأداء والرصيد"
        actions={
          <>
            <Segmented
              value={k}
              onChange={setK}
              items={[
                { value: 'goods', label: 'المصانع' },
                { value: 'other', label: 'الناقلون والخدمات' },
              ]}
            />
            <Button op="supplierSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm('new')}>
              مورد
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Stat label="المستحق للموردين" value={compact([...bal.values()].reduce((a, b) => a + b, 0))} unit="ر.س" />
        <Stat
          label="مشتريات بضاعة منذ البداية"
          value={compact(db.suppliers.filter(x => x.kind === 'goods').reduce((a, x) => a + spent(x.id), 0))}
          unit="ر.س"
        />
        <Stat
          label="متوسط الالتزام بالموعد"
          value={rated.length ? pct(rated.reduce((a, x) => a + x.onTimePct, 0) / rated.length, 0) : '—'}
        />
        <Stat
          label="فواتير متأخرة السداد"
          value={db.bills.filter(b => (out.get(b.id) ?? 0) > 0.01 && b.dueDate < TODAY).length}
        />
      </Card>
      {!rows.length && (
        <Card>
          <Empty
            title={k === 'goods' ? 'لا توجد مصانع بعد' : 'لا يوجد ناقلون أو مزودو خدمات بعد'}
            sub="أضف المورد مرة واحدة ثم سجل فواتيره واستلاماته"
          />
        </Card>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(x => (
          <button
            key={x.id}
            onClick={() => setId(x.id)}
            className="rounded-2xl border border-line bg-white p-4 text-right transition-shadow hover:shadow-pop"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <Avatar text={initials(x.name)} size={38} />
                <div>
                  <div className="font-semibold">{x.name}</div>
                  <div className="flex items-center gap-1 text-2xs text-ink-3">
                    <MapPin className="h-3 w-3" />
                    {[x.city, x.country].filter(Boolean).join('، ')}
                  </div>
                </div>
              </div>
              {x.rating > 0 ? (
                <Badge tone="gold">
                  <Star className="h-3 w-3" />
                  {x.rating.toFixed(1)}
                </Badge>
              ) : (
                <Badge>بدون تقييم</Badge>
              )}
            </div>
            <div className="mt-4 space-y-2">
              {(x.rating > 0
                ? ([
                    ['الالتزام بالموعد', x.onTimePct],
                    ['الجودة', x.qualityPct],
                  ] as const)
                : []
              ).map(([l, v]) => (
                <div key={l}>
                  <div className="mb-1 flex justify-between text-2xs text-ink-3">
                    <span>{l}</span>
                    <b className="text-ink">{pct(v, 0)}</b>
                  </div>
                  <Progress value={v} height={4} tone={v >= 0.85 ? 'ok' : v >= 0.76 ? 'warn' : 'bad'} />
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-end justify-between border-t border-line pt-3">
              <div>
                <div className="text-2xs text-ink-3">الرصيد المستحق</div>
                <div className="font-semibold tabular-nums">{money0(bal.get(x.id) ?? 0)} ر.س</div>
              </div>
              {x.leadDays > 0 && (
                <div className="text-left">
                  <div className="text-2xs text-ink-3">زمن التوريد</div>
                  <div className="text-sm">{arDays(x.leadDays)}</div>
                </div>
              )}
            </div>
          </button>
        ))}
      </div>
      {s && (
        <Drawer
          open
          onClose={() => setId(null)}
          width={600}
          title={s.name}
          sub={[SUP_KIND[s.kind], [s.city, s.country].filter(Boolean).join('، ')].filter(Boolean).join(' · ')}
          footer={
            <>
              <Button op="supplierSave" icon={<Pencil className="h-4 w-4" />} onClick={() => setForm(s)}>
                تعديل
              </Button>
              <Button
                op="voucher"
                variant="primary"
                icon={<Wallet className="h-4 w-4" />}
                onClick={() => nav(`/finance/vouchers/new?kind=payment&party=${s.id}`)}
              >
                سند صرف للمورد
              </Button>
            </>
          }
        >
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['الرصيد', `${money0(bal.get(s.id) ?? 0)}`],
              ['إجمالي التعامل', compact(spent(s.id))],
              ['التقييم', s.rating ? s.rating.toFixed(1) : '—'],
            ].map(([a, b]) => (
              <div key={a} className="rounded-xl bg-canvas py-3">
                <div className="text-2xs text-ink-3">{a}</div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums">{b}</div>
              </div>
            ))}
          </div>
          <Section title="بيانات التعامل">
            <div className="divide-y divide-line">
              <KV k="جهة الاتصال" v={s.contact || '—'} />
              <KV k="الهاتف" v={<span className="num">{s.phone || '—'}</span>} />
              <KV k="العملة" v={s.currency === 'USD' ? 'دولار أمريكي' : 'ريال سعودي'} />
              <KV k="شروط الدفع" v={s.paymentTerms || '—'} />
              <KV k="متعامل منذ" v={s.since || '—'} />
              {ahead > 0 && <KV k="دفعات مقدمة لم تُخصم" v={`${money(ahead)} ر.س`} />}
            </div>
          </Section>
          {s.kind === 'goods' && (
            <Section title="الأصناف">
              <div className="grid grid-cols-2 gap-2">
                {db.products
                  .filter(p => p.supplierId === s.id)
                  .map(p => (
                    <PageLink
                      key={p.id}
                      to={`/inventory/products/${p.id}`}
                      className="rounded-xl border border-line p-2 text-right"
                      look="hover:bg-canvas/60"
                    >
                      <ProductCell p={p} size={28} sub={p.costUsd ? `${money(p.costUsd)} دولار` : undefined} />
                    </PageLink>
                  ))}
              </div>
            </Section>
          )}
          <Section title="الفواتير">
            <DataTable
              rows={db.bills
                .filter(b => b.supplierId === s.id)
                .slice()
                .reverse()}
              empty="لا توجد فواتير من هذا المورد بعد"
              rowKey={b => b.id}
              onRow={b => setBillId(b.id)}
              pageSize={8}
              dense
              columns={[
                { key: 'r', header: 'المرجع', cell: b => <span className="num text-xs font-medium">{b.ref}</span> },
                { key: 'd', header: 'التاريخ', cell: b => fmtDate(b.date) },
                { key: 'a', header: 'المبلغ', align: 'end', cell: b => money(b.amount + b.vat) },
                {
                  key: 'o',
                  header: 'المتبقي',
                  align: 'end',
                  cell: b => {
                    const o = out.get(b.id) ?? 0;
                    return o > 0.01 ? (
                      <Badge tone={b.dueDate < TODAY ? 'bad' : 'warn'}>{money(o)}</Badge>
                    ) : (
                      <Badge tone={b.cancelled ? 'neutral' : 'ok'}>{b.cancelled ? 'ملغاة' : 'مسددة'}</Badge>
                    );
                  },
                },
              ]}
            />
          </Section>
        </Drawer>
      )}
      {billId && <BillDrawer id={billId} onClose={() => setBillId(undefined)} />}
      {form && <SupplierForm supplier={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}
