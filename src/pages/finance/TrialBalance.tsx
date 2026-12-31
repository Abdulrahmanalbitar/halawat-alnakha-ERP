import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useDB } from '../../data/store';
import { ledgerTotals } from '../../data/engine';
import { Badge, Card, Field, Input, PageHeader, Segmented } from '../../components/ui';
import { Logo } from '../../components/brand';
import { CsvButton, PrintButton } from '../../components/common';
import { TODAY, addDays, fmtDate } from '../../lib/dates';
import { money } from '../../lib/format';
import { r2 } from '../../lib/num';

export default function TrialBalance() {
  const db = useDB(),
    nav = useNavigate();
  const [from, setFrom] = useState(`${TODAY.slice(0, 7)}-01`),
    [to, setTo] = useState(TODAY),
    [zero, setZero] = useState<'hide' | 'show'>('hide');
  const { rows, sum } = useMemo(() => {
    const o = ledgerTotals(db, { to: addDays(from, -1) }),
      m = ledgerTotals(db, { from, to }),
      s = { od: 0, oc: 0, md: 0, mc: 0, cd: 0, cc: 0 };
    const list = db.accounts
      .filter(a => !a.isGroup)
      .map(a => {
        const x = o.get(a.code) ?? { debit: 0, credit: 0 },
          y = m.get(a.code) ?? { debit: 0, credit: 0 },
          on = r2(x.debit - x.credit),
          cn = r2(on + y.debit - y.credit);
        const r = {
          a,
          od: Math.max(0, on),
          oc: Math.max(0, -on),
          md: r2(y.debit),
          mc: r2(y.credit),
          cd: Math.max(0, cn),
          cc: Math.max(0, -cn),
        };
        (Object.keys(s) as (keyof typeof s)[]).forEach(k => {
          s[k] = r2(s[k] + r[k]);
        });
        return r;
      });
    return { rows: list, sum: s };
  }, [db, from, to]);
  const ok = Math.abs(sum.cd - sum.cc) < 0.01 && Math.abs(sum.md - sum.mc) < 0.01,
    show = rows.filter(r => zero === 'show' || r.od || r.oc || r.md || r.mc),
    K = ['od', 'oc', 'md', 'mc', 'cd', 'cc'] as const;
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'ميزان المراجعة']}
        title={
          <span className="flex items-center gap-3">
            ميزان المراجعة
            <Badge tone={ok ? 'ok' : 'bad'}>
              {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
              {ok ? 'متوازن' : 'غير متوازن'}
            </Badge>
          </span>
        }
        sub="بالأرصدة والمجاميع"
        actions={
          <>
            <CsvButton
              name={`ميزان-المراجعة-${to}`}
              header={['الرمز', 'الحساب', 'افتتاحي مدين', 'افتتاحي دائن', 'حركة مدين', 'حركة دائن', 'ختامي مدين', 'ختامي دائن']}
              rows={() => show.map(r => [r.a.code, r.a.name, r.od, r.oc, r.md, r.mc, r.cd, r.cc])}
            />
            <PrintButton />
          </>
        }
      />
      <Card className="no-print mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="من">
            <Input type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} />
          </Field>
          <Field label="إلى">
            <Input type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} />
          </Field>
          <Segmented
            value={zero}
            onChange={setZero}
            items={[
              { value: 'hide', label: 'النشطة فقط' },
              { value: 'show', label: 'كل الحسابات' },
            ]}
          />
        </div>
      </Card>
      <Card pad={false} className="print-sheet print-wide overflow-x-auto">
        <div className="print-only p-4">
          <div className="flex justify-between">
            <Logo />
            <b>
              ميزان المراجعة من {fmtDate(from)} إلى {fmtDate(to)}
            </b>
          </div>
        </div>
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-line bg-canvas/60 text-2xs text-ink-3">
              <th rowSpan={2} className="px-5 text-right font-medium">
                الحساب
              </th>
              {['رصيد افتتاحي', 'حركة الفترة', 'رصيد ختامي'].map(h => (
                <th key={h} colSpan={2} className="border-s border-line py-2 text-center font-medium">
                  {h}
                </th>
              ))}
            </tr>
            <tr className="border-b border-line bg-canvas/60 text-2xs text-ink-3">
              {K.map((k, i) => (
                <th key={k} className={`px-4 py-1.5 text-left font-medium ${i % 2 ? '' : 'border-s border-line'}`}>
                  {i % 2 ? 'دائن' : 'مدين'}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {show.map(r => (
              <tr
                key={r.a.code}
                onClick={() => nav(`/finance/ledger/${r.a.code}`)}
                className="cursor-pointer border-b border-line/70 hover:bg-canvas/60"
              >
                <td className="whitespace-nowrap px-5 py-2.5">
                  <span className="num ml-2 text-xs text-ink-4">{r.a.code}</span>
                  {r.a.name}
                </td>
                {K.map((k, i) => (
                  <td
                    key={k}
                    className={`px-4 text-left tabular-nums ${i % 2 ? '' : 'border-s border-line/70'} ${i > 3 ? 'font-medium' : 'text-ink-2'}`}
                  >
                    {r[k] ? money(r[k]) : ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-plum-800 font-semibold text-white">
              <td className="px-5 py-3">المجموع</td>
              {K.map(k => (
                <td key={k} className="px-4 text-left tabular-nums">
                  {money(sum[k])}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </Card>
    </div>
  );
}
