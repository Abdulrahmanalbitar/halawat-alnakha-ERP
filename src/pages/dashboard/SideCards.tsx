import { useNavigate } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { useDB } from '../../data/store';
import { agingBuckets } from '../../data/engine';
import { AIBadge, Badge, Button, Card, CardHeader, PageLink } from '../../components/ui';
import { CAT, Donut, Legend, Sparkline } from '../../components/charts';
import { SuggestionCard } from '../../components/ai';
import { ProductIcon } from '../../components/brand';
import { cashPosition, docExpiry, salesByDay } from '../../lib/selectors';
import { lowStock, stateLabel } from '../../lib/stock';
import { arCartons, arCount, arDays } from '../../lib/ar';
import { money, money0, pct } from '../../lib/format';

const soonDocs = (db: ReturnType<typeof useDB>, days: number) =>
  db.compliance
    .map(d => ({ d, ...docExpiry(d) }))
    .filter(x => x.days <= days)
    .sort((a, b) => a.days - b.days);

/** The assistant's suggestions waiting for a decision. */
export function Brief() {
  const db = useDB(),
    nav = useNavigate(),
    sug = db.suggestions.filter(x => x.status === 'pending'),
    docs = soonDocs(db, 15).length;
  return (
    <div className="rounded-2xl bg-ai-bg p-4">
      <div className="flex items-center justify-between">
        <AIBadge>موجز العمليات</AIBadge>
        <span className="text-2xs text-ink-3">من بيانات النظام الآن</span>
      </div>
      <div className="mt-2.5 text-[17px] font-semibold leading-7">
        {sug.length
          ? arCount(sug.length, ['قرار واحد بانتظارك', 'قراران بانتظارك', 'قرارات بانتظارك', 'قراراً بانتظارك'])
          : 'لا قرارات بانتظارك'}
        {docs > 0 && `، و${arCount(docs, ['وثيقة واحدة تحتاج', 'وثيقتان تحتاجان', 'وثائق تحتاج', 'وثيقة تحتاج'])} تجديداً قريباً`}.
      </div>
      <div className="mt-3 space-y-2">
        {sug.slice(0, 4).map((x, i) => (
          <SuggestionCard key={x.id} s={x} index={i + 1} compact={i > 1} />
        ))}
      </div>
      {sug.length > 4 && (
        <button onClick={() => nav('/assistant')} className="mt-3 w-full text-center text-xs font-medium text-ai">
          عرض باقي الاقتراحات ({sug.length - 4})
        </button>
      )}
    </div>
  );
}
export function CashCard() {
  const db = useDB(),
    cash = cashPosition(db),
    days = salesByDay(db, 14);
  return (
    <Card>
      <CardHeader
        icon={<Wallet className="h-4 w-4" />}
        title="النقد والبنوك"
        sub={`${money(cash.total)} ر.س`}
        actions={days.some(d => d.total) && <Sparkline values={days.map(d => d.total)} />}
      />
      {cash.rows.map(r => (
        <PageLink
          key={r.code}
          to={`/finance/ledger/${r.code}`}
          className="flex w-full items-center justify-between border-t border-line py-2 text-sm"
          look="hover:bg-canvas/60"
        >
          <span className="text-ink-2">{r.name}</span>
          <span className="font-medium tabular-nums">{money(r.balance)}</span>
        </PageLink>
      ))}
    </Card>
  );
}
export function AgingCard() {
  const db = useDB(),
    nav = useNavigate(),
    x = agingBuckets(db),
    parts = [
      { label: 'غير مستحق', value: x.current, color: CAT[3] },
      { label: '1-30 يوم', value: x.d30, color: CAT[1] },
      { label: '31-60 يوم', value: x.d60, color: CAT[2] },
      { label: 'أكثر من 60', value: x.d90 + x.d90p, color: CAT[0] },
    ];
  if (!x.total) return null;
  return (
    <Card>
      <CardHeader
        title="أعمار ذمم العملاء"
        sub={`${money0(x.total)} ر.س`}
        actions={
          <Button op="customers.view" size="sm" onClick={() => nav('/customers/collection')}>
            التحصيل
          </Button>
        }
      />
      <div className="flex items-center gap-5">
        <Donut
          size={124}
          segments={parts}
          center={
            <>
              <div className="text-2xs text-ink-3">متأخر</div>
              <div className="text-base font-semibold">{pct(1 - x.current / x.total, 0)}</div>
            </>
          }
        />
        <Legend
          className="flex-1 !flex-col !items-start !gap-y-2"
          items={parts.map(p => ({ label: p.label, color: p.color, value: money0(p.value) }))}
        />
      </div>
    </Card>
  );
}
export function LowStockCard() {
  const nav = useNavigate(),
    low = lowStock(useDB());
  if (!low.length) return null;
  return (
    <Card>
      <CardHeader
        title="أصناف تحتاج إعادة طلب"
        sub="وصلت حد التنبيه، أو تنفد خلال أسبوعين"
        actions={
          <Button op="poAdd" size="sm" onClick={() => nav('/purchasing/orders?new=1')}>
            طلب شراء
          </Button>
        }
      />
      <div className="space-y-2.5">
        {low.slice(0, 6).map(x => (
          <PageLink
            key={x.p.id}
            to={`/inventory/products/${x.p.id}`}
            className="flex w-full items-center gap-2.5 text-right"
            look="hover:text-plum-700"
          >
            <ProductIcon icon={x.p.icon} color={x.p.color} color2={x.p.color2} size={30} />
            <span className="min-w-0 flex-1 truncate text-sm">{x.p.name}</span>
            <span className="text-xs text-ink-3 tabular-nums">{arCartons(x.sellable)}</span>
            <Badge tone={x.cover < 5 || !x.sellable ? 'bad' : 'warn'}>
              {x.sellable && x.cover < 14 ? arDays(Math.max(1, Math.floor(x.cover))) : stateLabel(x)}
            </Badge>
          </PageLink>
        ))}
      </div>
      {low.length > 6 && (
        <PageLink to="/inventory/turnover" className="mt-3 block w-full text-center text-xs font-medium">
          كل الأصناف ({low.length})
        </PageLink>
      )}
    </Card>
  );
}
export function DocsCard() {
  const nav = useNavigate(),
    docs = soonDocs(useDB(), 45);
  if (!docs.length) return null;
  return (
    <Card>
      <CardHeader
        title="وثائق قاربت الانتهاء"
        actions={
          <Button op="compliance.view" size="sm" onClick={() => nav('/compliance')}>
            الكل
          </Button>
        }
      />
      <div className="space-y-2">
        {docs.slice(0, 5).map(x => (
          <div key={x.d.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate">{x.d.title}</span>
            <Badge tone={x.tone}>{x.days < 0 ? `منتهية منذ ${arDays(-x.days)}` : `${arDays(x.days)}`}</Badge>
          </div>
        ))}
      </div>
    </Card>
  );
}
