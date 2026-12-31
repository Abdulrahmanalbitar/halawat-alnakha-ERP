import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useDB } from '../../data/store';
import { isDebitNature } from '../../data/engine';
import { Badge, Card, DataTable, Field, Input, NotThere, PageHeader, Select, Stat } from '../../components/ui';
import { CsvButton, PrintButton } from '../../components/common';
import { Logo } from '../../components/brand';
import { AreaChart } from '../../components/charts';
import { accountMap } from '../../lib/selectors';
import { TODAY, addDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { r2 } from '../../lib/num';
import { partyName, SOURCE } from './shared';

export default function Ledger() {
  const { code } = useParams(),
    db = useDB(),
    nav = useNavigate(),
    a = accountMap(db).get(code!);
  const [from, setFrom] = useState(addDays(TODAY, -30)),
    [to, setTo] = useState(TODAY),
    [party, setParty] = useState('');
  const parties = useMemo(
    () =>
      a?.party
        ? [...new Set(db.journal.flatMap(j => j.lines.filter(l => l.account === code && l.party).map(l => l.party!)))]
        : [],
    [db, code, a],
  );
  const { rows, open, debit, credit, close } = useMemo(() => {
    const sg = a && isDebitNature(a.type) ? 1 : -1;
    let bal = 0,
      op = 0,
      dt = 0,
      ct = 0;
    const out: {
      id: string;
      je: string;
      date: string;
      memo: string;
      kind: string;
      party?: string;
      debit: number;
      credit: number;
      bal: number;
    }[] = [];
    const js = db.journal.slice().sort((x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id));
    for (const j of js) {
      if (j.date > to) break;
      j.lines.forEach((l, i) => {
        if (l.account !== code || (party && l.party !== party)) return;
        bal = r2(bal + sg * (l.debit - l.credit));
        if (j.date < from) {
          op = bal;
          return;
        }
        dt += l.debit;
        ct += l.credit;
        out.push({
          id: `${j.id}-${i}`,
          je: j.id,
          date: j.date,
          memo: j.memo,
          kind: j.source.kind,
          party: l.party,
          debit: l.debit,
          credit: l.credit,
          bal,
        });
      });
    }
    return { rows: out, open: op, debit: r2(dt), credit: r2(ct), close: bal };
  }, [db, code, a, from, to, party]);
  if (!a) return <NotThere title="الحساب غير موجود" list="دليل الحسابات" to="/finance/accounts" />;
  const byDay = [...new Map(rows.map(r => [r.date, r.bal]))];
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'دليل الحسابات', 'كشف حساب']}
        title={
          <>
            <span className="num text-ink-3">{a.code}</span> {a.name}
          </>
        }
        sub={a.note}
        actions={
          <>
            <CsvButton
              name={`كشف-${a.code}-${TODAY}`}
              header={['التاريخ', 'القيد', 'البيان', 'الطرف', 'مدين', 'دائن', 'الرصيد']}
              rows={() => rows.map(r => [r.date, r.je, r.memo, partyName(db, r.party), r.debit, r.credit, r.bal])}
            />
            <PrintButton />
          </>
        }
      />
      <Card className="no-print mb-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Field label="الحساب">
            <Select
              value={code}
              onChange={e => {
                setParty('');
                nav(`/finance/ledger/${e.target.value}`);
              }}
            >
              {db.accounts
                .filter(x => !x.isGroup)
                .map(x => (
                  <option key={x.code} value={x.code}>
                    {x.code} - {x.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="من">
            <Input type="date" value={from} onChange={e => e.target.value && setFrom(e.target.value)} />
          </Field>
          <Field label="إلى">
            <Input type="date" value={to} onChange={e => e.target.value && setTo(e.target.value)} />
          </Field>
          {parties.length > 0 && (
            <Field label="الطرف">
              <Select value={party} onChange={e => setParty(e.target.value)}>
                <option value="">الكل</option>
                {parties.map(p => (
                  <option key={p} value={p}>
                    {partyName(db, p)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </Card>
      <div className="print-sheet print-wide">
        <div className="print-only mb-4">
          <div className="flex items-start justify-between">
            <Logo />
            <div className="text-left">
              <div className="text-lg font-bold">
                كشف حساب {a.name} <span className="num">{a.code}</span>
              </div>
              <div className="text-xs">
                من {fmtDate(from)} إلى {fmtDate(to)}
                {party && ` · ${partyName(db, party)}`}
              </div>
            </div>
          </div>
        </div>
        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <Card className="grid grid-cols-2 content-center gap-5 sm:grid-cols-4">
            <Stat label="رصيد أول المدة" value={money0(open)} />
            <Stat label="مدين" value={money0(debit)} />
            <Stat label="دائن" value={money0(credit)} />
            <Stat label="رصيد آخر المدة" value={money0(close)} />
          </Card>
          <Card className="no-print">
            {byDay.length > 1 ? (
              <AreaChart
                height={120}
                labels={byDay.map(([d]) => fmtDateShort(d))}
                series={[{ name: 'الرصيد', values: byDay.map(([, b]) => b) }]}
              />
            ) : (
              <div className="py-8 text-center text-xs text-ink-3">لا توجد حركة كافية للرسم</div>
            )}
          </Card>
        </div>
        <DataTable
          rows={rows.slice().reverse()}
          empty="لا توجد حركة على الحساب في هذه الفترة"
          rowKey={r => r.id}
          rowTo={r => `/finance/journal?je=${r.je}`}
          pageSize={20}
          dense
          search={r => `${r.je} ${r.memo} ${partyName(db, r.party)}`}
          columns={[
            { key: 'd', header: 'التاريخ', cell: r => fmtDate(r.date) },
            { key: 'j', header: 'القيد', cell: r => <span className="num text-xs font-medium">{r.je}</span> },
            { key: 'k', header: 'المصدر', cell: r => <Badge tone={SOURCE[r.kind].tone}>{SOURCE[r.kind].label}</Badge> },
            { key: 'm', header: 'البيان', cell: r => <span className="block max-w-[320px] truncate text-xs">{r.memo}</span> },
            ...(a.party
              ? [
                  {
                    key: 'p',
                    header: 'الطرف',
                    cell: (r: (typeof rows)[number]) => <span className="text-xs text-ink-3">{partyName(db, r.party)}</span>,
                  },
                ]
              : []),
            { key: 'db', header: 'مدين', align: 'end', cell: r => (r.debit ? money(r.debit) : '') },
            { key: 'cr', header: 'دائن', align: 'end', cell: r => (r.credit ? money(r.credit) : '') },
            {
              key: 'b',
              header: 'الرصيد',
              align: 'end',
              cell: r => (
                <b>
                  <span dir="ltr">{money(r.bal)}</span>
                </b>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
