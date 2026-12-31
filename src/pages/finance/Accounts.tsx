import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, FolderTree, Landmark, Pencil, Plus, UsersRound } from 'lucide-react';
import type { Account } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  cn,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Stat,
} from '../../components/ui';
import { CsvButton } from '../../components/common';
import { balances } from '../../lib/selectors';
import { compact, money } from '../../lib/format';
import { TODAY } from '../../lib/dates';
import { nextAccountCode } from '../../lib/accounts';

const TYPE = { asset: 'أصول', liability: 'خصوم', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصروفات' } as const;
export default function Accounts() {
  const db = useDB(),
    nav = useNavigate(),
    bal = balances(db);
  const [shut, setShut] = useState<Set<string>>(new Set()),
    [q, setQ] = useState(''),
    [form, setForm] = useState<Account | true | null>(null);
  const kids = useMemo(() => {
    const m = new Map<string, Account[]>();
    for (const a of [...db.accounts].sort((x, y) => x.code.localeCompare(y.code))) {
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
        sub="دليل مقترح لشركة استيراد وتوزيع، أضف حساباتك أو غيّر أسماءها لتطابق دليل المحاسب"
        actions={
          <>
            <CsvButton
              name={`دليل-الحسابات-${TODAY}`}
              header={['الرمز', 'الاسم', 'النوع', 'الأب', 'الرصيد']}
              rows={() => db.accounts.map(a => [a.code, a.name, TYPE[a.type], a.parent, Math.round(total(a) * 100) / 100])}
            />
            <Button op="accountSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm(true)}>
              حساب
            </Button>
          </>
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
            <div key={a.code} className="group flex items-center border-b border-line/70 hover:bg-canvas">
              <button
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
                  'flex min-w-0 flex-1 items-center gap-2 py-2.5 pe-1 text-right sm:gap-3',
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
              <span className="w-10 shrink-0 pe-1">
                {!a.isGroup && (
                  <IconButton
                    op="accountSave"
                    label={`تعديل اسم ${a.name}`}
                    className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-sm:opacity-60"
                    onClick={() => setForm(a)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </IconButton>
                )}
              </span>
            </div>
          );
        })}
      </Card>
      {form && <AccountForm account={form === true ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}
/** Adds an account under a group, or changes a name. The code stays, because the entries are kept under it. */
function AccountForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    // Groups that already hold accounts, so a new one never lands beside a group
    groups = db.accounts.filter(g => g.isGroup && db.accounts.some(a => a.parent === g.code && !a.isGroup));
  const [name, setName] = useState(account?.name ?? ''),
    [parent, setParent] = useState(account?.parent ?? '52');
  const code = account?.code ?? nextAccountCode(db, parent);
  return (
    <Modal
      open
      onClose={onClose}
      width={440}
      title={account ? 'تعديل اسم الحساب' : 'حساب جديد'}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!name.trim() || name.trim() === account?.name}
            onClick={async () => (await act('accountSave', { account: { code, name, parent }, isNew: !account })).ok && onClose()}
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {!account && (
          <Field label="المجموعة">
            <Select value={parent} onChange={e => setParent(e.target.value)}>
              {groups.map(g => (
                <option key={g.code} value={g.code}>
                  {g.code} · {g.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="الرمز" hint={account ? 'الرمز ثابت لأن القيود مسجلة عليه' : 'يُعطى تلقائياً بعد آخر حساب في المجموعة'}>
          <Input dir="ltr" className="text-right" value={code} disabled />
        </Field>
        <Field label="اسم الحساب">
          <Input autoFocus value={name} onChange={e => setName(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
