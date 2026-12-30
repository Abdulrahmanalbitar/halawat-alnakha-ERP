import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import type { Voucher } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, Button, Card, DataTable, PageHeader, Segmented, Stat, type Column } from '../../components/ui';
import { AreaChart, Legend, SERIES, CAT } from '../../components/charts';
import { CsvButton } from '../../components/common';
import { TODAY, addDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { compact, money } from '../../lib/format';
import { accountMap, cashPosition } from '../../lib/selectors';
import { METHOD, PARTY } from './shared';

export default function Vouchers() {
  const db = useDB(),
    nav = useNavigate(),
    am = accountMap(db);
  const [k, setK] = useState<'all' | 'receipt' | 'payment'>('all'),
    [p, setP] = useState<'7' | '30' | '120'>('30');
  const from = addDays(TODAY, -Number(p));
  const inP = useMemo(() => db.vouchers.filter(v => v.date > from), [db, from]);
  const rows = inP
    .filter(v => k === 'all' || v.kind === k)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const sum = (kind: string) =>
    inP.filter(v => v.kind === kind && v.status === 'posted' && v.partyType !== 'rep').reduce((s, v) => s + v.amountSar, 0);
  const days = Array.from({ length: Math.min(30, Number(p)) }, (_, i) => addDays(TODAY, i - Math.min(30, Number(p)) + 1));
  const ser = (kind: string) => {
    const m = new Map<string, number>();
    for (const v of inP)
      if (v.kind === kind && v.status === 'posted' && v.partyType !== 'rep') m.set(v.date, (m.get(v.date) ?? 0) + v.amountSar);
    return days.map(d => Math.round(m.get(d) ?? 0));
  };
  const cols: Column<Voucher>[] = [
    {
      key: 'i',
      header: 'السند',
      cell: v => (
        <span className="flex items-center gap-2">
          <span className={v.kind === 'receipt' ? 'text-ok' : 'text-gold-700'}>
            {v.kind === 'receipt' ? <ArrowDownToLine className="h-4 w-4" /> : <ArrowUpFromLine className="h-4 w-4" />}
          </span>
          <span className="num font-semibold">{v.id}</span>
        </span>
      ),
      sort: v => v.id,
    },
    { key: 'd', header: 'التاريخ', cell: v => fmtDate(v.date), sort: v => v.createdAt },
    {
      key: 'n',
      header: 'الطرف',
      cell: v => (
        <div>
          <div className="font-medium">{v.partyName}</div>
          <div className="text-2xs text-ink-3">{PARTY[v.partyType]}</div>
        </div>
      ),
      sort: v => v.partyName,
    },
    {
      key: 'm',
      header: 'البيان',
      hideSm: true,
      cell: v => <span className="block max-w-[240px] truncate text-xs text-ink-3">{v.memo}</span>,
    },
    {
      key: 'w',
      header: 'الطريقة',
      cell: v => (
        <span className="flex items-center gap-1.5 text-xs text-ink-2">
          {METHOD[v.method].icon}
          {METHOD[v.method].label}
        </span>
      ),
    },
    {
      key: 'c',
      header: 'الحساب',
      hideSm: true,
      cell: v => <span className="text-xs text-ink-3">{am.get(v.cashAccount)?.name.split(' - ')[0]}</span>,
    },
    {
      key: 'a',
      header: 'المبلغ',
      align: 'end',
      cell: v => (
        <div>
          <b className={v.kind === 'receipt' ? 'text-ok' : ''}>{money(v.amountSar)}</b>
          {v.currency === 'USD' && <div className="text-2xs text-ink-3">{money(v.amount)} $</div>}
        </div>
      ),
      sort: v => v.amountSar,
    },
    {
      key: 's',
      header: 'الحالة',
      cell: v => (
        <Badge tone={v.status !== 'posted' ? 'bad' : v.kind === 'receipt' && v.chequeStatus === 'collecting' ? 'gold' : 'ok'} dot>
          {v.chequeStatus === 'bounced'
            ? 'شيك مرتجع'
            : v.status !== 'posted'
              ? 'ملغي'
              : v.kind === 'receipt' && v.chequeStatus === 'collecting'
                ? 'شيك تحت التحصيل'
                : 'مرحّل'}
        </Badge>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'السندات']}
        title="سندات القبض والصرف"
        sub="كل سند يُرحّل قيده تلقائياً ولا يُحذف، يُلغى بقيد عكسي فقط"
        actions={
          <>
            <CsvButton
              name={`السندات-${TODAY}`}
              header={['السند', 'النوع', 'التاريخ', 'الطرف', 'الطريقة', 'المبلغ', 'البيان', 'الحالة']}
              rows={() =>
                rows.map(v => [
                  v.id,
                  v.kind === 'receipt' ? 'قبض' : 'صرف',
                  v.date,
                  v.partyName,
                  METHOD[v.method].label,
                  v.amountSar,
                  v.memo,
                  v.status,
                ])
              }
            />
            <Button
              op="voucher"
              icon={<ArrowUpFromLine className="h-4 w-4" />}
              onClick={() => nav('/finance/vouchers/new?kind=payment')}
            >
              سند صرف
            </Button>
            <Button
              op="voucher"
              variant="primary"
              icon={<ArrowDownToLine className="h-4 w-4" />}
              onClick={() => nav('/finance/vouchers/new?kind=receipt')}
            >
              سند قبض
            </Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <Card className="grid grid-cols-2 content-center gap-5">
          <Stat label="مقبوضات الفترة" value={compact(sum('receipt'))} unit="ر.س" />
          <Stat label="مدفوعات الفترة" value={compact(sum('payment'))} unit="ر.س" />
          <Stat label="السيولة الآن" value={compact(cashPosition(db).total)} unit="ر.س" />
          <Stat label="عدد السندات" value={rows.length} />
        </Card>
        <Card>
          <Legend
            className="mb-2"
            items={[
              { label: 'قبض', color: SERIES },
              { label: 'صرف', color: CAT[1] },
            ]}
          />
          <AreaChart
            height={150}
            labels={days.map(fmtDateShort)}
            series={[
              { name: 'قبض', values: ser('receipt') },
              { name: 'صرف', values: ser('payment') },
            ]}
          />
        </Card>
      </div>
      <DataTable
        rows={rows}
        columns={cols}
        empty="لا توجد سندات في هذه الفترة"
        rowKey={v => v.id}
        rowTo={v => `/finance/vouchers/${v.id}`}
        pageSize={15}
        search={v => `${v.id} ${v.partyName} ${v.memo} ${v.amountSar} ${v.ref ?? ''} ${v.chequeNo ?? ''}`}
        searchPlaceholder="رقم السند أو الاسم أو المبلغ..."
        toolbar={
          <>
            <Segmented
              size="sm"
              value={k}
              onChange={setK}
              items={[
                { value: 'all', label: 'الكل' },
                { value: 'receipt', label: 'قبض' },
                { value: 'payment', label: 'صرف' },
              ]}
            />
            <Segmented
              size="sm"
              value={p}
              onChange={setP}
              items={[
                { value: '7', label: '7' },
                { value: '30', label: '30' },
                { value: '120', label: '120 يوم' },
              ]}
            />
          </>
        }
      />
    </div>
  );
}
