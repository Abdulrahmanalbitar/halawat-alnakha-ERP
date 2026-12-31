import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowDownLeft, FileText, Printer, Undo2 } from 'lucide-react';
import { useDB, useOpens } from '../../data/store';
import { Empty, NotThere } from '../../components/ui';
import { Chat } from '../../components/my/doc';
import { Act, Block, Chip, ChipRow, Fact, Group, Page, Row, RowIcon } from '../../components/my/parts';
import { StatementPaper } from '../../components/print/StatementPaper';
import { fmtDateShort, fmtMonth, monthKey } from '../../lib/dates';
import { printPage } from '../../lib/export';
import { money, money0 } from '../../lib/format';
import { statementMessage } from '../../lib/messages';
import { dueRows } from '../../lib/plan';
import { customerMap } from '../../lib/selectors';
import { MOVE, PERIODS, paperOf, statementOf, type Period } from '../../lib/statement';

/** A customer's account, to go through with him or to send him. */
export default function Statement() {
  const db = useDB(),
    { id } = useParams(),
    nav = useNavigate(),
    opens = useOpens(),
    [period, setPeriod] = useState<Period>('recent'),
    c = customerMap(db).get(id ?? '');
  if (!c || c.guest)
    return (
      <Page title="كشف حساب" parent="/my/customers">
        <NotThere title="هذا العميل ليس في قائمتك" list="رجوع إلى عملائي" to="/my/customers" />
      </Page>
    );
  const s = statementOf(db, c.id, period),
    late = dueRows(db).late.find(x => x.c.id === c.id)?.total ?? 0,
    rows = [...s.rows].reverse(),
    months = [...new Set(rows.map(r => monthKey(r.date)))];
  return (
    <>
      <Page
        title="كشف حساب"
        sub={c.name}
        parent={`/my/customers/${c.id}`}
        top={
          <ChipRow>
            {(Object.keys(PERIODS) as Period[]).map(k => (
              <Chip key={k} on={k === period} onClick={() => setPeriod(k)}>
                {PERIODS[k]}
              </Chip>
            ))}
          </ChipRow>
        }
        footer={
          <div className="flex gap-2">
            <Chat look="main" className="flex-1" phone={c.accountantPhone || c.phone} text={statementMessage(db, c)}>
              أرسله له
            </Chat>
            <Act look="soft" icon={<Printer className="h-5 w-5" />} onClick={printPage}>
              طباعة
            </Act>
          </div>
        }
      >
        <div className="no-print">
          <Block className="grid grid-cols-2 gap-3">
            <Fact label={s.balance < -0.5 ? 'له مقدماً' : 'عليه الآن'} tone={s.balance < -0.5 ? 'ok' : undefined}>
              {money(Math.abs(s.balance))}
            </Fact>
            <Fact label="منها متأخر" tone={late ? 'bad' : undefined}>
              {money0(late)}
            </Fact>
          </Block>
          {!rows.length && <Empty title="لا توجد حركة في هذه الفترة" />}
          {months.map(m => (
            <div key={m}>
              <Group>{fmtMonth(m)}</Group>
              <Block flush className="divide-y divide-line overflow-hidden">
                {rows
                  .filter(r => monthKey(r.date) === m)
                  .map(r => {
                    const to = r.ref?.startsWith('RV-')
                        ? `/my/receipts/${r.ref}`
                        : `/sales/${r.kind === 'return' ? 'returns' : 'invoices'}/${r.ref}`,
                      known = ['receipt', 'invoice', 'return'].includes(r.kind);
                    return (
                      <Row
                        key={r.jeId}
                        icon={
                          <RowIcon tone={r.credit ? 'ok' : 'plum'}>
                            {r.kind === 'return' ? <Undo2 /> : r.credit ? <ArrowDownLeft /> : <FileText />}
                          </RowIcon>
                        }
                        title={
                          <>
                            {MOVE[r.kind] ?? 'قيد'} <span className="font-normal text-ink-3">{fmtDateShort(r.date)}</span>
                          </>
                        }
                        sub={paperOf(r)}
                        end={
                          <span className={r.credit ? 'text-ok' : ''} dir="ltr">
                            {r.credit ? `-${money(r.credit)}` : money(r.debit)}
                          </span>
                        }
                        endSub={<span className="tabular-nums">الرصيد {money0(r.balance)}</span>}
                        onClick={known && opens(to) ? () => nav(to) : undefined}
                      />
                    );
                  })}
              </Block>
            </div>
          ))}
          {s.before !== undefined && Math.abs(s.before) > 0.5 && (
            <Block flush className="mt-3">
              <Row title="رصيد ما قبله" sub={`قبل ${fmtDateShort(s.from)}`} end={money(s.before)} />
            </Block>
          )}
        </div>
      </Page>
      <StatementPaper c={c} s={s} className="hidden print:block" />
    </>
  );
}
