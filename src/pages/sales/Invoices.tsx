import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, RefreshCw } from 'lucide-react';
import type { Invoice } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { Badge, Button, Card, DataTable, PageHeader, Segmented, Stat, type Column } from '../../components/ui';
import { CsvButton } from '../../components/common';
import { PAY_STATE, customerMap, outstanding, payState, repMap } from '../../lib/selectors';
import { TODAY, addDays, fmtDateShort } from '../../lib/dates';
import { compact, money, num, pct } from '../../lib/format';
import { CHANNEL, PAYMENT, ZATCA } from './shared';
import { InvoiceEditor } from './InvoiceEditor';

export default function Invoices() {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    cm = customerMap(db),
    rm = repMap(db),
    out = outstanding(db);
  const [sp, setSp] = useSearchParams();
  const [z, setZ] = useState<'all' | 'issue' | 'standard' | 'simplified'>('all');
  const [p, setP] = useState<'all' | 'overdue' | 'open'>('all');
  const [days, setDays] = useState<'1' | '7' | '30' | '120'>('30');
  const from = addDays(TODAY, -Number(days));
  const base = useMemo(
    () =>
      db.invoices
        .filter(i => i.date > from)
        .slice()
        .reverse(),
    [db, from],
  );
  const issues = db.invoices.filter(i => i.zatca.status === 'rejected' || i.zatca.status === 'pending');
  const rows = base.filter(
    i =>
      (z === 'all' || (z === 'issue' ? issues.includes(i) : i.kind === z)) &&
      (p === 'all' || (p === 'overdue' ? payState(db, i) === 'overdue' : (out.get(i.id) ?? 0) > 0.01)),
  );
  const net = base.reduce((s, i) => s + i.net, 0),
    cost = base.reduce((s, i) => s + i.cost, 0);
  const cols: Column<Invoice>[] = [
    { key: 'id', header: 'الفاتورة', cell: i => <span className="num font-semibold">{i.id}</span>, sort: i => i.id },
    {
      key: 'd',
      header: 'التاريخ',
      cell: i => (
        <span>
          {fmtDateShort(i.date)} <span className="num text-2xs text-ink-4">{i.time}</span>
        </span>
      ),
      sort: i => i.date + i.time,
    },
    {
      key: 'c',
      header: 'العميل',
      cell: i => (
        <div>
          <div className="font-medium">{cm.get(i.customerId)?.name}</div>
          <div className="text-2xs text-ink-3">{i.kind === 'standard' ? 'ضريبية B2B' : 'مبسطة B2C'}</div>
        </div>
      ),
      sort: i => cm.get(i.customerId)?.name ?? '',
    },
    {
      key: 'ch',
      header: 'القناة',
      hideSm: true,
      cell: i => <span className="text-ink-3">{i.repId ? rm.get(i.repId)?.name : CHANNEL[i.channel]}</span>,
    },
    {
      key: 'pm',
      header: 'الدفع',
      cell: i => {
        const s = payState(db, i);
        return (
          <span className="flex items-center gap-1.5">
            <Badge tone={PAY_STATE[s].tone}>{PAY_STATE[s].label}</Badge>
            <span className="text-2xs text-ink-4">{PAYMENT[i.payment]}</span>
          </span>
        );
      },
    },
    { key: 'n', header: 'الصافي', align: 'end', cell: i => money(i.net), sort: i => i.net, hideSm: true },
    { key: 't', header: 'الإجمالي', align: 'end', cell: i => <b>{money(i.total)}</b>, sort: i => i.total },
    {
      key: 'o',
      header: 'المتبقي',
      align: 'end',
      cell: i => {
        const o = out.get(i.id) ?? 0;
        return o > 0.01 ? money(o) : <span className="text-ink-4">—</span>;
      },
      sort: i => out.get(i.id) ?? 0,
    },
    {
      key: 'z',
      header: 'زاتكا',
      cell: i => (
        <Badge tone={ZATCA[i.zatca.status].tone} dot>
          {ZATCA[i.zatca.status].label}
        </Badge>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الفواتير']}
        title="الفواتير وزاتكا"
        sub="فواتير المرحلة الثانية: اعتماد فوري للضريبية وإبلاغ خلال 24 ساعة للمبسطة"
        actions={
          <>
            <CsvButton
              name={`الفواتير-${TODAY}`}
              header={['الفاتورة', 'التاريخ', 'العميل', 'النوع', 'الدفع', 'الصافي', 'الضريبة', 'الإجمالي', 'المتبقي', 'زاتكا']}
              rows={() =>
                rows.map(i => [
                  i.id,
                  i.date,
                  cm.get(i.customerId)?.name,
                  i.kind,
                  PAYMENT[i.payment],
                  i.net,
                  i.vat,
                  i.total,
                  out.get(i.id) ?? 0,
                  ZATCA[i.zatca.status].label,
                ])
              }
            />
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setSp({ new: '1' })}>
              فاتورة
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-6">
        <Stat label="فواتير الفترة" value={num(base.length)} />
        <Stat label="صافي المبيعات" value={compact(net)} unit="ر.س" />
        <Stat label="الضريبة" value={compact(base.reduce((s, i) => s + i.vat, 0))} unit="ر.س" />
        <Stat label="هامش الربح" value={pct(net ? 1 - cost / net : 0)} />
        <Stat label="غير محصّل" value={compact(base.reduce((s, i) => s + Math.max(0, out.get(i.id) ?? 0), 0))} unit="ر.س" />
        <Stat
          label="قبول زاتكا"
          value={pct(
            1 - base.filter(i => i.zatca.status === 'rejected' || i.zatca.status === 'pending').length / Math.max(1, base.length),
            1,
          )}
        />
      </Card>
      {issues.length > 0 && (
        <div className="mb-4 space-y-2 rounded-2xl border border-bad/20 bg-bad-bg/60 p-3">
          {issues.map(i => (
            <div key={i.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm">
              <Badge tone={ZATCA[i.zatca.status].tone} dot>
                {ZATCA[i.zatca.status].label}
              </Badge>
              <button className="num font-semibold hover:underline" onClick={() => nav(`/sales/invoices/${i.id}`)}>
                {i.id}
              </button>
              <span>{cm.get(i.customerId)?.name}</span>
              <span className="min-w-0 flex-1 text-xs text-ink-3 max-sm:basis-full">
                {i.zatca.error ?? 'لم تُرسل بعد، ستُرسل تلقائياً أو أرسلها الآن'}
              </span>
              <Button
                size="sm"
                variant="dark"
                icon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => act('zatcaResubmit', { id: i.id })}
              >
                {i.zatca.status === 'rejected' ? 'صحّح وأعد الإرسال' : 'أرسل الآن'}
              </Button>
            </div>
          ))}
        </div>
      )}
      <DataTable
        rows={rows}
        columns={cols}
        rowKey={i => i.id}
        onRow={i => nav(`/sales/invoices/${i.id}`)}
        pageSize={14}
        search={i => `${i.id} ${cm.get(i.customerId)?.name}`}
        searchPlaceholder="رقم الفاتورة أو العميل..."
        toolbar={
          <>
            <Segmented
              size="sm"
              value={z}
              onChange={setZ}
              items={[
                { value: 'all', label: 'كل الأنواع' },
                { value: 'standard', label: 'ضريبية' },
                { value: 'simplified', label: 'مبسطة' },
                { value: 'issue', label: `مشاكل زاتكا (${issues.length})` },
              ]}
            />
            <Segmented
              size="sm"
              value={p}
              onChange={setP}
              items={[
                { value: 'all', label: 'الكل' },
                { value: 'open', label: 'غير محصّلة' },
                { value: 'overdue', label: 'متأخرة' },
              ]}
            />
            <Segmented
              size="sm"
              value={days}
              onChange={setDays}
              items={[
                { value: '1', label: 'اليوم' },
                { value: '7', label: '7' },
                { value: '30', label: '30' },
                { value: '120', label: '120 يوم' },
              ]}
            />
          </>
        }
      />
      {sp.get('new') && <InvoiceEditor customerId={sp.get('customer') ?? undefined} onClose={() => setSp({})} />}
    </div>
  );
}
