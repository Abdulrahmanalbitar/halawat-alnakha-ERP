import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Info } from 'lucide-react';
import { useDB } from '../../data/store';
import { Badge, Button, Card, DataTable } from '../../components/ui';
import { Sparkline } from '../../components/charts';
import { ProductCell } from '../../components/common';
import { forecast } from '../../lib/forecast';
import { num, pct } from '../../lib/format';
import { arDays } from '../../lib/ar';

const cover = (d: number | null) => (d === null || d > 365 ? '—' : d < 1 ? 'أقل من يوم' : arDays(d));

export function ForecastTab() {
  const db = useDB(),
    nav = useNavigate(),
    rows = useMemo(() => forecast(db), [db]);
  return (
    <>
      <Card className="mb-4 flex items-start gap-3 !bg-ai-bg/60">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-ai" />
        <p className="text-sm text-ink-2">
          التوقع من مبيعات آخر 12 أسبوعاً مع اتجاهها، والكمية المقترحة تغطي مدة التوريد وثلاثة أسابيع أمان. المواسم مثل رمضان
          والمدارس تُضاف عند توفر بيانات سنة كاملة.
        </p>
      </Card>
      <DataTable
        rows={rows}
        rowKey={x => x.product.id}
        pageSize={24}
        rowTo={x => `/inventory/products/${x.product.id}`}
        search={x => x.product.name}
        columns={[
          { key: 'p', header: 'الصنف', cell: x => <ProductCell p={x.product} /> },
          { key: 'w', header: 'آخر 12 أسبوعاً', cell: x => <Sparkline values={x.weekly} width={120} /> },
          {
            key: 't',
            header: 'الاتجاه',
            cell: x => (
              <Badge tone={x.trend > 0.05 ? 'ok' : x.trend < -0.05 ? 'bad' : 'neutral'}>
                {x.trend > 0.05 ? 'صاعد' : x.trend < -0.05 ? 'هابط' : 'ثابت'}
                <span dir="ltr">
                  {x.trend > 0 ? '+' : ''}
                  {pct(x.trend, 0)}
                </span>
              </Badge>
            ),
            sort: x => x.trend,
          },
          { key: 'n', header: 'متوقع 30 يوماً', align: 'end', cell: x => <b>{num(x.next30)}</b>, sort: x => x.next30 },
          { key: 's', header: 'المتاح', align: 'end', cell: x => num(x.stock), sort: x => x.stock },
          {
            key: 'o',
            header: 'ينفد خلال',
            cell: x => {
              const d = x.coverDays ?? 999;
              return <Badge tone={d < 10 ? 'bad' : d < 25 ? 'gold' : 'ok'}>{cover(x.coverDays)}</Badge>;
            },
            sort: x => x.coverDays ?? 999,
          },
          {
            key: 'r',
            header: 'الكمية المقترحة',
            align: 'end',
            cell: x => (x.suggested ? <b className="text-ai">{num(x.suggested)}</b> : '—'),
            sort: x => x.suggested,
          },
        ]}
        toolbar={
          <Button op="poAdd" size="sm" variant="primary" onClick={() => nav('/purchasing/orders?new=1')}>
            أمر شراء
          </Button>
        }
      />
    </>
  );
}
