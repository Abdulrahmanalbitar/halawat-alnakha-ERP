import { useNavigate } from 'react-router-dom';
import { CheckCircle2, FileText } from 'lucide-react';
import { useAct, useDB } from '../../../data/store';
import { Avatar, Badge, Button, Card, DataTable, Empty, Stat } from '../../../components/ui';
import { SignLines } from '../../../components/print/PrintSheet';
import { CsvButton, PayButton } from '../../../components/common';
import { commissionLines, monthPlan } from '../../../lib/plan';
import { repMap } from '../../../lib/selectors';
import { TODAY, fmtMonth, monthKey } from '../../../lib/dates';
import { money, money0, pct } from '../../../lib/format';
import { sumBy } from '../../../lib/num';

const STATE = { open: ['بانتظار الاعتماد', 'gold'], approved: ['معتمدة وغير مصروفة', 'info'], paid: ['مصروفة', 'ok'] } as const;

export function Commission({ month }: { month: string }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    rm = repMap(db);
  const run = db.commissions.find(c => c.month === month),
    p = monthPlan(db, month),
    running = month >= monthKey(TODAY),
    base = run?.base ?? db.plan.commissionBase,
    earned = run ? [] : commissionLines(db, month),
    row = new Map(p.rows.map(x => [x.r.id, x]));
  // an approved month shows what was approved, even if an invoice of that month changes later
  const rows = (run?.lines ?? earned.map(l => ({ ...l, commission: row.get(l.repId)!.commission }))).map(l => ({
    ...l,
    r: rm.get(l.repId)!,
    target: row.get(l.repId)?.target ?? 0,
  }));
  const total = sumBy(rows, x => x.commission),
    amount = sumBy(rows, x => x.amount),
    state = run ? STATE[run.status] : STATE.open;
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-x-10 gap-y-4">
        <Stat label={`عمولات ${fmtMonth(month)}`} value={money(total)} unit="ر.س" />
        <Stat
          label={base === 'sales' ? 'المبيعات قبل الضريبة' : 'المحصّل بدون الضريبة'}
          value={money0(amount)}
          unit="ر.س"
          hint={amount ? `متوسط العمولة ${pct(total / amount, 2)}` : undefined}
        />
        <div className="ms-auto flex flex-wrap items-center gap-2 [&>button]:print:hidden">
          {running ? (
            <span className="text-xs text-ink-3">الشهر جارٍ: الأرقام حتى اليوم وتُعتمد بعد نهايته</span>
          ) : (
            <Badge tone={state[1]} dot>
              {state[0]}
            </Badge>
          )}
          {!run && !running && (
            <Button
              op="commissionApprove"
              variant="primary"
              disabled={!rows.length}
              icon={<CheckCircle2 className="h-4 w-4" />}
              onClick={() => act('commissionApprove', { month, base, lines: earned })}
            >
              اعتماد وترحيل القيد
            </Button>
          )}
          {run?.status === 'approved' && (
            <PayButton
              op="commissionPay"
              amount={run.total}
              label="صرف العمولات"
              onPay={bank => act('commissionPay', { month, bank })}
            />
          )}
          {run && (
            <Button
              op="finance.view"
              icon={<FileText className="h-4 w-4" />}
              onClick={() => nav(`/finance/journal?je=${run.jeId}`)}
            >
              القيد
            </Button>
          )}
        </div>
      </Card>
      <DataTable
        rows={rows}
        rowKey={x => x.repId}
        pageSize={40}
        toolbar={
          <CsvButton
            name={`عمولات-${month}`}
            header={['المندوب', 'المبلغ المحتسب', 'النسبة', 'العمولة']}
            rows={() => rows.map(x => [x.r?.name ?? x.repId, x.amount, `${x.pct}%`, x.commission])}
          />
        }
        empty={<Empty title="لا توجد عمولات في هذا الشهر" sub="تظهر العمولات عند تسجيل فواتير أو سندات قبض للمناديب" />}
        columns={[
          {
            key: 'r',
            header: 'المندوب',
            cell: x => (
              <div className="flex items-center gap-2.5">
                {x.r && <Avatar text={x.r.avatar} color={x.r.color} size={30} />}
                <div>
                  <div className="font-medium">{x.r?.name ?? x.repId}</div>
                  <div className="text-2xs text-ink-3">{x.r?.sector}</div>
                </div>
              </div>
            ),
          },
          { key: 't', header: 'الهدف', align: 'end', cell: x => money0(x.target), sort: x => x.target },
          {
            key: 'a',
            header: base === 'sales' ? 'المبيعات' : 'المحصّل',
            align: 'end',
            cell: x => money(x.amount),
            sort: x => x.amount,
          },
          { key: 'g', header: 'الإنجاز', align: 'end', cell: x => (x.target ? pct(x.amount / x.target, 0) : '—') },
          { key: 'p', header: 'النسبة', align: 'end', cell: x => `${x.pct}%` },
          {
            key: 'c',
            header: 'العمولة',
            align: 'end',
            cell: x => <b className="font-semibold">{money(x.commission)}</b>,
            sort: x => x.commission,
          },
        ]}
        footer={
          rows.length > 1 ? (
            <tfoot className="border-t border-line bg-canvas/60 text-sm font-semibold">
              <tr>
                <td className="px-3 py-2.5" colSpan={2}>
                  الإجمالي
                </td>
                <td className="px-3 text-left tabular-nums">{money(amount)}</td>
                <td colSpan={2} />
                <td className="px-3 text-left tabular-nums">{money(total)}</td>
              </tr>
            </tfoot>
          ) : undefined
        }
      />
      <div className="text-xs leading-5 text-ink-3">
        الاعتماد يسجل العمولات مصروفاً مستحقاً (مدين عمولات المناديب، دائن مصروفات مستحقة لكل مندوب)، والصرف يقفل المستحق من البنك
        أو الصندوق.
      </div>
      <SignLines names={['مسؤول المبيعات', 'المدير المالي', 'المدير العام']} />
    </div>
  );
}
