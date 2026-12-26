import { arDays } from '../../lib/ar';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Star, Wallet } from 'lucide-react';
import type { Supplier } from '../../data/types';
import { useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  initials,
  KV,
  PageHeader,
  Progress,
  Section,
  Segmented,
  Stat,
} from '../../components/ui';
import { ProductCell } from '../../components/common';
import { billsOut, suppBalances } from '../../lib/selectors';
import { TODAY, fmtDate } from '../../lib/dates';
import { compact, money, money0, pct } from '../../lib/format';

export const SUP_KIND: Record<Supplier['kind'], string> = {
  goods: 'مصنع',
  carrier: 'ناقل',
  customs: 'مخلص جمركي',
  services: 'خدمات',
  landlord: 'مؤجر',
  utility: 'مرافق',
  fuel: 'وقود',
  insurance: 'تأمين',
};
export default function Suppliers() {
  const db = useDB(),
    nav = useNavigate();
  const [k, setK] = useState<'goods' | 'other'>('goods');
  const [id, setId] = useState<string | null>(null);
  const bal = suppBalances(db),
    out = billsOut(db),
    s = db.suppliers.find(x => x.id === id);
  const spent = (sid: string) => db.bills.filter(b => b.supplierId === sid).reduce((a, b) => a + b.amount + b.vat, 0);
  const rows = db.suppliers.filter(x => (k === 'goods') === (x.kind === 'goods'));
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'الموردون']}
        title="الموردون"
        sub="مصانع سوريا والناقلون والمخلصون، مع تقييم الأداء والرصيد"
        actions={
          <Segmented
            value={k}
            onChange={setK}
            items={[
              { value: 'goods', label: 'المصانع' },
              { value: 'other', label: 'الناقلون والخدمات' },
            ]}
          />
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
          value={pct(
            db.suppliers.filter(x => x.kind === 'goods').reduce((a, x) => a + x.onTimePct, 0) /
              db.suppliers.filter(x => x.kind === 'goods').length,
            0,
          )}
        />
        <Stat
          label="فواتير متأخرة السداد"
          value={db.bills.filter(b => (out.get(b.id) ?? 0) > 0.01 && b.dueDate < TODAY).length}
        />
      </Card>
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
                    {x.city}، {x.country}
                  </div>
                </div>
              </div>
              <Badge tone="gold">
                <Star className="h-3 w-3" />
                {x.rating.toFixed(1)}
              </Badge>
            </div>
            <div className="mt-4 space-y-2">
              {(
                [
                  ['الالتزام بالموعد', x.onTimePct],
                  ['الجودة', x.qualityPct],
                ] as const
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
              <div className="text-left">
                <div className="text-2xs text-ink-3">زمن التوريد</div>
                <div className="text-sm">{arDays(x.leadDays)}</div>
              </div>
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
          sub={`${SUP_KIND[s.kind]} · ${s.city}، ${s.country}`}
          footer={
            <Button
              variant="primary"
              icon={<Wallet className="h-4 w-4" />}
              onClick={() => nav(`/finance/vouchers/new?kind=payment&party=${s.id}`)}
            >
              سند صرف للمورد
            </Button>
          }
        >
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['الرصيد', `${money0(bal.get(s.id) ?? 0)}`],
              ['إجمالي التعامل', compact(spent(s.id))],
              ['التقييم', s.rating.toFixed(1)],
            ].map(([a, b]) => (
              <div key={a} className="rounded-xl bg-canvas py-3">
                <div className="text-2xs text-ink-3">{a}</div>
                <div className="mt-0.5 text-lg font-semibold tabular-nums">{b}</div>
              </div>
            ))}
          </div>
          <Section title="بيانات التعامل">
            <div className="divide-y divide-line">
              <KV k="جهة الاتصال" v={s.contact} />
              <KV k="الهاتف" v={<span className="num">{s.phone}</span>} />
              <KV k="العملة" v={s.currency === 'USD' ? 'دولار أمريكي' : 'ريال سعودي'} />
              <KV k="شروط الدفع" v={s.paymentTerms} />
              <KV k="متعامل منذ" v={s.since} />
            </div>
          </Section>
          {s.kind === 'goods' && (
            <Section title="الأصناف">
              <div className="grid grid-cols-2 gap-2">
                {db.products
                  .filter(p => p.supplierId === s.id)
                  .map(p => (
                    <button
                      key={p.id}
                      onClick={() => nav(`/inventory/products/${p.id}`)}
                      className="rounded-xl border border-line p-2 text-right hover:bg-canvas/60"
                    >
                      <ProductCell p={p} size={28} sub={`${money(p.costUsd)} دولار`} />
                    </button>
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
              rowKey={b => b.id}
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
                      <Badge tone="ok">مسددة</Badge>
                    );
                  },
                },
              ]}
            />
          </Section>
        </Drawer>
      )}
    </div>
  );
}
