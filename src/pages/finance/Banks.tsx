import { arDays } from '../../lib/ar';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  CheckCheck,
  CreditCard,
  FileCheck2,
  Flag,
  Link2,
  Sparkles,
  UsersRound,
} from 'lucide-react';
import type { Voucher } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { ACC } from '../../data/engine';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  DataTable,
  Empty,
  Field,
  Modal,
  NumberInput,
  PageHeader,
  Select,
  Tabs,
} from '../../components/ui';
import { Sparkline } from '../../components/charts';
import { bankAccounts } from '../../lib/accounts';
import { accountMap, balances, cashPosition, custBalances, customerMap } from '../../lib/selectors';
import { TODAY, addDays, daysFromToday, fmtDate, fmtDateShort } from '../../lib/dates';
import { money, money0 } from '../../lib/format';
import { r2 } from '../../lib/num';
import { ChequeActions, ChequeBadge } from './Cheque';
import { OpeningBalances } from './OpeningBalances';

const ICON: Record<string, typeof Banknote> = {
  [ACC.cash]: Banknote,
  [ACC.repCash]: UsersRound,
  [ACC.cheques]: FileCheck2,
  [ACC.mada]: CreditCard,
};
export default function Banks() {
  const db = useDB(),
    may = useMay(),
    act = useAct(),
    nav = useNavigate(),
    am = accountMap(db),
    pos = cashPosition(db),
    bal = balances(db),
    cm = customerMap(db),
    own = db.mode === 'company',
    [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'cheques' ? 'cheques' : 'recon';
  const [bank, setBank] = useState<string>(ACC.bankNcb),
    [tr, setTr] = useState(false);
  const [f, setF] = useState<string>(ACC.cash),
    [t, setT] = useState<string>(ACC.bankNcb),
    [amt, setAmt] = useState<number | ''>('');
  const trend = useMemo(() => {
    const days = Array.from({ length: 30 }, (_, i) => addDays(TODAY, i - 29));
    return new Map(
      pos.rows.map(r => {
        const d = new Map<string, number>();
        let b = 0;
        for (const j of db.journal)
          for (const l of j.lines)
            if (l.account === r.code) {
              if (j.date < days[0]) b += l.debit - l.credit;
              else d.set(j.date, (d.get(j.date) ?? 0) + l.debit - l.credit);
            }
        return [r.code, days.map(x => (b += d.get(x) ?? 0))];
      }),
    );
  }, [db, pos]);
  const from = addDays(TODAY, -10),
    feeRef = `FEE-${TODAY.slice(5, 7)}`;
  const book = useMemo(
    () =>
      db.journal
        .filter(j => j.date > from)
        .flatMap(j =>
          j.lines
            .filter(l => l.account === bank)
            .map((l, i) => ({ id: `${j.id}-${i}`, je: j.id, date: j.date, memo: j.memo, v: r2(l.debit - l.credit) })),
        )
        .reverse(),
    [db, bank, from],
  );
  // The demo plays a bank feed: everything in the books except today's entries, plus two lines the books do not have yet. A company
  // types the balance of its real statement instead.
  const payer = [...custBalances(db)]
      .filter(([, v]) => v > 6000 && v < 30000)
      .map(([id]) => id)
      .sort()[0],
    pRef = 'TRF880142';
  const feeDone = db.journal.some(j => j.memo.includes(feeRef)),
    inDone = db.vouchers.some(v => v.ref === pRef);
  const extra = own
    ? []
    : bank === ACC.bankNcb
      ? feeDone
        ? []
        : [{ id: 'x1', date: addDays(TODAY, -1), desc: `رسوم خدمات بنكية ${feeRef}`, v: -57.5, kind: 'fee' as const }]
      : inDone || !payer
        ? []
        : [
            {
              id: 'x2',
              date: addDays(TODAY, -1),
              desc: `حوالة واردة ${pRef} - ${cm.get(payer)?.name}`,
              v: 5000,
              kind: 'in' as const,
            },
          ];
  const stmt = r2(
    (bal.get(bank) ?? 0) - book.filter(b => b.date === TODAY).reduce((s, b) => s + b.v, 0) + extra.reduce((s, x) => s + x.v, 0),
  );
  const waiting = (v: Voucher) => v.chequeStatus === 'collecting' && v.kind === 'receipt';
  const chq = db.vouchers
    .filter(v => v.method === 'cheque')
    .slice()
    .sort((a, b) => Number(waiting(b)) - Number(waiting(a)) || (a.chequeDue ?? '').localeCompare(b.chequeDue ?? ''));
  const coll = chq.filter(waiting);
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'البنوك والشيكات']}
        title="البنوك والصندوق والشيكات"
        sub={`إجمالي السيولة ${money0(pos.total)} ر.س`}
        actions={
          <>
            {own && (
              <Button op="openBalances" icon={<Flag className="h-4 w-4" />} onClick={() => setParams({ open: '1' })}>
                أرصدة البداية
              </Button>
            )}
            <Button op="journal" variant="primary" icon={<ArrowLeftRight className="h-4 w-4" />} onClick={() => setTr(true)}>
              تحويل أو إيداع
            </Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        {pos.rows.map(r => {
          const I = ICON[r.code] ?? Building2;
          return (
            <button
              key={r.code}
              onClick={() => nav(`/finance/ledger/${r.code}`)}
              className="rounded-2xl border border-line bg-white p-4 text-right hover:shadow-card"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-plum-50 text-plum-700">
                  <I className="h-4 w-4" />
                </span>
                <Sparkline values={trend.get(r.code)!} width={70} />
              </div>
              <div className="mt-3 truncate text-xs text-ink-3">{r.name}</div>
              <div className="mt-0.5 text-lg font-semibold tabular-nums">{money0(r.balance)}</div>
            </button>
          );
        })}
      </div>
      <Tabs
        className="mb-4"
        value={tab}
        onChange={x => setParams(x === 'cheques' ? { tab: x } : {}, { replace: true })}
        items={[
          { value: 'recon', label: 'المطابقة البنكية' },
          { value: 'cheques', label: 'الشيكات', count: coll.length || undefined },
        ]}
      />
      {tab === 'recon' ? (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Card pad={false} className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <Select className="!h-9 !w-64" aria-label="البنك" value={bank} onChange={e => setBank(e.target.value)}>
                {bankAccounts(db).map(b => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </Select>
              {own ? (
                <span className="text-xs text-ink-3">حركة آخر 10 أيام في الدفاتر</span>
              ) : (
                <Badge tone={extra.length ? 'gold' : 'ok'} dot>
                  {extra.length ? `${extra.length} حركة تحتاج قراراً` : 'كل الحركات مطابقة'}
                </Badge>
              )}
            </div>
            {extra.map(x => (
              <div key={x.id} className="border-b border-line bg-ai-bg/50 px-5 py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Badge tone="warn">في كشف البنك فقط</Badge>
                  <span className="text-sm font-medium">{x.desc}</span>
                  <span className="text-xs text-ink-3">{fmtDateShort(x.date)}</span>
                  <b className={cn('ms-auto tabular-nums', x.v < 0 ? 'text-bad' : 'text-ok')}>
                    <span dir="ltr">{money(x.v)}</span>
                  </b>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                  <Sparkles className="h-3.5 w-3.5 text-ai" />
                  <span className="text-ink-2">
                    {x.kind === 'fee'
                      ? 'رسوم شهرية من البنك. المقترح: قيد على رسوم بنكية وضريبة مدخلات.'
                      : 'اسم المحوّل يطابق عميلاً عليه رصيد. المقترح: سند قبض يوزع على أقدم فواتيره.'}
                  </span>
                  {x.kind === 'fee' ? (
                    <Button
                      op="journal"
                      size="sm"
                      variant="dark"
                      onClick={() =>
                        act('journal', {
                          date: x.date,
                          memo: `رسوم خدمات بنكية ${feeRef}`,
                          lines: [
                            { account: ACC.bankFees, debit: 50, credit: 0 },
                            { account: ACC.vatIn, debit: 7.5, credit: 0 },
                            { account: ACC.bankNcb, debit: 0, credit: 57.5 },
                          ],
                        })
                      }
                    >
                      اعتماد القيد
                    </Button>
                  ) : (
                    <Button
                      op="voucher"
                      size="sm"
                      variant="dark"
                      onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${payer}&amt=${x.v}&ref=${pRef}`)}
                    >
                      إنشاء سند القبض
                    </Button>
                  )}
                </div>
              </div>
            ))}
            <div className="max-h-[520px] overflow-auto">
              {book.map(b => (
                <button
                  key={b.id}
                  onClick={() => nav(`/finance/journal?je=${b.je}`)}
                  className="flex w-full items-center gap-3 border-b border-line/70 px-5 py-2.5 text-right text-sm hover:bg-canvas/60"
                >
                  {own ? null : b.date === TODAY ? (
                    <Badge>لم يظهر في الكشف بعد</Badge>
                  ) : (
                    <Badge tone="ok">
                      <Link2 className="h-3 w-3" />
                      مطابق
                    </Badge>
                  )}
                  <span className="min-w-0 flex-1 truncate text-xs">{b.memo}</span>
                  <span className="text-2xs text-ink-3">{fmtDateShort(b.date)}</span>
                  <b className={cn('w-28 text-left tabular-nums', b.v < 0 ? 'text-ink' : 'text-ok')}>
                    <span dir="ltr">{money(b.v)}</span>
                  </b>
                </button>
              ))}
              {!book.length && <Empty title="لا توجد حركة على هذا الحساب" sub="تظهر هنا التحويلات والشيكات وسندات الصرف" />}
            </div>
          </Card>
          {own && <StatementCheck key={bank} book={bal.get(bank) ?? 0} />}
          <Card className={cn(own && 'hidden')}>
            <CardHeader title="ملخص المطابقة" sub="كشف البنك هنا محاكاة، ويُربط لاحقاً بالبنك أو بملف الكشف" />
            <div className="space-y-2.5 text-sm">
              {(
                [
                  ['رصيد كشف البنك', stmt],
                  ['حركات اليوم لم تظهر بعد', book.filter(b => b.date === TODAY).reduce((s, b) => s + b.v, 0)],
                  ['في الكشف وليست في الدفاتر', -extra.reduce((s, x) => s + x.v, 0)],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <span className="text-ink-3">{k}</span>
                  <span dir="ltr" className="tabular-nums">
                    {money(v)}
                  </span>
                </div>
              ))}
              <div className="flex justify-between border-t border-line pt-2.5 font-semibold">
                <span>الرصيد في الدفاتر</span>
                <span dir="ltr" className="tabular-nums">
                  {money(bal.get(bank) ?? 0)}
                </span>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2 rounded-xl bg-canvas p-3 text-xs text-ink-2">
              <CheckCheck className="h-4 w-4 text-ok" />
              {book.filter(b => b.date !== TODAY).length} حركة طُوبقت آلياً في آخر 10 أيام
            </div>
          </Card>
        </div>
      ) : (
        <DataTable
          rows={chq}
          empty="لا توجد شيكات"
          rowKey={v => v.id}
          rowTo={v => `/finance/vouchers/${v.id}`}
          pageSize={15}
          search={v => `${v.chequeNo} ${v.partyName}`}
          columns={[
            { key: 'n', header: 'رقم الشيك', cell: v => <span className="num font-semibold">{v.chequeNo}</span> },
            { key: 'p', header: 'الطرف', cell: v => v.partyName },
            {
              key: 'b',
              header: 'البنك',
              cell: v => <span className="text-xs text-ink-3">{v.chequeBank ?? am.get(v.cashAccount)?.name}</span>,
            },
            {
              key: 'd',
              header: 'الاستحقاق',
              cell: v => {
                const d = daysFromToday(v.chequeDue ?? v.date);
                return (
                  <span>
                    {fmtDate(v.chequeDue)}
                    {waiting(v) && (
                      <Badge className="ms-2" tone={d <= 0 ? 'bad' : d <= 5 ? 'gold' : 'neutral'}>
                        {d <= 0 ? 'مستحق الآن' : `بعد ${arDays(d)}`}
                      </Badge>
                    )}
                  </span>
                );
              },
              sort: v => v.chequeDue ?? '',
            },
            { key: 'a', header: 'المبلغ', align: 'end', cell: v => <b>{money(v.amountSar)}</b>, sort: v => v.amountSar },
            {
              key: 's',
              header: 'الحالة',
              cell: v => <ChequeBadge v={v} />,
            },
            {
              key: 'x',
              header: '',
              cell: v => waiting(v) && <ChequeActions v={v} size="sm" />,
            },
          ]}
        />
      )}
      {params.get('open') && may('openBalances') && <OpeningBalances onClose={() => setParams({})} />}
      {tr && (
        <Modal
          open
          onClose={() => setTr(false)}
          title="تحويل بين الحسابات"
          width={440}
          footer={
            <>
              <Button onClick={() => setTr(false)}>إلغاء</Button>
              <Button
                variant="primary"
                disabled={!amt || f === t || Number(amt) > (bal.get(f) ?? 0)}
                onClick={async () => {
                  const r = await act('journal', {
                    date: TODAY,
                    memo: `تحويل من ${am.get(f)!.name} إلى ${am.get(t)!.name}`,
                    lines: [
                      { account: t, debit: Number(amt), credit: 0 },
                      { account: f, debit: 0, credit: Number(amt) },
                    ],
                  });
                  if (r.ok) {
                    setTr(false);
                    setAmt('');
                  }
                }}
              >
                ترحيل
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            {(
              [
                ['من', f, setF],
                ['إلى', t, setT],
              ] as const
            ).map(([l, v, s]) => (
              <Field key={l} label={l}>
                <Select value={v} onChange={e => s(e.target.value)}>
                  {[ACC.cash, ...bankAccounts(db).map(a => a.code)].map(c => (
                    <option key={c} value={c}>
                      {am.get(c)!.name} ({money0(bal.get(c) ?? 0)})
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
            <Field label="المبلغ" error={Number(amt) > (bal.get(f) ?? 0) ? 'أكبر من الرصيد' : undefined}>
              <NumberInput autoFocus className="!h-12 !text-xl" value={amt} onValue={setAmt} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Compares the books with the balance the bank shows, typed by hand until a statement can be read. */
function StatementCheck({ book }: { book: number }) {
  const [stmt, setStmt] = useState<number | ''>(''),
    diff = r2(Number(stmt || 0) - book);
  return (
    <Card>
      <CardHeader title="مطابقة مع كشف البنك" sub="اكتب الرصيد الظاهر في تطبيق البنك" />
      <Field label="رصيد كشف البنك">
        <NumberInput signed value={stmt} onValue={setStmt} placeholder="0.00" />
      </Field>
      <div className="mt-4 flex justify-between text-sm">
        <span className="text-ink-3">الرصيد في الدفاتر</span>
        <b className="tabular-nums" dir="ltr">
          {money(book)}
        </b>
      </div>
      {stmt !== '' && (
        <div className={cn('mt-3 rounded-xl p-3 text-sm leading-6', diff ? 'bg-warn-bg text-warn' : 'bg-ok-bg text-ok')}>
          {!diff
            ? 'الرصيدان متطابقان'
            : diff > 0
              ? `في البنك زيادة ${money(diff)} ر.س: قبض أو تحويل لم يُسجل في النظام، أو شيك كتبناه ولم يُصرف بعد`
              : `في البنك نقص ${money(-diff)} ر.س: رسوم أو صرف لم يُسجل في النظام`}
        </div>
      )}
    </Card>
  );
}
