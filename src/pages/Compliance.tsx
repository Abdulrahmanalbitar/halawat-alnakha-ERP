import { useMemo, useState } from 'react';
import { BadgeCheck, Car, FileText, HeartPulse, IdCard, Landmark, Plus, RefreshCw, ShieldCheck, Truck } from 'lucide-react';
import type { ComplianceDoc } from '../data/types';
import { useAct, useDB } from '../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  DataTable,
  Empty,
  Field,
  Input,
  Modal,
  PageHeader,
  Segmented,
  Stat,
} from '../components/ui';
import { CsvButton } from '../components/common';
import { ModuleSuggestions } from '../components/ai';
import { docExpiry, empMap, supplierMap } from '../lib/selectors';
import { TODAY, addDays, diffDays, fmtDate, fmtMonth, monthKey } from '../lib/dates';
import { arDays } from '../lib/ar';
import { DocForm } from './DocForm';

const ICON: Record<string, typeof FileText> = {
  'سجل تجاري': Landmark,
  'رخصة بلدية': Landmark,
  'الدفاع المدني': ShieldCheck,
  'الغذاء والدواء': BadgeCheck,
  إقامات: IdCard,
  'شهادات صحية': HeartPulse,
  مركبات: Car,
  'شهادات الموردين': Truck,
};
export default function Compliance() {
  const db = useDB(),
    act = useAct(),
    em = empMap(db),
    sm = supplierMap(db);
  const [f, setF] = useState<'all' | 'expired' | 'd30' | 'd90'>('all'),
    [kind, setKind] = useState(''),
    [ren, setRen] = useState<ComplianceDoc | null>(null),
    [nd, setNd] = useState(''),
    [form, setForm] = useState<ComplianceDoc | true | null>(null);
  // Papers of people and vehicles are edited on their own cards
  const own = (d: ComplianceDoc) => !em.has(d.entity) && !db.vehicles.some(v => v.id === d.entity);
  const all = useMemo(() => db.compliance.map(d => ({ d, ...docExpiry(d) })).sort((a, b) => a.days - b.days), [db]);
  const n = {
    expired: all.filter(x => x.days < 0).length,
    d30: all.filter(x => x.days >= 0 && x.days <= 30).length,
    d90: all.filter(x => x.days > 30 && x.days <= 90).length,
  };
  const rows = all.filter(
    x =>
      (!kind || x.d.kind === kind) &&
      (f === 'all' || (f === 'expired' ? x.days < 0 : f === 'd30' ? x.days >= 0 && x.days <= 30 : x.days > 30 && x.days <= 90)),
  );
  const kinds = [...new Set(db.compliance.map(d => d.kind))]
    .map(k => {
      const l = all.filter(x => x.d.kind === k);
      return { k, n: l.length, bad: l.filter(x => x.days <= 30).length, next: l[0] };
    })
    .sort((a, b) => b.bad - a.bad || a.next.days - b.next.days);
  const months = Array.from({ length: 12 }, (_, i) => monthKey(addDays(`${TODAY.slice(0, 7)}-15`, Math.round(i * 30.44)))).map(
      m => ({ m, l: all.filter(x => monthKey(x.d.expiryDate) === m && x.days >= 0) }),
    ),
    mx = Math.max(...months.map(x => x.l.length), 1);
  const who = (e: string) => em.get(e)?.name ?? sm.get(e)?.name ?? db.vehicles.find(v => v.id === e)?.plate ?? e;
  const start = (d: ComplianceDoc) => {
    setRen(d);
    setNd(
      addDays(d.expiryDate > TODAY ? d.expiryDate : TODAY, Math.max(365, Math.min(1095, diffDays(d.expiryDate, d.issueDate)))),
    );
  };
  return (
    <div>
      <PageHeader
        crumbs={['الامتثال والوثائق']}
        title="مركز صلاحيات الوثائق"
        sub="تراخيص الشركة والإقامات والشهادات الصحية والمركبات وشهادات الموردين"
        actions={
          <>
            <CsvButton
              name={`الوثائق-${TODAY}`}
              header={['الوثيقة', 'النوع', 'الرقم', 'الجهة', 'تخص', 'الانتهاء', 'باقي (يوم)', 'المسؤول']}
              rows={() =>
                rows.map(x => [x.d.title, x.d.kind, x.d.ref, x.d.authority, who(x.d.entity), x.d.expiryDate, x.days, x.d.owner])
              }
            />
            <Button op="docSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm(true)}>
              وثيقة
            </Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Stat label="منتهية" value={<span className={n.expired ? 'text-bad' : ''}>{n.expired}</span>} />
            <Stat label="خلال 30 يوماً" value={<span className="text-warn">{n.d30}</span>} />
            <Stat label="31 - 90 يوماً" value={n.d90} />
            <Stat label="كل الوثائق" value={all.length} />
          </div>
          <div className="mt-5 grid grid-cols-6 gap-2 md:grid-cols-12">
            {months.map((x, i) => (
              <div key={x.m} className="text-center">
                <div className="flex h-20 items-end justify-center rounded-lg bg-canvas">
                  <div
                    className={cn('w-full rounded-lg', i < 1 ? 'bg-bad' : i < 3 ? 'bg-gold-400' : 'bg-plum-300')}
                    style={{ height: `${(x.l.length / mx) * 100}%`, minHeight: x.l.length ? 6 : 0 }}
                    title={x.l.map(y => y.d.title).join('\n')}
                  />
                </div>
                <div className="mt-1 text-xs font-semibold">{x.l.length || ''}</div>
                <div className="text-[10px] text-ink-3">{fmtMonth(x.m).split(' ')[0]}</div>
              </div>
            ))}
          </div>
        </Card>
        <ModuleSuggestions module="compliance" />
      </div>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {kinds.map(k => {
          const I = ICON[k.k] ?? FileText;
          return (
            <button
              key={k.k}
              onClick={() => setKind(kind === k.k ? '' : k.k)}
              className={cn(
                'flex shrink-0 items-center gap-2.5 rounded-2xl border bg-white px-3.5 py-2.5 text-right',
                kind === k.k ? 'border-plum-800 ring-1 ring-plum-800' : 'border-line hover:shadow-card',
              )}
            >
              <span
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-xl',
                  k.bad ? 'bg-bad-bg text-bad' : 'bg-ok-bg text-ok',
                )}
              >
                <I className="h-4 w-4" />
              </span>
              <span>
                <span className="block whitespace-nowrap text-xs font-semibold">{k.k}</span>
                <span className="block whitespace-nowrap text-2xs text-ink-3">
                  {k.bad ? `${k.bad} من ${k.n} عاجلة` : `${k.n} سارية`}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <DataTable
        rows={rows}
        rowKey={x => x.d.id}
        onRow={x => own(x.d) && setForm(x.d)}
        pageSize={15}
        empty={
          all.length ? (
            'لا توجد وثائق بهذه الشروط'
          ) : (
            <Empty
              title="لا توجد وثائق بعد"
              sub="أضف السجل التجاري ورخصة المستودع وتراخيص الغذاء والدواء وعقد الإيجار ليصلك تنبيه قبل انتهائها"
              action={
                <Button op="docSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm(true)}>
                  إضافة وثيقة
                </Button>
              }
            />
          )
        }
        search={x => `${x.d.title} ${x.d.ref} ${x.d.kind} ${who(x.d.entity)}`}
        rowClass={x => (x.days < 0 ? 'bg-bad-bg/30' : '')}
        toolbar={
          <Segmented
            size="sm"
            value={f}
            onChange={setF}
            items={[
              { value: 'all', label: 'الكل' },
              { value: 'expired', label: 'منتهية' },
              { value: 'd30', label: '30 يوماً' },
              { value: 'd90', label: '90 يوماً' },
            ]}
          />
        }
        columns={[
          {
            key: 't',
            header: 'الوثيقة',
            cell: x => (
              <div>
                <div className="font-medium">{x.d.title}</div>
                <div className="text-2xs text-ink-3">
                  <span className="num">{x.d.ref}</span>
                </div>
              </div>
            ),
            sort: x => x.d.title,
          },
          { key: 'k', header: 'النوع', cell: x => <Badge>{x.d.kind}</Badge> },
          { key: 'a', header: 'الجهة', hideSm: true, cell: x => <span className="text-xs text-ink-3">{x.d.authority}</span> },
          { key: 'e', header: 'تاريخ الانتهاء', cell: x => fmtDate(x.d.expiryDate), sort: x => x.d.expiryDate },
          {
            key: 'd',
            header: 'المتبقي',
            cell: x => (
              <Badge tone={x.tone} dot>
                {x.days < 0 ? `منتهية منذ ${arDays(-x.days)}` : x.days === 0 ? 'تنتهي اليوم' : `باقي ${arDays(x.days)}`}
              </Badge>
            ),
            sort: x => x.days,
          },
          { key: 'o', header: 'المسؤول', cell: x => <span className="text-xs">{x.d.owner}</span> },
          {
            key: 'x',
            header: '',
            cell: x =>
              x.days <= 90 ? (
                <Button
                  op="docRenew"
                  size="sm"
                  variant={x.days <= 30 ? 'primary' : 'soft'}
                  icon={<RefreshCw className="h-3.5 w-3.5" />}
                  onClick={e => {
                    e.stopPropagation();
                    start(x.d);
                  }}
                >
                  تجديد
                </Button>
              ) : null,
          },
        ]}
      />
      {ren && (
        <Modal
          open
          onClose={() => setRen(null)}
          title="تسجيل تجديد"
          sub={ren.title}
          width={400}
          footer={
            <>
              <Button onClick={() => setRen(null)}>إلغاء</Button>
              <Button
                variant="primary"
                disabled={nd <= TODAY}
                onClick={() => {
                  act('docRenew', { id: ren.id, expiryDate: nd });
                  setRen(null);
                }}
              >
                حفظ
              </Button>
            </>
          }
        >
          <CardHeader title={`تنتهي ${fmtDate(ren.expiryDate)}`} sub={`الجهة: ${ren.authority}`} />
          <Field label="تاريخ الانتهاء الجديد">
            <Input type="date" value={nd} onChange={e => setNd(e.target.value)} />
          </Field>
        </Modal>
      )}
      {form && <DocForm doc={form === true ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}
