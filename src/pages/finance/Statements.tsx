import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import type { DB } from '../../data/types';
import { useDB } from '../../data/store';
import { ACC, ledgerTotals } from '../../data/engine';
import { Badge, Card, CardHeader, cn, PageHeader, Segmented, Stat, Tabs } from '../../components/ui';
import { BarChart } from '../../components/charts';
import { Logo } from '../../components/brand';
import { PrintButton } from '../../components/common';
import { moneyAccounts } from '../../lib/accounts';
import { accountMap, firstDay } from '../../lib/selectors';
import { TODAY, addDays, diffDays, fmtDate, fmtMonth, monthKey } from '../../lib/dates';
import { compact, money0, pct } from '../../lib/format';
import { r2, sumBy } from '../../lib/num';

type T = Map<string, { debit: number; credit: number }>;
const net = (t: T, code: string, debit: boolean) => {
  const b = t.get(code);
  return b ? r2(debit ? b.debit - b.credit : b.credit - b.debit) : 0;
};
function pnl(db: DB, from: string, to: string) {
  const t = ledgerTotals(db, { from, to });
  /** The accounts of a group, besides the ones that have a line of their own. */
  const rest = (parent: string, debit: boolean, own: string[] = []) =>
      db.accounts
        .filter(a => a.parent === parent && !a.isGroup && !own.includes(a.code))
        .map(a => ({ code: a.code, name: a.name, v: net(t, a.code, debit) })),
    sum = (list: { v: number }[]) => r2(sumBy(list, x => x.v));
  const sales = net(t, ACC.sales, false),
    ret = net(t, ACC.salesRet, true) + net(t, ACC.salesDisc, true),
    rev = r2(sales - ret),
    cogs = net(t, ACC.cogs, true),
    direct = rest('51', true, [ACC.cogs]),
    gross = r2(rev - cogs - sum(direct)),
    opex = rest('52', true),
    ox = sum(opex),
    income = rest('4', false, [ACC.sales, ACC.salesRet, ACC.salesDisc]);
  return { sales, ret, rev, cogs, direct, gross, opex, ox, income, profit: r2(gross - ox + sum(income)) };
}
function cashflow(db: DB, from: string, to: string) {
  const m = new Map<string, number>(),
    vk = new Map(db.vouchers.map(v => [v.id, v.partyType])),
    money = new Set(moneyAccounts(db).map(a => a.code));
  let opening = 0;
  for (const j of db.journal) {
    if (j.date > to) continue;
    const d = j.lines.reduce((s, l) => s + (money.has(l.account) ? l.debit - l.credit : 0), 0);
    if (j.date < from) {
      opening += d;
      continue;
    }
    if (Math.abs(d) < 0.005) continue;
    const k = j.source.kind,
      ref = j.source.ref ?? '',
      pt = vk.get(ref);
    const key =
      k === 'invoice' || k === 'pos' || k === 'return'
        ? 'مبيعات نقدية ومدى'
        : k === 'receipt'
          ? pt === 'customer'
            ? 'متحصلات من العملاء'
            : 'متحصلات أخرى'
          : k === 'payment'
            ? pt === 'supplier'
              ? 'مدفوعات للموردين والشحن والجمارك'
              : pt === 'employee'
                ? 'سلف الموظفين'
                : 'مصروفات تشغيلية'
            : k === 'payroll' || k === 'commission'
              ? 'رواتب وتأمينات وعمولات'
              : ref === 'VAT'
                ? 'سداد ضريبة القيمة المضافة'
                : k === 'opening'
                  ? 'رأس المال والرصيد الافتتاحي'
                  : j.lines.some(l => l.account === ACC.salaries || l.account === ACC.gosi || l.account === ACC.wages)
                    ? 'رواتب وتأمينات وعمولات'
                    : j.lines.some(l => l.account.startsWith('15'))
                      ? 'شراء أصول ثابتة'
                      : j.lines.some(l => l.account.startsWith('3'))
                        ? 'مسحوبات الشركاء'
                        : 'رسوم بنكية وتسويات';
    m.set(key, (m.get(key) ?? 0) + d);
  }
  const rows = [...m].map(([k, v]) => ({ k, v: r2(v) })).sort((a, b) => b.v - a.v),
    chg = r2(rows.reduce((s, r) => s + r.v, 0));
  return { rows, opening: r2(opening), chg, closing: r2(opening + chg) };
}
const N = ({ v, strong }: { v: number; strong?: boolean }) => (
  <span dir="ltr" className={cn('tabular-nums', strong && 'font-semibold', v < 0 && 'text-bad')}>
    {v < 0 ? `(${money0(-v)})` : money0(v)}
  </span>
);
const Row = ({
  l,
  v,
  w,
  strong,
  ind,
  big,
  code,
  inv,
}: {
  l: string;
  v: number;
  w?: number;
  strong?: boolean;
  ind?: boolean;
  big?: boolean;
  code?: string;
  inv?: boolean;
}) => {
  const nav = useNavigate();
  const ch = w !== undefined && Math.abs(w) >= 100 ? (v - w) / Math.abs(w) : null;
  return (
    <div
      onClick={code ? () => nav(`/finance/ledger/${code}`) : undefined}
      className={cn(
        'grid items-center border-b border-line/70 px-3 py-2.5 text-xs sm:px-6 sm:text-sm',
        w !== undefined
          ? 'grid-cols-[minmax(0,1fr)_86px_86px_44px] sm:grid-cols-[minmax(0,1fr)_120px_120px_70px]'
          : 'grid-cols-[minmax(0,1fr)_120px] sm:grid-cols-[minmax(0,1fr)_140px]',
        strong && 'bg-canvas/60 font-semibold',
        big && '!border-0 bg-plum-800 !py-3.5 text-white',
        code && 'cursor-pointer hover:bg-canvas/60',
      )}
    >
      <span className={cn(ind && 'ps-5 text-ink-2')}>{l}</span>
      <span className="text-left">
        <span dir="ltr" className={cn('tabular-nums', v < 0 && !big && 'text-bad')}>
          {v < 0 ? `(${money0(-v)})` : money0(v)}
        </span>
      </span>
      {w !== undefined && (
        <>
          <span className={cn('text-left tabular-nums', big ? 'text-white/70' : 'text-ink-3')} dir="ltr">
            {w < 0 ? `(${money0(-w)})` : money0(w)}
          </span>
          <span className="text-left text-2xs">
            {ch !== null && Math.abs(ch) < 9.99 && Math.abs(ch) >= 0.005 && (
              <span dir="ltr" className={big ? 'text-white/80' : (inv ? ch > 0 : ch < 0) ? 'text-bad' : 'text-ok'}>
                {ch > 0 ? '+' : ''}
                {pct(ch, 0)}
              </span>
            )}
          </span>
        </>
      )}
    </div>
  );
};

export default function Statements() {
  const db = useDB(),
    am = accountMap(db);
  const first = firstDay(db),
    m0 = `${TODAY.slice(0, 7)}-01`,
    le = addDays(m0, -1),
    l0 = `${le.slice(0, 7)}-01`;
  const [tab, setTab] = useState<'pl' | 'bs' | 'cf'>('pl'),
    [p, setP] = useState<'month' | 'last' | 'all'>(first < m0 ? 'last' : 'month');
  const [from, to] = p === 'month' ? [m0, TODAY] : p === 'last' ? [l0, le] : [first, TODAY];
  const len = diffDays(to, from) + 1,
    prev = p === 'last' ? [`${addDays(l0, -1).slice(0, 7)}-01`, addDays(l0, -1)] : [addDays(from, -len), addDays(from, -1)],
    hasPrev = p !== 'all' && prev[0] >= first;
  const a = useMemo(() => pnl(db, from, to), [db, from, to]),
    b = useMemo(() => pnl(db, prev[0], prev[1]), [db, prev[0], prev[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const cf = useMemo(() => cashflow(db, from, to), [db, from, to]);
  const months = useMemo(
    () =>
      [...new Set(db.journal.map(j => monthKey(j.date)))].sort().map(m => {
        const e = m === TODAY.slice(0, 7) ? TODAY : addDays(`${addDays(`${m}-28`, 5).slice(0, 7)}-01`, -1);
        const x = pnl(db, `${m}-01`, e);
        return { m, rev: x.rev, profit: x.profit };
      }),
    [db],
  );
  const bs = useMemo(() => {
    const t = ledgerTotals(db);
    const g = (codes: string[], d: boolean) =>
      codes.map(c => ({ code: c, name: am.get(c)!.name, v: net(t, c, d) })).filter(x => Math.abs(x.v) > 0.005);
    const leaf = (pre: string[]) => db.accounts.filter(x => !x.isGroup && pre.some(k => x.parent === k)).map(x => x.code);
    const s = (r: { v: number }[]) => r2(r.reduce((q, x) => q + x.v, 0));
    const ca = g(leaf(['110', '115', '130', '11']), true),
      fa = g(leaf(['15']), true),
      cl = g(leaf(['21']), false),
      nl = g(leaf(['22']), false),
      eq = g(leaf(['3']), false),
      pr = pnl(db, first, TODAY).profit;
    eq.push({ code: '', name: 'أرباح الفترة الحالية', v: pr });
    return { ca, fa, cl, nl, eq, A: r2(s(ca) + s(fa)), L: r2(s(cl) + s(nl)), E: s(eq), s };
  }, [db, am, first]);
  const w = (x: number) => (hasPrev ? x : undefined);
  /** The accounts that moved in either period; `sign` shows an expense in brackets. */
  const lines = (now: typeof a.opex, before: typeof a.opex, sign: 1 | -1) =>
    now
      .map((x, k) => ({ ...x, old: before[k].v }))
      .filter(x => x.v || x.old)
      .map(x => <Row key={x.code} l={x.name} v={sign * x.v} w={w(sign * x.old)} ind code={x.code} />);
  const title = tab === 'pl' ? 'قائمة الدخل' : tab === 'bs' ? 'الميزانية العمومية' : 'قائمة التدفقات النقدية';
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'القوائم المالية']}
        title="القوائم المالية"
        sub="من القيود مباشرة، اضغط على أي سطر لترى حركته"
        actions={<PrintButton />}
      />
      <div className="no-print mb-4 flex flex-wrap items-end justify-between gap-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'pl', label: 'قائمة الدخل' },
            { value: 'bs', label: 'الميزانية العمومية' },
            { value: 'cf', label: 'التدفقات النقدية' },
          ]}
        />
        {tab !== 'bs' && (
          <Segmented
            size="sm"
            value={p}
            onChange={setP}
            items={[
              { value: 'last', label: fmtMonth(l0.slice(0, 7)) },
              { value: 'month', label: 'الشهر الحالي' },
              { value: 'all', label: 'منذ البداية' },
            ]}
          />
        )}
      </div>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card pad={false} className="print-sheet overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-6 py-4">
            <div>
              <div className="text-base font-semibold">{title}</div>
              <div className="text-xs text-ink-3">
                {tab === 'bs' ? `كما في ${fmtDate(TODAY)}` : `من ${fmtDate(from)} إلى ${fmtDate(to)}`} · بالريال السعودي
              </div>
            </div>
            <Logo />
          </div>
          {tab === 'pl' && (
            <>
              {hasPrev && (
                <div className="grid grid-cols-[minmax(0,1fr)_86px_86px_44px] border-b border-line px-3 py-2 text-2xs text-ink-3 sm:grid-cols-[minmax(0,1fr)_120px_120px_70px] sm:px-6">
                  <span />
                  <span className="text-left">الفترة</span>
                  <span className="text-left">السابقة</span>
                  <span className="text-left">التغير</span>
                </div>
              )}
              <Row l="المبيعات" v={a.sales} w={w(b.sales)} code={ACC.sales} />
              <Row l="ناقص: مردودات وخصومات" v={-a.ret} w={w(-b.ret)} ind code={ACC.salesRet} />
              <Row l="صافي المبيعات" v={a.rev} w={w(b.rev)} strong />
              <Row l="تكلفة البضاعة المباعة" v={-a.cogs} w={w(-b.cogs)} ind code={ACC.cogs} />
              {lines(a.direct, b.direct, -1)}
              <Row l={`مجمل الربح (${pct(a.rev ? a.gross / a.rev : 0)})`} v={a.gross} w={w(b.gross)} strong />
              {lines(a.opex, b.opex, -1)}
              <Row l="إجمالي المصروفات التشغيلية" v={-a.ox} w={w(-b.ox)} strong />
              {lines(a.income, b.income, 1)}
              <Row l="صافي الربح قبل الزكاة" v={a.profit} w={w(b.profit)} big />
            </>
          )}
          {tab === 'bs' && (
            <>
              {(
                [
                  ['الأصول المتداولة', bs.ca],
                  ['الأصول غير المتداولة', bs.fa],
                ] as const
              ).map(([h, r]) => (
                <div key={h}>
                  <Row l={h} v={bs.s(r)} strong />
                  {r.map(x => (
                    <Row key={x.code} l={x.name} v={x.v} ind code={x.code} />
                  ))}
                </div>
              ))}
              <Row l="إجمالي الأصول" v={bs.A} big />
              {(
                [
                  ['الخصوم المتداولة', bs.cl],
                  ['الخصوم غير المتداولة', bs.nl],
                  ['حقوق الملكية', bs.eq],
                ] as const
              ).map(([h, r]) => (
                <div key={h}>
                  <Row l={h} v={bs.s(r)} strong />
                  {r.map(x => (
                    <Row key={x.name} l={x.name} v={x.v} ind code={x.code || undefined} />
                  ))}
                </div>
              ))}
              <Row l="إجمالي الخصوم وحقوق الملكية" v={r2(bs.L + bs.E)} big />
            </>
          )}
          {tab === 'cf' && (
            <>
              <Row l="النقد أول الفترة" v={cf.opening} strong />
              {cf.rows
                .filter(r => r.v > 0)
                .map(r => (
                  <Row key={r.k} l={r.k} v={r.v} ind />
                ))}
              <Row l="إجمالي المتحصلات" v={r2(cf.rows.filter(r => r.v > 0).reduce((s, r) => s + r.v, 0))} strong />
              {cf.rows
                .filter(r => r.v < 0)
                .map(r => (
                  <Row key={r.k} l={r.k} v={r.v} ind />
                ))}
              <Row l="إجمالي المدفوعات" v={r2(cf.rows.filter(r => r.v < 0).reduce((s, r) => s + r.v, 0))} strong />
              <Row l="صافي التغير في النقد" v={cf.chg} strong />
              <Row l="النقد آخر الفترة" v={cf.closing} big />
            </>
          )}
        </Card>
        <div className="no-print space-y-4">
          {tab === 'bs' ? (
            <Card>
              <CardHeader title="فحص التوازن" />
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle2 className={cn('h-5 w-5', Math.abs(bs.A - bs.L - bs.E) < 0.05 ? 'text-ok' : 'text-bad')} />
                الأصول = الخصوم + حقوق الملكية
              </div>
              <div className="mt-4 grid grid-cols-2 gap-4">
                <Stat
                  label="نسبة التداول"
                  value={bs.s(bs.cl) > 0 ? (bs.s(bs.ca) / bs.s(bs.cl)).toFixed(2) : '—'}
                  hint="الجيد فوق 1.5"
                />
                <Stat label="المديونية" value={bs.A ? pct(bs.L / bs.A, 0) : '—'} hint="خصوم إلى أصول" />
              </div>
            </Card>
          ) : (
            <Card className="grid grid-cols-2 gap-5">
              {tab === 'pl' ? (
                <>
                  <Stat label="صافي المبيعات" value={compact(a.rev)} unit="ر.س" />
                  <Stat label="صافي الربح" value={compact(a.profit)} unit="ر.س" />
                  <Stat label="هامش مجمل" value={pct(a.rev ? a.gross / a.rev : 0)} />
                  <Stat label="هامش صافي" value={pct(a.rev ? a.profit / a.rev : 0)} />
                </>
              ) : (
                <>
                  <Stat label="أول الفترة" value={compact(cf.opening)} />
                  <Stat label="آخر الفترة" value={compact(cf.closing)} />
                  <Stat label="صافي التغير" value={compact(cf.chg)} />
                </>
              )}
            </Card>
          )}
          <Card>
            <CardHeader title="صافي المبيعات الشهرية" />
            <BarChart
              height={150}
              data={months.map(m => ({ label: fmtMonth(m.m).split(' ')[0], sub: fmtMonth(m.m), value: Math.round(m.rev) }))}
            />
          </Card>
          <Card>
            <CardHeader title="صافي الربح الشهري" sub="الشهر الجاري قبل ترحيل رواتبه ومصاريف نهاية الشهر" />
            <div className="space-y-2">
              {months.map(m => (
                <div key={m.m} className="flex items-center justify-between text-sm">
                  <span className="text-ink-3">
                    {fmtMonth(m.m)}
                    {m.m === TODAY.slice(0, 7) && ' (جارٍ)'}
                  </span>
                  <span className="flex items-center gap-2">
                    <N v={m.profit} strong />
                    <Badge tone={m.profit >= 0 ? 'ok' : 'bad'}>{pct(m.rev ? m.profit / m.rev : 0, 0)}</Badge>
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
