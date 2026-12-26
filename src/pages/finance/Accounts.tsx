import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, FolderTree, Landmark, UsersRound } from 'lucide-react';
import type { Account } from '../../data/types';
import { useDB } from '../../data/store';
import { Badge, Card, cn, PageHeader, SearchInput, Stat } from '../../components/ui';
import { CsvButton } from '../../components/common';
import { balances } from '../../lib/selectors';
import { compact, money } from '../../lib/format';
import { TODAY } from '../../lib/dates';

const TYPE = { asset: 'أصول', liability: 'خصوم', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات' } as const;
export default function Accounts() {
  const db = useDB(),
    nav = useNavigate(),
    bal = balances(db);
  const [shut, setShut] = useState<Set<string>>(new Set()),
    [q, setQ] = useState('');
  const kids = useMemo(() => {
    const m = new Map<string, Account[]>();
    for (const a of db.accounts) {
      const k = a.parent ?? '';
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return m;
  }, [db]);
  const total = (a: Account): number =>
    a.isGroup ? (kids.get(a.code) ?? []).reduce((s, x) => s + total(x), 0) : (bal.get(a.code) ?? 0);
  const rows: { a: Account; lvl: number }[] = [];
  const walk = (p: string, lvl: number) => {
    for (const a of kids.get(p) ?? []) {
      rows.push({ a, lvl });
      if (!shut.has(a.code)) walk(a.code, lvl + 1);
    }
  };
  if (q) db.accounts.filter(a => `${a.code} ${a.name}`.includes(q)).forEach(a => rows.push({ a, lvl: 0 }));
  else walk('', 0);
  const root = (c: string) => compact(total(db.accounts.find(a => a.code === c)!));
  const profit = total(db.accounts.find(a => a.code === '4')!) - total(db.accounts.find(a => a.code === '5')!);
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'دليل الحسابات']}
        title="دليل الحسابات"
        sub="دليل مقترح، يُطابق مع ملف Excel عند وصوله"
        actions={
          <CsvButton
            name={`دليل-الحسابات-${TODAY}`}
            header={['الرمز', 'الاسم', 'النوع', 'الأب', 'الرصيد']}
            rows={() => db.accounts.map(a => [a.code, a.name, TYPE[a.type], a.parent, Math.round(total(a) * 100) / 100])}
          />
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-5 md:grid-cols-5">
        <Stat label="الأصول" value={root('1')} unit="ر.س" />
        <Stat label="الخصوم" value={root('2')} unit="ر.س" />
        <Stat label="حقوق الملكية" value={root('3')} unit="ر.س" />
        <Stat label="صافي الربح الحالي" value={compact(profit)} unit="ر.س" />
        <Stat
          label="الحسابات"
          value={db.accounts.filter(a => !a.isGroup).length}
          hint={`في ${db.accounts.filter(a => a.isGroup).length} مجموعة`}
        />
      </Card>
      <div className="mb-3 flex items-center justify-between">
        <SearchInput value={q} onChange={setQ} placeholder="رمز أو اسم الحساب..." className="w-72" />
      </div>
      <Card pad={false} className="overflow-hidden">
        {rows.map(({ a, lvl }) => {
          const t = total(a);
          return (
            <button
              key={a.code}
              onClick={() =>
                a.isGroup
                  ? setShut(s => {
                      const n = new Set(s);
                      if (n.has(a.code)) n.delete(a.code);
                      else n.add(a.code);
                      return n;
                    })
                  : nav(`/finance/ledger/${a.code}`)
              }
              className={cn(
                'flex w-full items-center gap-2 border-b border-line/70 py-2.5 pe-3 text-right hover:bg-canvas sm:gap-3 sm:pe-5',
                lvl === 0 && a.isGroup && 'bg-canvas/70',
              )}
              style={{ paddingInlineStart: `calc(12px + ${lvl} * clamp(8px, 2vw, 26px))` }}
            >
              {a.isGroup ? (
                <ChevronDown className={cn('h-4 w-4 text-ink-3 transition-transform', shut.has(a.code) && 'rotate-90')} />
              ) : (
                <span className="w-4" />
              )}
              {a.isGroup ? (
                <FolderTree className="h-4 w-4 text-plum-500" />
              ) : a.party ? (
                <UsersRound className="h-4 w-4 text-ink-4" />
              ) : (
                <Landmark className="h-4 w-4 text-ink-4" />
              )}
              <span className="num w-9 shrink-0 text-xs text-ink-3 sm:w-14">{a.code}</span>
              <span className={cn('min-w-0 flex-1 text-sm', a.isGroup && 'font-semibold')}>
                {a.name}
                {a.note && <span className="ms-2 text-2xs text-ink-4">{a.note}</span>}
              </span>
              {lvl === 0 && <Badge className="max-sm:hidden">{TYPE[a.type]}</Badge>}
              <span
                className={cn(
                  'shrink-0 text-left text-xs tabular-nums sm:w-36 sm:text-sm',
                  a.isGroup && 'font-semibold',
                  t < 0 && 'text-bad',
                )}
              >
                <span dir="ltr">{money(t)}</span>
              </span>
            </button>
          );
        })}
      </Card>
    </div>
  );
}
