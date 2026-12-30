import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calculator, Check, Clock3, Eye, FileX2 } from 'lucide-react';
import { useDB } from '../../data/store';
import { Badge, Card, CardHeader, cn, DataTable, Empty, Field, KV, NumberInput, PageHeader, Stat } from '../../components/ui';
import { ProductCell } from '../../components/common';
import { SHIP_STATUS } from '../shipments/shared';
import { diffDays, fmtDate } from '../../lib/dates';
import { money, money0, pct } from '../../lib/format';
import { arCount } from '../../lib/ar';

const ICON = {
  ok: <Check className="h-3.5 w-3.5" />,
  review: <Eye className="h-3.5 w-3.5" />,
  pending: <Clock3 className="h-3.5 w-3.5" />,
  missing: <FileX2 className="h-3.5 w-3.5" />,
};
const CLS = {
  ok: 'bg-ok-bg text-ok',
  review: 'bg-warn-bg text-warn',
  pending: 'bg-canvas text-ink-4',
  missing: 'bg-bad-bg text-bad',
};
const LBL = { ok: 'مكتمل', review: 'قيد المراجعة', pending: 'لاحقاً', missing: 'ناقص' };
export default function Customs() {
  const db = useDB(),
    nav = useNavigate();
  const [goods, setGoods] = useState<number | ''>(400000),
    [freight, setFreight] = useState<number | ''>(31000),
    [duty, setDuty] = useState<number | ''>(5),
    [gafta, setGafta] = useState(false);
  const ins = (Number(goods) + Number(freight)) * 0.0035,
    cif = Number(goods) + Number(freight) + ins,
    dutyAmt = gafta ? 0 : cif * (Number(duty) / 100),
    vat = (cif + dutyAmt) * 0.15;
  const active = db.shipments.filter(s => s.status !== 'delivered');
  const done = db.shipments.filter(s => s.stages[6].actual && s.stages[7].actual);
  const hours = done.map(s => (new Date(s.stages[7].actual!).getTime() - new Date(s.stages[6].actual!).getTime()) / 36e5);
  const all = db.shipments.filter(s => s.status === 'delivered');
  const dutyTotal = all.reduce((a, s) => a + (s.costs.find(c => c.key === 'duty')?.amount ?? 0), 0);
  const docs = active[0]?.docs ?? [],
    hs = db.products.filter(p => p.hsCode).slice(0, 8);
  return (
    <div>
      <PageHeader
        crumbs={['المشتريات', 'الجمارك']}
        title="الجمارك والفسح"
        sub="مستندات كل شحنة، حالة الفسح في الحديثة، والرسوم"
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-4">
        <Stat label="شحنات تحت التخليص" value={active.filter(s => s.status === 'customs').length} />
        <Stat
          label="متوسط زمن الفسح"
          value={hours.length ? (hours.reduce((a, b) => a + b, 0) / hours.length).toFixed(0) : '—'}
          unit={hours.length ? 'ساعة' : undefined}
        />
        <Stat
          label="رسوم جمركية مدفوعة"
          value={money0(dutyTotal)}
          unit="ر.س"
          hint={arCount(all.length, ['شحنة', 'شحنتان', 'شحنات', 'شحنة'])}
        />
        <Stat label="مستندات قيد المراجعة" value={active.flatMap(s => s.docs).filter(d => d.status === 'review').length} />
      </Card>
      {!active.length && (
        <Card className="mb-4">
          <Empty
            title="لا توجد شحنات في الطريق"
            sub="عند إضافة شحنة يظهر هنا كل مستند مطلوب للفسح وحالته: الفاتورة التجارية، شهادة المنشأ، الشهادة الصحية، وإذن الاستيراد"
          />
        </Card>
      )}
      <Card className={cn('mb-4', !active.length && 'hidden')}>
        <CardHeader title="مصفوفة المستندات" sub="الشحنات النشطة. اضغط الشحنة لفتح ملفها" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="text-2xs text-ink-3">
                <th className="py-2 text-right font-medium">الشحنة</th>
                {docs.map(d => (
                  <th key={d.key} className="w-[76px] px-1 pb-2 text-center align-bottom font-medium leading-4">
                    {d.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {active.map(s => (
                <tr
                  key={s.id}
                  onClick={() => nav(`/shipments/${s.id}`)}
                  className="cursor-pointer border-t border-line hover:bg-canvas/50"
                >
                  <td className="py-2.5">
                    <div className="num font-semibold">{s.id}</div>
                    <Badge tone={SHIP_STATUS[s.status].tone}>{SHIP_STATUS[s.status].label}</Badge>
                  </td>
                  {s.docs.map(d => (
                    <td key={d.key} className="px-1 text-center">
                      <span
                        title={`${d.label}: ${LBL[d.status]}${d.ref ? ' · ' + d.ref : ''}`}
                        className={cn('inline-flex h-8 w-8 items-center justify-center rounded-lg', CLS[d.status])}
                      >
                        {ICON[d.status]}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex gap-4 text-2xs text-ink-3">
          {(Object.keys(LBL) as (keyof typeof LBL)[]).map(k => (
            <span key={k} className="flex items-center gap-1.5">
              <span className={cn('flex h-5 w-5 items-center justify-center rounded', CLS[k])}>{ICON[k]}</span>
              {LBL[k]}
            </span>
          ))}
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardHeader title="سجل البيانات الجمركية" />
          <DataTable
            rows={db.shipments.filter(s => s.declarationNo)}
            rowKey={s => s.id}
            empty="تظهر هنا بيانات الشحنات بعد تقديمها للجمارك"
            onRow={s => nav(`/shipments/${s.id}`)}
            columns={[
              { key: 'n', header: 'رقم البيان', cell: s => <span className="num font-medium">{s.declarationNo}</span> },
              { key: 's', header: 'الشحنة', cell: s => <span className="num text-xs">{s.id}</span>, sort: s => s.id },
              {
                key: 'd',
                header: 'تاريخ الوصول للمنفذ',
                cell: s => fmtDate(s.stages[6].actual?.slice(0, 10) ?? s.stages[6].planned.slice(0, 10)),
              },
              { key: 'v', header: 'قيمة البضاعة ر.س', align: 'end', cell: s => money0(s.goodsUsd * s.rate) },
              { key: 'du', header: 'الرسوم', align: 'end', cell: s => money0(s.costs.find(c => c.key === 'duty')!.amount) },
              {
                key: 'vat',
                header: 'ضريبة الاستيراد',
                align: 'end',
                cell: s => money0(s.costs.find(c => c.key === 'duty')!.vatRecoverable ?? 0),
              },
              {
                key: 'dl',
                header: 'مدة الرحلة',
                align: 'end',
                cell: s => (s.deliveredDate ? `${diffDays(s.deliveredDate, s.departDate)} أيام` : '—'),
              },
              {
                key: 'st',
                header: 'الحالة',
                cell: s => (
                  <Badge tone={s.status === 'customs' ? 'bad' : 'ok'} dot>
                    {s.status === 'customs' ? 'بانتظار المختبر' : 'تم الفسح'}
                  </Badge>
                ),
              },
            ]}
          />
          {hs.length > 0 && <div className="mt-5 text-xs font-semibold text-ink-3">البنود الجمركية للأصناف</div>}
          <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
            {hs.map(p => (
              <div key={p.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
                <ProductCell p={p} size={28} sub={<span className="num">HS {p.hsCode}</span>} />
                <Badge>{pct(p.dutyRate, 0)}</Badge>
              </div>
            ))}
          </div>
        </Card>
        <Card className="self-start">
          <CardHeader icon={<Calculator className="h-4 w-4" />} title="حاسبة الرسوم" sub="تقدير قبل وصول الشحنة" />
          <div className="space-y-3">
            <Field label="قيمة البضاعة (ر.س)">
              <NumberInput value={goods} onValue={setGoods} />
            </Field>
            <Field label="النقل حتى المنفذ (ر.س)">
              <NumberInput value={freight} onValue={setFreight} />
            </Field>
            <Field label="نسبة الرسم الجمركي %">
              <NumberInput value={duty} onValue={setDuty} disabled={gafta} />
            </Field>
            <label className="flex items-start gap-2 rounded-xl bg-canvas p-3 text-xs leading-5">
              <input
                type="checkbox"
                checked={gafta}
                onChange={e => setGafta(e.target.checked)}
                className="mt-1 accent-plum-800"
              />
              <span>
                إعفاء اتفاقية منطقة التجارة الحرة العربية بشهادة منشأ عربية.{' '}
                <span className="text-ink-3">يتأكد انطباقه مع المخلص الجمركي لكل بند.</span>
              </span>
            </label>
          </div>
          <div className="mt-3 divide-y divide-line">
            <KV k="التأمين 0.35%" v={money(ins)} />
            <KV k="قيمة CIF" v={money(cif)} />
            <KV k="الرسم الجمركي" v={money(dutyAmt)} />
            <KV k="ضريبة القيمة المضافة 15%" v={money(vat)} />
            <KV k={<b className="text-ink">المطلوب للفسح</b>} v={<b>{money(dutyAmt + vat)} ر.س</b>} />
          </div>
        </Card>
      </div>
    </div>
  );
}
