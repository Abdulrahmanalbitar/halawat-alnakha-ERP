import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Plus } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import { ACC, openAdvances } from '../../data/engine';
import type { Supplier } from '../../data/types';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Field,
  Input,
  Modal,
  NumberInput,
  PageHeader,
  Segmented,
  Select,
  Stat,
} from '../../components/ui';
import { BarChart, HBars } from '../../components/charts';
import { CsvButton } from '../../components/common';
import { balances, billsOut, suppBalances, supplierMap } from '../../lib/selectors';
import { TODAY, addDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { compact, money } from '../../lib/format';
import { bankAccounts } from '../../lib/accounts';
import { r2, sumBy } from '../../lib/num';
import { SupplierPick } from '../purchasing/SupplierPick';
import { BillDrawer, billState } from './BillDrawer';

function AddBill({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    service = (s: Supplier) => s.kind !== 'goods' && s.kind !== 'customs';
  const [sid, setSid] = useState(db.suppliers.find(service)?.id ?? ''),
    [ref, setRef] = useState(''),
    [date, setDate] = useState(TODAY),
    [desc, setDesc] = useState(''),
    [acc, setAcc] = useState<string>(ACC.utilities),
    [amt, setAmt] = useState<number | ''>(''),
    [vat, setVat] = useState<'yes' | 'no'>('yes'),
    [due, setDue] = useState(addDays(TODAY, 30));
  const v = vat === 'yes' ? r2(Number(amt || 0) * 0.15) : 0;
  return (
    <Modal
      open
      onClose={onClose}
      title="فاتورة مورد"
      sub="للخدمات والمصاريف العامة. فواتير البضاعة والنقل والجمارك تُسجَّل من ملف الشحنة، أو عند الاستلام المباشر"
      width={520}
      footer={
        <>
          <span className="me-auto text-sm">
            الإجمالي <b className="tabular-nums">{money(Number(amt || 0) + v)}</b>
          </span>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!sid || !amt || !ref.trim() || !desc.trim()}
            onClick={async () => {
              const r = await act('billAdd', {
                supplierId: sid,
                date,
                dueDate: due < date ? date : due,
                ref,
                desc,
                amount: Number(amt),
                vat: v,
                currency: 'SAR',
                amountFx: Number(amt),
                debitAccount: acc,
              });
              if (r.ok) onClose();
            }}
          >
            ترحيل
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="المورد" className="col-span-2">
          <SupplierPick
            kind="services"
            from={service}
            empty="اختر مزود الخدمة..."
            add="مزود خدمة جديد"
            value={sid}
            onChange={setSid}
          />
        </Field>
        <Field label="رقم فاتورته" className="col-span-2">
          <Input dir="ltr" className="text-right" value={ref} onChange={e => setRef(e.target.value)} />
        </Field>
        <Field label="تاريخ الفاتورة">
          <Input type="date" max={TODAY} value={date} onChange={e => setDate(e.target.value || TODAY)} />
        </Field>
        <Field label="الاستحقاق">
          <Input type="date" value={due} onChange={e => setDue(e.target.value)} />
        </Field>
        <Field label="البيان" className="col-span-2">
          <Input value={desc} onChange={e => setDesc(e.target.value)} />
        </Field>
        <Field label="الحساب" className="col-span-2">
          <Select value={acc} onChange={e => setAcc(e.target.value)}>
            {db.accounts
              .filter(a => a.parent === '52')
              .map(a => (
                <option key={a.code} value={a.code}>
                  {a.code} - {a.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="المبلغ قبل الضريبة">
          <NumberInput value={amt} onValue={setAmt} />
        </Field>
        <Field label="ضريبة 15%">
          <Segmented
            value={vat}
            onChange={setVat}
            items={[
              { value: 'yes', label: money(v) },
              { value: 'no', label: 'معفاة' },
            ]}
          />
        </Field>
      </div>
    </Modal>
  );
}
export default function Payables() {
  const db = useDB(),
    nav = useNavigate(),
    sm = supplierMap(db),
    out = billsOut(db);
  const [f, setF] = useState<'open' | 'week' | 'all'>('open'),
    [add, setAdd] = useState(false),
    [openId, setOpenId] = useState<string>();
  const open = useMemo(() => db.bills.filter(b => (out.get(b.id) ?? 0) > 0.01), [db, out]);
  const total = open.reduce((s, b) => s + out.get(b.id)!, 0),
    late = open.filter(b => b.dueDate < TODAY).reduce((s, b) => s + out.get(b.id)!, 0),
    week = open.filter(b => b.dueDate <= addDays(TODAY, 7)).reduce((s, b) => s + out.get(b.id)!, 0);
  const rows = (f === 'all' ? db.bills : f === 'week' ? open.filter(b => b.dueDate <= addDays(TODAY, 7)) : open)
    .slice()
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const weeks = Array.from({ length: 6 }, (_, i) => {
    const a = i ? addDays(TODAY, i * 7) : '0000',
      z = addDays(TODAY, i * 7 + 6);
    return {
      label: i ? fmtDateShort(a) : 'هذا الأسبوع',
      sub: i ? `${fmtDateShort(a)} - ${fmtDateShort(z)}` : 'مستحق حتى نهاية الأسبوع',
      value: Math.round(open.filter(b => b.dueDate >= a && b.dueDate <= z).reduce((s, b) => s + out.get(b.id)!, 0)),
    };
  });
  const top = [...suppBalances(db)]
      .filter(([, v]) => v > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6),
    ahead = db.suppliers.map(s => ({ s, sum: r2(sumBy(openAdvances(db, s.id), v => v.unallocated)) })).filter(x => x.sum > 0.01),
    bk = balances(db),
    cash = sumBy([ACC.cash, ...bankAccounts(db).map(a => a.code)], a => bk.get(a) ?? 0);
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'ذمم الموردين']}
        title="ذمم الموردين"
        sub="ما علينا دفعه ومتى"
        actions={
          <>
            <CsvButton
              name={`ذمم-الموردين-${TODAY}`}
              header={['الفاتورة', 'المورد', 'المرجع', 'التاريخ', 'الاستحقاق', 'الإجمالي', 'المتبقي']}
              rows={() =>
                rows.map(b => [b.id, sm.get(b.supplierId)?.name, b.ref, b.date, b.dueDate, r2(b.amount + b.vat), out.get(b.id)])
              }
            />
            <Button op="billAdd" icon={<Plus className="h-4 w-4" />} onClick={() => setAdd(true)}>
              فاتورة مورد
            </Button>
            <Button op="voucher" variant="primary" onClick={() => nav('/finance/vouchers/new?kind=payment')}>
              سند صرف
            </Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card className="grid grid-cols-2 gap-5">
          <Stat label="إجمالي المستحق" value={compact(total)} unit="ر.س" />
          <Stat label="متأخر علينا" value={compact(late)} unit="ر.س" />
          <Stat label="خلال 7 أيام" value={compact(week)} unit="ر.س" hint={late > 0 ? 'مع المتأخر' : undefined} />
          <Stat
            label="السيولة تغطي"
            value={week > 0 ? `${(cash / week).toFixed(1)}×` : '—'}
            hint={week > 0 ? 'مستحقات الأسبوع' : 'لا مستحقات هذا الأسبوع'}
          />
          {ahead.length > 0 && (
            <div className="col-span-2 rounded-xl bg-canvas p-3 text-xs leading-5">
              <div className="font-semibold">دفعات مقدمة لم تُخصم بعد</div>
              {ahead.map(x => (
                <div key={x.s.id} className="mt-0.5 flex justify-between gap-3 text-ink-2">
                  <span className="truncate">{x.s.name}</span>
                  <b className="tabular-nums">{money(x.sum)}</b>
                </div>
              ))}
              <div className="mt-1 text-2xs text-ink-3">تُخصم عند انطلاق الشحنة، أو من الفاتورة نفسها</div>
            </div>
          )}
        </Card>
        <Card>
          <CardHeader title="جدول الدفعات القادمة" icon={<CalendarClock className="h-4 w-4" />} />
          <BarChart height={150} data={weeks} highlight={0} />
        </Card>
        <Card>
          <CardHeader title="أكبر الأرصدة" />
          <HBars rows={top.map(([id, v]) => ({ label: sm.get(id)?.name, value: Math.round(v), sub: 'ر.س' }))} />
        </Card>
      </div>
      <DataTable
        rows={rows}
        empty="لا توجد فواتير موردين هنا"
        rowKey={b => b.id}
        onRow={b => setOpenId(b.id)}
        pageSize={15}
        search={b => `${b.id} ${b.ref} ${b.desc} ${sm.get(b.supplierId)?.name}`}
        toolbar={
          <Segmented
            size="sm"
            value={f}
            onChange={setF}
            items={[
              { value: 'open', label: 'مفتوحة' },
              { value: 'week', label: 'هذا الأسبوع' },
              { value: 'all', label: 'الكل' },
            ]}
          />
        }
        columns={[
          {
            key: 'i',
            header: 'الفاتورة',
            cell: b => (
              <div>
                <span className="num font-semibold">{b.id}</span>
                <div className="num text-2xs text-ink-3">{b.ref}</div>
              </div>
            ),
            sort: b => b.id,
          },
          {
            key: 's',
            header: 'المورد',
            cell: b => (
              <div>
                <div className="font-medium">{sm.get(b.supplierId)?.name}</div>
                <div className="text-2xs text-ink-3">{b.desc}</div>
              </div>
            ),
          },
          { key: 'd', header: 'التاريخ', cell: b => fmtDate(b.date), sort: b => b.date },
          {
            key: 'u',
            header: 'الاستحقاق',
            cell: b => {
              const [tone, label] = billState(b, out.get(b.id) ?? 0);
              return (
                <span>
                  {fmtDate(b.dueDate)}
                  <Badge className="ms-2" tone={tone}>
                    {label}
                  </Badge>
                </span>
              );
            },
            sort: b => b.dueDate,
          },
          {
            key: 't',
            header: 'الإجمالي',
            align: 'end',
            cell: b => (
              <div>
                {money(b.amount + b.vat)}
                {b.currency === 'USD' && <div className="text-2xs text-ink-3">{money(b.amountFx)} $</div>}
              </div>
            ),
            sort: b => b.amount + b.vat,
          },
          {
            key: 'o',
            header: 'المتبقي',
            align: 'end',
            cell: b => <b>{money(out.get(b.id) ?? 0)}</b>,
            sort: b => out.get(b.id) ?? 0,
          },
          {
            key: 'x',
            header: '',
            cell: b =>
              (out.get(b.id) ?? 0) > 0.01 ? (
                <Button
                  op="voucher"
                  size="sm"
                  variant="soft"
                  onClick={e => {
                    e.stopPropagation();
                    nav(`/finance/vouchers/new?kind=payment&party=${b.supplierId}&doc=${b.id}`);
                  }}
                >
                  سداد
                </Button>
              ) : null,
          },
        ]}
      />
      {add && <AddBill onClose={() => setAdd(false)} />}
      {openId && <BillDrawer id={openId} onClose={() => setOpenId(undefined)} />}
    </div>
  );
}
