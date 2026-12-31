import { useNavigate } from 'react-router-dom';
import { CalendarClock, CalendarPlus, PackagePlus } from 'lucide-react';
import { useDB, useMay } from '../../data/store';
import { Badge, Button, Card, CardHeader, Empty, Progress, cn, PageLink } from '../../components/ui';
import { ProductIcon } from '../../components/brand';
import { BUCKET_LABEL, BUCKET_TONE, expiryRows } from '../../lib/selectors';
import { arCartons, arDays, arItems, batchWord } from '../../lib/ar';
import { fmtDate } from '../../lib/dates';
import { money0 } from '../../lib/format';
import { sumBy } from '../../lib/num';

const BUCKETS = ['expired', 'd30', 'd60', 'd90'] as const;
export function ExpiryCard() {
  const db = useDB(),
    nav = useNavigate(),
    may = useMay(),
    rows = expiryRows(db),
    pending = db.pendingStock?.length ?? 0;
  return (
    <Card>
      <CardHeader
        icon={<CalendarClock className="h-4 w-4" />}
        title="تواريخ الصلاحية"
        sub="كل دفعة موجودة بالمستودع مرتبة حسب الأقرب انتهاءً"
        actions={
          <Button op="inventory.view" size="sm" variant="soft" onClick={() => nav('/inventory/expiry')}>
            مركز الصلاحيات
          </Button>
        }
      />
      {pending > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-warn-bg px-3.5 py-3">
          <CalendarPlus className="h-5 w-5 shrink-0 text-warn" />
          <div className="min-w-0 flex-1 text-sm">
            <b className="font-semibold">{arItems(pending)}</b> بكمية {arCartons(sumBy(db.pendingStock!, x => x.qty))} تنتظر تاريخ
            الصلاحية
          </div>
          <Button op="stockOpening" size="sm" variant="dark" onClick={() => nav('/inventory/receive')}>
            كتابة التواريخ
          </Button>
        </div>
      )}
      {!rows.length ? (
        !pending && (
          <>
            <Empty title="لا توجد بضاعة في المستودع" sub="تدخل كل كمية مع تاريخ انتهائها، ويرتبها النظام حسب الأقرب" />
            <div className="-mt-4 flex justify-center pb-4">
              <Button
                op="stockOpening"
                variant="primary"
                icon={<PackagePlus className="h-4 w-4" />}
                onClick={() => nav('/inventory/receive')}
              >
                استلام بضاعة
              </Button>
            </div>
          </>
        )
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            {BUCKETS.map(b => {
              const list = rows.filter(r => r.bucket === b);
              return (
                <div
                  key={b}
                  className={cn(
                    'rounded-xl p-3',
                    { bad: 'bg-bad-bg', warn: 'bg-warn-bg', gold: 'bg-gold-50', info: '', ok: '' }[BUCKET_TONE[b]],
                  )}
                >
                  <div className="text-2xs text-ink-2">{BUCKET_LABEL[b]}</div>
                  <div className="mt-1 text-xl font-semibold tabular-nums">
                    {list.length} <span className="text-xs font-normal text-ink-3">{batchWord(list.length)}</span>
                  </div>
                  <div className="text-2xs text-ink-3 tabular-nums">
                    {arCartons(sumBy(list, x => x.b.qty))}
                    {may('cost') && ` · ${money0(sumBy(list, x => x.b.qty * x.b.unitCost))} ر.س`}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="divide-y divide-line">
            {rows.slice(0, 6).map(r => (
              <PageLink
                key={r.b.id}
                to="/inventory/expiry"
                className="flex w-full items-center gap-3 py-2 text-right"
                look="hover:bg-canvas/60"
              >
                <ProductIcon icon={r.p.icon} color={r.p.color} color2={r.p.color2} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{r.p.name}</div>
                  <div className="truncate text-2xs text-ink-3">
                    <span className="num">{r.b.lot}</span> · <span className="num">{r.b.location}</span>
                  </div>
                </div>
                <div className="hidden w-32 md:block">
                  <Progress value={r.consumed} tone={BUCKET_TONE[r.bucket] as 'bad'} />
                  <div className="mt-1 text-[9.5px] text-ink-4">مضى {Math.round(r.consumed * 100)}% من العمر</div>
                </div>
                <div className="w-16 shrink-0 text-left text-xs tabular-nums max-sm:hidden">{arCartons(r.b.qty)}</div>
                <div className="w-28 shrink-0 text-left">
                  <div className="text-xs font-semibold">{fmtDate(r.b.expiryDate)}</div>
                  <Badge tone={BUCKET_TONE[r.bucket]}>
                    {r.days <= 0 ? `منتهية منذ ${arDays(-r.days)}` : `باقي ${arDays(r.days)}`}
                  </Badge>
                </div>
              </PageLink>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
