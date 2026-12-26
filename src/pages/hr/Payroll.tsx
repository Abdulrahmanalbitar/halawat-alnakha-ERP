import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banknote, CheckCircle2, Circle, Download, Printer } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  DataTable,
  initials,
  Modal,
  PageHeader,
  Segmented,
  Stat,
} from '../../components/ui';
import { Logo } from '../../components/brand';
import { empMap } from '../../lib/selectors';
import { downloadCSV, printPage } from '../../lib/export';
import { fmtMonth } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { tafqit } from '../../lib/tafqit';

const ST = {
  draft: { l: 'مسودة', t: 'gold' },
  approved: { l: 'معتمد، بانتظار الصرف', t: 'info' },
  paid: { l: 'مصروف', t: 'ok' },
} as const;
export default function Payroll() {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    em = empMap(db);
  const [m, setM] = useState(db.payroll[db.payroll.length - 1].month),
    [slip, setSlip] = useState<string | null>(null);
  const run = db.payroll.find(r => r.month === m)!,
    i = db.payroll.indexOf(run),
    prev = db.payroll[i - 1];
  const S = (
    k: 'basic' | 'housing' | 'transport' | 'other' | 'overtime' | 'deductions' | 'gosiEmp' | 'gosiCo' | 'net',
    r = run,
  ) => r.lines.reduce((s, l) => s + l[k], 0);
  const rows = run.lines.map(l => ({ ...l, id: l.employeeId, e: em.get(l.employeeId)! })),
    diff = prev ? S('net') - S('net', prev) : 0,
    L = rows.find(r => r.id === slip);
  const steps = [
    ['احتساب الحضور والإضافي', true],
    ['اعتماد المدير المالي', run.status !== 'draft'],
    ['رفع ملف حماية الأجور', run.status === 'paid'],
    ['صرف الرواتب', run.status === 'paid'],
  ] as const;
  const wps = () =>
    downloadCSV(
      `WPS-${m}`,
      ['Employee ID', 'Name', 'ID / Iqama', 'IBAN', 'Basic', 'Housing', 'Other earnings', 'Deductions', 'Net'],
      rows.map(r => [
        r.id,
        r.e.name,
        r.e.idNo,
        r.e.iban,
        r.basic,
        r.housing,
        r.transport + r.other + r.overtime,
        r.deductions + r.gosiEmp,
        r.net,
      ]),
    );
  return (
    <div>
      <PageHeader
        crumbs={['الموارد البشرية', 'الرواتب']}
        title={
          <span className="flex items-center gap-3">
            مسير رواتب {fmtMonth(m)}
            <Badge tone={ST[run.status].t} dot>
              {ST[run.status].l}
            </Badge>
          </span>
        }
        sub="يُحتسب من الحضور والعقود ويُرحّل قيده عند الاعتماد"
        actions={
          <>
            <Segmented
              size="sm"
              value={m}
              onChange={setM}
              items={db.payroll.map(r => ({ value: r.month, label: fmtMonth(r.month).split(' ')[0] }))}
            />
            <Button icon={<Download className="h-4 w-4" />} onClick={wps}>
              ملف حماية الأجور
            </Button>
            {run.status === 'draft' && (
              <Button variant="primary" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => act('payroll', { month: m })}>
                اعتماد المسير
              </Button>
            )}
            {run.status === 'approved' && (
              <Button variant="primary" icon={<Banknote className="h-4 w-4" />} onClick={() => act('payrollPay', { month: m })}>
                صرف الرواتب
              </Button>
            )}
            {run.jeId && <Button onClick={() => nav(`/finance/journal?je=${run.jeId}`)}>القيد</Button>}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <Card className="grid grid-cols-2 content-center gap-5 md:grid-cols-4">
          <Stat
            label="صافي الرواتب"
            value={money0(S('net'))}
            unit="ر.س"
            delta={prev && diff ? `${diff > 0 ? '+' : ''}${money0(diff)}` : undefined}
            deltaTone="neutral"
          />
          <Stat
            label="إجمالي الاستحقاق"
            value={money0(S('basic') + S('housing') + S('transport') + S('other') + S('overtime'))}
            unit="ر.س"
            hint={`إضافي ${money0(S('overtime'))}`}
          />
          <Stat
            label="التأمينات"
            value={money0(S('gosiEmp') + S('gosiCo'))}
            unit="ر.س"
            hint={`حصة المنشأة ${money0(S('gosiCo'))}`}
          />
          <Stat label="خصومات" value={money0(S('deductions'))} unit="ر.س" hint="غياب وتأخير" />
        </Card>
        <Card>
          <CardHeader title="خطوات المسير" />
          <div className="space-y-2.5">
            {steps.map(([t, ok], k) => (
              <div key={t} className="flex items-center gap-2 text-sm">
                {ok ? (
                  <CheckCircle2 className="h-4 w-4 text-ok" />
                ) : (
                  <Circle className={cn('h-4 w-4', k && steps[k - 1][1] ? 'text-gold-600' : 'text-ink-4')} />
                )}
                <span className={ok ? '' : 'text-ink-3'}>{t}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <DataTable
        rows={rows}
        rowKey={r => r.id}
        onRow={r => setSlip(r.id)}
        pageSize={24}
        dense
        search={r => `${r.e.name} ${r.e.dept}`}
        columns={[
          {
            key: 'n',
            header: 'الموظف',
            cell: r => (
              <div className="flex items-center gap-2">
                <Avatar text={initials(r.e.name)} size={26} color={r.e.saudi ? '#14855A' : '#5A2652'} />
                <div>
                  <div className="font-medium">{r.e.name}</div>
                  <div className="text-2xs text-ink-3">{r.e.title}</div>
                </div>
              </div>
            ),
            sort: r => r.e.name,
          },
          { key: 'b', header: 'الأساسي', align: 'end', cell: r => money0(r.basic), sort: r => r.basic },
          { key: 'h', header: 'السكن', align: 'end', cell: r => money0(r.housing) },
          { key: 't', header: 'النقل', align: 'end', cell: r => money0(r.transport) },
          {
            key: 'o',
            header: 'إضافي',
            align: 'end',
            cell: r => (r.overtime ? <span className="text-ok">{money0(r.overtime)}</span> : '—'),
          },
          {
            key: 'd',
            header: 'خصومات',
            align: 'end',
            cell: r => (r.deductions ? <span className="text-bad">{money0(r.deductions)}</span> : '—'),
          },
          { key: 'g', header: 'تأمينات الموظف', align: 'end', cell: r => (r.gosiEmp ? money0(r.gosiEmp) : '—') },
          { key: 'gc', header: 'حصة المنشأة', align: 'end', cell: r => <span className="text-ink-3">{money0(r.gosiCo)}</span> },
          { key: 'x', header: 'الصافي', align: 'end', cell: r => <b>{money(r.net)}</b>, sort: r => r.net },
        ]}
      />
      {L && (
        <Modal
          open
          onClose={() => setSlip(null)}
          title="قسيمة راتب"
          sub={fmtMonth(m)}
          width={520}
          footer={
            <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
              طباعة
            </Button>
          }
        >
          <div className="print-sheet">
            <div className="flex items-center justify-between border-b border-line pb-4">
              <Logo />
              <div className="text-left">
                <b>{L.e.name}</b>
                <div className="text-xs text-ink-3">
                  {L.e.title} · <span className="num">{L.id}</span>
                </div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-6 text-sm">
              <div>
                <div className="mb-1 text-xs font-semibold text-ok">الاستحقاقات</div>
                {(
                  [
                    ['الأساسي', L.basic],
                    ['السكن', L.housing],
                    ['النقل', L.transport],
                    ['أخرى', L.other],
                    ['إضافي', L.overtime],
                  ] as const
                )
                  .filter(x => x[1])
                  .map(([k, v]) => (
                    <div key={k} className="flex justify-between border-b border-line/70 py-1.5">
                      <span>{k}</span>
                      <span className="tabular-nums">{money(v)}</span>
                    </div>
                  ))}
              </div>
              <div>
                <div className="mb-1 text-xs font-semibold text-bad">الاستقطاعات</div>
                {(
                  [
                    ['التأمينات', L.gosiEmp],
                    ['غياب وتأخير', L.deductions],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-line/70 py-1.5">
                    <span>{k}</span>
                    <span className="tabular-nums">{money(v)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-5 rounded-xl bg-plum-800 p-4 text-white">
              <div className="flex items-baseline justify-between">
                <span>صافي الراتب</span>
                <b className="text-2xl tabular-nums">{money(L.net)}</b>
              </div>
              <div className="mt-1 text-xs text-white/70">{tafqit(L.net)}</div>
            </div>
            <div className="mt-3 text-2xs text-ink-3">
              يُحوّل إلى <span className="num">{L.e.iban}</span>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
