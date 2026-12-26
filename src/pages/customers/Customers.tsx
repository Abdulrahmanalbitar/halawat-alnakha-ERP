import { arDays } from '../../lib/ar';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import type { Customer, CustomerType } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Field,
  initials,
  Input,
  Modal,
  NumberInput,
  PageHeader,
  Progress,
  Segmented,
  Select,
  Stat,
  type Column,
} from '../../components/ui';
import { Donut, Legend, CAT } from '../../components/charts';
import { CsvButton } from '../../components/common';
import { ModuleSuggestions } from '../../components/ai';
import { agingBuckets } from '../../data/engine';
import { custBalances, memo, outstanding, repMap } from '../../lib/selectors';
import { isValidVatNo } from '../../lib/zatca';
import { TODAY, addDays, diffDays, fmtDateShort } from '../../lib/dates';
import { compact, money, money0, num, pct } from '../../lib/format';

const TYPES: CustomerType[] = ['بقالة', 'تموينات', 'سوبرماركت', 'هايبر ماركت', 'جملة', 'محطة وقود', 'مقصف مدرسي', 'صيدلية'];
function AddCustomer({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate();
  const [f, setF] = useState({
    name: '',
    type: 'بقالة' as CustomerType,
    district: 'العليا',
    phone: '',
    contact: '',
    vatNo: '',
    repId: 'R-02',
  });
  const [lim, setLim] = useState<number | ''>(0),
    [terms, setTerms] = useState<number | ''>(30);
  const dist = [...new Set(db.customers.map(c => c.district))].filter(d => d !== 'المنطقة الصناعية');
  const vatBad = f.vatNo !== '' && !isValidVatNo(f.vatNo);
  const save = () => {
    const near = db.customers.find(c => c.district === f.district)!;
    const id = `C-${String(Math.max(...db.customers.map(c => Number(c.id.slice(2)))) + 1).padStart(4, '0')}`;
    const r = act('customerAdd', {
      id,
      ...f,
      vatNo: f.vatNo || undefined,
      city: near.city,
      lat: near.lat + 0.002,
      lon: near.lon + 0.002,
      creditLimit: Number(lim || 0),
      termsDays: Number(lim) ? Number(terms || 30) : 0,
      priceList:
        f.type === 'هايبر ماركت' || f.type === 'جملة'
          ? 'key'
          : f.type === 'بقالة' || f.type === 'محطة وقود'
            ? 'retail'
            : 'wholesale',
      minShelfPct: f.type === 'هايبر ماركت' ? 66 : 40,
      status: 'new',
      since: TODAY,
      visitDays: [0, 3],
    });
    if (r.ok) {
      onClose();
      nav(`/customers/${id}`);
    }
  };
  const s = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title="عميل جديد"
      width={560}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={!f.name.trim() || vatBad} onClick={save}>
            حفظ العميل
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="اسم المحل أو الشركة" className="col-span-2">
          <Input autoFocus value={f.name} onChange={s('name')} />
        </Field>
        <Field label="النوع">
          <Select value={f.type} onChange={s('type')}>
            {TYPES.map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="الحي">
          <Select value={f.district} onChange={s('district')}>
            {dist.map(t => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="المسؤول">
          <Input value={f.contact} onChange={s('contact')} />
        </Field>
        <Field label="الجوال">
          <Input dir="ltr" value={f.phone} onChange={s('phone')} placeholder="05X XXX XXXX" />
        </Field>
        <Field
          label="الرقم الضريبي"
          className="col-span-2"
          error={vatBad ? '15 رقماً يبدأ وينتهي بـ 3' : undefined}
          hint="اتركه فارغاً لفاتورة مبسطة"
        >
          <Input dir="ltr" value={f.vatNo} onChange={s('vatNo')} />
        </Field>
        <Field label="المندوب">
          <Select value={f.repId} onChange={s('repId')}>
            {db.reps.map(r => (
              <option key={r.id} value={r.id}>
                {r.name} - {r.territory}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="حد الائتمان">
            <NumberInput value={lim} onValue={setLim} />
          </Field>
          <Field label="أيام السداد">
            <NumberInput value={terms} onValue={setTerms} disabled={!Number(lim)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
export default function Customers() {
  const db = useDB(),
    nav = useNavigate(),
    rm = repMap(db);
  const [sp, setSp] = useSearchParams();
  const [f, setF] = useState<'all' | 'overdue' | 'hold' | 'credit'>('all');
  const bal = custBalances(db),
    out = outstanding(db),
    ag = agingBuckets(db);
  const info = memo(db, 'custinfo', () => {
    const m = new Map<string, { sales: number; last: string; overdue: number; maxLate: number; n: number }>();
    const from = addDays(TODAY, -30);
    for (const i of db.invoices) {
      const x = m.get(i.customerId) ?? { sales: 0, last: '', overdue: 0, maxLate: 0, n: 0 };
      if (i.date > from) {
        x.sales += i.net;
        x.n++;
      }
      if (i.date > x.last) x.last = i.date;
      const o = out.get(i.id) ?? 0;
      if (o > 0.01 && i.dueDate < TODAY) {
        x.overdue += o;
        x.maxLate = Math.max(x.maxLate, diffDays(TODAY, i.dueDate));
      }
      m.set(i.customerId, x);
    }
    return m;
  });
  const g = (c: Customer) => info.get(c.id) ?? { sales: 0, last: '', overdue: 0, maxLate: 0, n: 0 };
  const list = db.customers.filter(c => c.id !== 'C-0001');
  const rows = list.filter(
    c => f === 'all' || (f === 'overdue' ? g(c).overdue > 0.01 : f === 'hold' ? c.status === 'hold' : c.creditLimit > 0),
  );
  const seg = [
    { label: 'غير مستحق', value: ag.current, color: CAT[3] },
    { label: '1 - 30 يوماً', value: ag.d30, color: CAT[1] },
    { label: '31 - 60 يوماً', value: ag.d60, color: CAT[2] },
    { label: 'أكثر من 60 يوماً', value: ag.d90 + ag.d90p, color: CAT[0] },
  ];
  const cols: Column<Customer>[] = [
    {
      key: 'n',
      header: 'العميل',
      cell: c => (
        <div className="flex items-center gap-2.5">
          <Avatar text={initials(c.name)} size={30} color="#5A2652" />
          <div>
            <div className="font-medium">{c.name}</div>
            <div className="text-2xs text-ink-3">
              {c.type} · {c.district}
            </div>
          </div>
        </div>
      ),
      sort: c => c.name,
    },
    {
      key: 'r',
      header: 'المندوب',
      hideSm: true,
      cell: c => <span className="text-ink-3">{rm.get(c.repId)?.name}</span>,
      sort: c => c.repId,
    },
    { key: 's', header: 'مشتريات 30 يوم', align: 'end', cell: c => money0(g(c).sales), sort: c => g(c).sales },
    { key: 'l', header: 'آخر شراء', cell: c => fmtDateShort(g(c).last), sort: c => g(c).last },
    { key: 'b', header: 'الرصيد', align: 'end', cell: c => <b>{money(bal.get(c.id) ?? 0)}</b>, sort: c => bal.get(c.id) ?? 0 },
    {
      key: 'u',
      header: 'حد الائتمان',
      width: 150,
      cell: c =>
        c.creditLimit ? (
          <div>
            <div className="flex justify-between text-2xs text-ink-3">
              <span>{money0(c.creditLimit)}</span>
              <span>{pct((bal.get(c.id) ?? 0) / c.creditLimit, 0)}</span>
            </div>
            <Progress
              height={4}
              className="mt-1"
              value={(bal.get(c.id) ?? 0) / c.creditLimit}
              tone={(bal.get(c.id) ?? 0) / c.creditLimit > 0.85 ? 'bad' : 'plum'}
            />
          </div>
        ) : (
          <span className="text-2xs text-ink-4">نقدي</span>
        ),
      sort: c => (c.creditLimit ? (bal.get(c.id) ?? 0) / c.creditLimit : 0),
    },
    {
      key: 'o',
      header: 'متأخر',
      align: 'end',
      cell: c =>
        g(c).overdue > 0.01 ? (
          <span>
            <b className="text-bad">{money0(g(c).overdue)}</b> <span className="text-2xs text-ink-4">{arDays(g(c).maxLate)}</span>
          </span>
        ) : (
          '—'
        ),
      sort: c => g(c).overdue,
    },
    {
      key: 'st',
      header: 'الحالة',
      cell: c => (
        <Badge tone={c.status === 'hold' ? 'bad' : c.status === 'new' ? 'info' : 'ok'} dot>
          {c.status === 'hold' ? 'موقوف آجل' : c.status === 'new' ? 'جديد' : 'نشط'}
        </Badge>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['العملاء']}
        title="العملاء والذمم"
        sub={`${list.length} عميلاً في الرياض والقصيم والخرج`}
        actions={
          <>
            <CsvButton
              name={`العملاء-${TODAY}`}
              header={['الرقم', 'الاسم', 'النوع', 'الحي', 'الرصيد', 'حد الائتمان', 'متأخر', 'مشتريات 30 يوم']}
              rows={() =>
                rows.map(c => [
                  c.id,
                  c.name,
                  c.type,
                  c.district,
                  bal.get(c.id) ?? 0,
                  c.creditLimit,
                  Math.round(g(c).overdue * 100) / 100,
                  Math.round(g(c).sales),
                ])
              }
            />
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setSp({ new: '1' })}>
              عميل
            </Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="grid grid-cols-2 gap-5">
          <Stat label="إجمالي الذمم" value={compact(ag.total)} unit="ر.س" />
          <Stat
            label="متأخر السداد"
            value={compact(ag.total - ag.current)}
            unit="ر.س"
            delta={pct((ag.total - ag.current) / Math.max(1, ag.total), 0)}
            deltaTone="bad"
          />
          <Stat label="اشتروا هذا الشهر" value={num(list.filter(c => g(c).sales > 0).length)} unit="عميل" />
          <Stat
            label="توقفوا عن الشراء"
            value={num(list.filter(c => g(c).last && diffDays(TODAY, g(c).last) > 21).length)}
            hint="أكثر من 21 يوماً"
          />
        </Card>
        <Card>
          <CardHeader title="أعمار الذمم" />
          <div className="flex items-center gap-5">
            <Donut size={118} segments={seg} center={<div className="text-sm font-semibold">{compact(ag.total)}</div>} />
            <Legend
              className="flex-1 !flex-col !items-start !gap-y-1.5"
              items={seg.map(x => ({ label: x.label, color: x.color, value: money0(x.value) }))}
            />
          </div>
        </Card>
        <ModuleSuggestions module="finance" />
      </div>
      <DataTable
        rows={rows}
        columns={cols}
        rowKey={c => c.id}
        onRow={c => nav(`/customers/${c.id}`)}
        pageSize={15}
        initialSort={{ key: 'b', dir: -1 }}
        search={c => `${c.name} ${c.id} ${c.district} ${c.type} ${c.phone}`}
        searchPlaceholder="اسم أو حي أو نوع..."
        toolbar={
          <Segmented
            size="sm"
            value={f}
            onChange={setF}
            items={[
              { value: 'all', label: 'الكل' },
              { value: 'credit', label: 'آجل' },
              { value: 'overdue', label: 'متأخرون' },
              { value: 'hold', label: 'موقوفون' },
            ]}
          />
        }
      />
      {sp.get('new') && <AddCustomer onClose={() => setSp({})} />}
    </div>
  );
}
