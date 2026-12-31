import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import type { Invoice } from '../../data/types';
import { useDB, useMay } from '../../data/store';
import { Badge, Button, Card, DataTable, Empty, PageHeader, Segmented, Stat, type Column } from '../../components/ui';
import { CsvButton } from '../../components/common';
import { FixButton } from '../../components/einvoice';
import { PAY_STATE, customerMap, outstanding, payState, repMap } from '../../lib/selectors';
import { arCount } from '../../lib/ar';
import { TODAY, addDays, fmtDateShort } from '../../lib/dates';
import { isNote, issuesTax, sendsPapers, unanswered, waitingDocs, type TaxDoc } from '../../lib/einvoice/paper';
import { compact, money, num, pct } from '../../lib/format';
import { sumBy } from '../../lib/num';
import { PAYMENT } from '../../lib/salesPaper';
import { CHANNEL, zatcaOf } from './shared';
import { InvoiceEditor } from './InvoiceEditor';

export default function Invoices() {
  const db = useDB(),
    may = useMay(),
    nav = useNavigate(),
    cm = customerMap(db),
    rm = repMap(db),
    out = outstanding(db),
    demo = db.mode === 'demo',
    linked = sendsPapers(db);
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
  // A new invoice of the company is on its way for some seconds. It is only a matter to look at when no answer comes
  const refused = (d: TaxDoc) => d.zatca.status === 'rejected',
    waits = (d: TaxDoc) => d.zatca.status === 'pending' && (demo || unanswered(d.zatca)),
    issues = db.invoices.filter(i => refused(i) || waits(i)),
    fix: TaxDoc[] = [...db.invoices, ...db.creditNotes].filter(d => refused(d) || (demo && waits(d))),
    late = demo ? 0 : waitingDocs(db).filter(waits).length;
  const rows = base.filter(
    i =>
      (z === 'all' || (z === 'issue' ? issues.includes(i) : i.kind === z)) &&
      (p === 'all' || (p === 'overdue' ? payState(db, i) === 'overdue' : (out.get(i.id) ?? 0) > 0.01)),
  );
  // Old balances are owed money, not sales of this period
  const sales = base.filter(i => !i.opening),
    sent = sales.filter(i => i.zatca.status !== 'off'),
    net = sumBy(sales, i => i.net),
    cost = sumBy(sales, i => i.cost),
    owed = (list: Invoice[]) => sumBy(list, i => Math.max(0, out.get(i.id) ?? 0));
  const cols: Column<Invoice>[] = [
    { key: 'id', header: 'الفاتورة', cell: i => <span className="num font-semibold">{i.id}</span>, sort: i => i.id },
    {
      key: 'd',
      header: 'التاريخ',
      cell: i => (
        <span>
          {fmtDateShort(i.date)} {!i.opening && <span className="num text-2xs text-ink-4">{i.time}</span>}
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
          <div className="text-2xs text-ink-3">
            {i.opening ? 'رصيد فاتورة قديمة' : i.kind === 'standard' ? 'ضريبية B2B' : 'مبسطة B2C'}
          </div>
        </div>
      ),
      sort: i => cm.get(i.customerId)?.name ?? '',
    },
    {
      key: 'ch',
      header: 'القناة',
      hideSm: true,
      cell: i => <span className="text-ink-3">{i.opening ? '—' : i.repId ? rm.get(i.repId)?.name : CHANNEL[i.channel]}</span>,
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
    {
      key: 'n',
      header: 'الصافي',
      align: 'end',
      cell: i => (i.opening ? <span className="text-ink-4">—</span> : money(i.net)),
      sort: i => i.net,
      hideSm: true,
    },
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
        <Badge tone={zatcaOf(i).tone} dot>
          {zatcaOf(i).label}
        </Badge>
      ),
    },
  ];
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الفواتير']}
        title={linked ? 'الفواتير وزاتكا' : 'الفواتير'}
        sub={
          linked
            ? 'فواتير المرحلة الثانية: اعتماد فوري للضريبية وإبلاغ خلال 24 ساعة للمبسطة'
            : issuesTax(db)
              ? 'فواتير ضريبية برمز QR. تُرسل إلى زاتكا بعد إكمال الربط من الإعدادات'
              : 'نسخ داخلية إلى أن يُفعّل الربط مع زاتكا، والمبيعات والذمم والمخزون تُحسب منها'
        }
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
                  zatcaOf(i).label,
                ])
              }
            />
            <Button op="sales.create" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setSp({ new: '1' })}>
              فاتورة
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-6 md:grid-cols-6">
        <Stat label="فواتير الفترة" value={num(sales.length)} />
        <Stat label="صافي المبيعات" value={compact(net)} unit="ر.س" />
        <Stat label="الضريبة" value={compact(sumBy(sales, i => i.vat))} unit="ر.س" />
        <Stat op="cost" label="هامش الربح" value={pct(net ? 1 - cost / net : 0)} />
        <Stat label="غير محصّل" value={compact(owed(base))} unit="ر.س" />
        {linked ? (
          <Stat label="قبول زاتكا" value={pct(1 - sent.filter(i => issues.includes(i)).length / Math.max(1, sent.length), 1)} />
        ) : (
          <Stat label="متأخر السداد" value={compact(owed(base.filter(i => payState(db, i) === 'overdue')))} unit="ر.س" />
        )}
      </Card>
      {late > 0 && (
        <div className="mb-4 rounded-2xl bg-gold-50 px-4 py-3 text-sm leading-6 text-gold-700">
          {arCount(late, ['مستند واحد', 'مستندان', 'مستندات', 'مستنداً'])} بانتظار عودة الاتصال مع زاتكا. لا يلزمك شيء: كلها محفوظة
          وتُرسل وحدها بترتيبها.
        </div>
      )}
      {fix.length > 0 && (
        <div className="mb-4 space-y-2 rounded-2xl border border-bad/20 bg-bad-bg/60 p-3">
          {fix.map(i => (
            <div key={i.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm">
              <Badge tone={zatcaOf(i).tone} dot>
                {zatcaOf(i).label}
              </Badge>
              <button
                className="num font-semibold hover:underline"
                onClick={() => nav(isNote(i) ? `/sales/returns/${i.id}` : `/sales/invoices/${i.id}`)}
              >
                {i.id}
              </button>
              <span>{cm.get(i.customerId)?.name}</span>
              <span className="min-w-0 flex-1 text-xs text-ink-3 max-sm:basis-full">
                {i.zatca.error ?? 'لم تُرسل بعد، ستُرسل تلقائياً أو أرسلها الآن'}
              </span>
              <FixButton d={i} size="sm" />
            </div>
          ))}
        </div>
      )}
      <DataTable
        rows={rows}
        columns={cols}
        rowKey={i => i.id}
        rowTo={i => `/sales/invoices/${i.id}`}
        pageSize={14}
        search={i => `${i.id} ${cm.get(i.customerId)?.name}`}
        searchPlaceholder="رقم الفاتورة أو العميل..."
        empty={
          db.invoices.length ? (
            'لا توجد فواتير بهذه الشروط، غيّر المدة أو الفلتر'
          ) : (
            <Empty title="لا توجد فواتير بعد" sub="أول فاتورة تخصم من المخزون وتسجل القيد وتظهر هنا" />
          )
        }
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
                ...(linked ? [{ value: 'issue' as const, label: `مشاكل زاتكا (${issues.length})` }] : []),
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
      {sp.get('new') && may('sales.create') && (
        <InvoiceEditor customerId={sp.get('customer') ?? undefined} onClose={() => setSp({})} />
      )}
    </div>
  );
}
