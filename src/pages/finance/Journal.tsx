import { arCount } from '../../lib/ar';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ExternalLink, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { JLine, JournalEntry } from '../../data/types';
import { useAct, useDB, useMay, useOpens } from '../../data/store';
import { ACC } from '../../data/engine';
import {
  Badge,
  Button,
  cn,
  DataTable,
  Drawer,
  Field,
  IconButton,
  Input,
  KV,
  Modal,
  NumberInput,
  PageHeader,
  Segmented,
  Select,
} from '../../components/ui';
import { CsvButton } from '../../components/common';
import { accountMap } from '../../lib/selectors';
import { TODAY, addDays, fmtDate } from '../../lib/dates';
import { money } from '../../lib/format';
import { r2 } from '../../lib/num';
import { JLines, SOURCE, sourceLink } from './shared';

interface R {
  account: string;
  debit: number | '';
  credit: number | '';
  note: string;
}
const E: R = { account: '', debit: '', credit: '', note: '' };
const TPL: { label: string; memo: string; rows: [string, 'd' | 'c'][] }[] = [
  {
    label: 'إيجار مستحق',
    memo: 'إثبات إيجار مستحق',
    rows: [
      [ACC.rent, 'd'],
      [ACC.accrued, 'c'],
    ],
  },
  {
    label: 'إهلاك الشهر',
    memo: 'إهلاك الأصول الثابتة',
    rows: [
      [ACC.depreciation, 'd'],
      [ACC.accDep, 'c'],
    ],
  },
  {
    label: 'إيداع نقدية',
    memo: 'إيداع نقدية الصندوق في البنك',
    rows: [
      [ACC.bankNcb, 'd'],
      [ACC.cash, 'c'],
    ],
  },
  {
    label: 'رسوم بنكية',
    memo: 'رسوم بنكية',
    rows: [
      [ACC.bankFees, 'd'],
      [ACC.bankNcb, 'c'],
    ],
  },
  {
    label: 'تسوية مدى',
    memo: 'تسوية مبيعات مدى',
    rows: [
      [ACC.bankNcb, 'd'],
      [ACC.bankFees, 'd'],
      [ACC.mada, 'c'],
    ],
  },
];
function ManualEntry({ onClose }: { onClose: (id?: string) => void }) {
  const db = useDB(),
    act = useAct();
  const [memo, setMemo] = useState(''),
    [date, setDate] = useState(TODAY),
    [rows, setRows] = useState<R[]>([E, E]);
  const set = (i: number, x: Partial<R>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...x } : r)));
  const d = r2(rows.reduce((s, r) => s + Number(r.debit || 0), 0)),
    c = r2(rows.reduce((s, r) => s + Number(r.credit || 0), 0)),
    diff = r2(d - c);
  // party accounts are posted from their own documents, so the sub-ledgers always agree with the control account
  const leaf = db.accounts.filter(a => !a.isGroup && !a.party && a.code !== ACC.inventory && a.code !== ACC.transit);
  const lines: JLine[] = rows
    .filter(r => r.account && (Number(r.debit) || Number(r.credit)))
    .map(r => ({ account: r.account, debit: Number(r.debit || 0), credit: Number(r.credit || 0), note: r.note || undefined }));
  return (
    <Modal
      open
      onClose={() => onClose()}
      title="قيد يومية يدوي"
      sub="حسابات العملاء والموردين والمخزون تُرحّل من مستنداتها فقط"
      width={820}
      footer={
        <>
          <div className="me-auto flex items-center gap-4 text-sm">
            <span>
              مدين <b className="tabular-nums">{money(d)}</b>
            </span>
            <span>
              دائن <b className="tabular-nums">{money(c)}</b>
            </span>
            <Badge tone={diff === 0 && d > 0 ? 'ok' : 'bad'} dot>
              {diff === 0 && d > 0 ? 'متوازن' : `الفرق ${money(Math.abs(diff))}`}
            </Badge>
          </div>
          <Button onClick={() => onClose()}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={diff !== 0 || d === 0 || !memo.trim() || lines.length < 2}
            onClick={async () => {
              const r = await act('journal', { date, memo, lines });
              if (r.ok) onClose(r.ref);
            }}
          >
            ترحيل القيد
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-2">
        {TPL.map(t => (
          <Button
            key={t.label}
            size="sm"
            variant="soft"
            onClick={() => {
              setMemo(t.memo);
              setRows(t.rows.map(([a]) => ({ ...E, account: a })));
            }}
          >
            {t.label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-[170px_minmax(0,1fr)] gap-3">
        <Field label="التاريخ">
          <Input type="date" max={TODAY} value={date} onChange={e => setDate(e.target.value || TODAY)} />
        </Field>
        <Field label="البيان">
          <Input value={memo} onChange={e => setMemo(e.target.value)} placeholder="شرح القيد" />
        </Field>
      </div>
      <div className="x-scroll mt-4">
        <div className="min-w-[620px] space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_120px_120px_150px_32px] gap-2 text-2xs text-ink-3">
            <span>الحساب</span>
            <span>مدين</span>
            <span>دائن</span>
            <span>ملاحظة</span>
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_120px_120px_150px_32px] items-center gap-2">
              <Select value={r.account} onChange={e => set(i, { account: e.target.value })}>
                <option value="">اختر الحساب...</option>
                {leaf.map(a => (
                  <option key={a.code} value={a.code}>
                    {a.code} - {a.name}
                  </option>
                ))}
              </Select>
              <NumberInput
                aria-label="مدين"
                value={r.debit}
                onFocus={() => {
                  if (!r.debit && !r.credit && diff < 0) set(i, { debit: -diff });
                }}
                onValue={v => set(i, { debit: v, credit: '' })}
              />
              <NumberInput
                aria-label="دائن"
                value={r.credit}
                onFocus={() => {
                  if (!r.debit && !r.credit && diff > 0) set(i, { credit: diff });
                }}
                onValue={v => set(i, { credit: v, debit: '' })}
              />
              <Input value={r.note} onChange={e => set(i, { note: e.target.value })} />
              <IconButton label="حذف السطر" disabled={rows.length <= 2} onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                <Trash2 className="h-4 w-4 text-ink-4" />
              </IconButton>
            </div>
          ))}
        </div>
      </div>
      <Button className="mt-3" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setRows([...rows, E])}>
        سطر
      </Button>
    </Modal>
  );
}
export default function Journal() {
  const db = useDB(),
    may = useMay(),
    act = useAct(),
    nav = useNavigate(),
    opens = useOpens(),
    am = accountMap(db);
  const [sp, setSp] = useSearchParams();
  const [k, setK] = useState<string>('all'),
    [p, setP] = useState<'7' | '30' | '120'>('30');
  const from = addDays(TODAY, -Number(p)),
    open = db.journal.find(j => j.id === sp.get('je'));
  const rows = useMemo(
    () =>
      db.journal
        .filter(j => j.date > from && (k === 'all' || j.source.kind === k))
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    [db, from, k],
  );
  const amt = (j: JournalEntry) => j.lines.reduce((s, l) => s + l.debit, 0),
    link = open && sourceLink(open.source.kind, open.source.ref);
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'القيود']}
        title="القيود اليومية"
        sub={`${arCount(rows.length, ['قيد واحد', 'قيدان', 'قيود', 'قيداً'])} في الفترة، كلها متوازنة ومربوطة بمستنداتها`}
        actions={
          <>
            <CsvButton
              name={`القيود-${TODAY}`}
              header={['القيد', 'التاريخ', 'البيان', 'الحساب', 'اسم الحساب', 'مدين', 'دائن', 'الطرف']}
              rows={() =>
                rows.flatMap(j =>
                  j.lines.map(l => [j.no, j.date, j.memo, l.account, am.get(l.account)?.name, l.debit, l.credit, l.party]),
                )
              }
            />
            <Button op="journal" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setSp({ new: '1' })}>
              قيد يدوي
            </Button>
          </>
        }
      />
      <DataTable
        rows={rows}
        empty="لا توجد قيود في هذه الفترة"
        rowKey={j => j.id}
        onRow={j => setSp({ je: j.id })}
        pageSize={16}
        search={j => `${j.id} ${j.memo} ${j.source.ref ?? ''}`}
        searchPlaceholder="رقم القيد أو البيان..."
        toolbar={
          <>
            <Select className="!h-9 !w-40" aria-label="نوع القيد" value={k} onChange={e => setK(e.target.value)}>
              <option value="all">كل الأنواع</option>
              {Object.entries(SOURCE).map(([a, b]) => (
                <option key={a} value={a}>
                  {b.label}
                </option>
              ))}
            </Select>
            <Segmented
              size="sm"
              value={p}
              onChange={setP}
              items={[
                { value: '7', label: '7' },
                { value: '30', label: '30' },
                { value: '120', label: '120 يوم' },
              ]}
            />
          </>
        }
        columns={[
          {
            key: 'n',
            header: 'القيد',
            cell: j => (
              <span className={cn('num font-semibold', j.status === 'reversed' && 'line-through opacity-60')}>{j.no}</span>
            ),
          },
          { key: 'd', header: 'التاريخ', cell: j => fmtDate(j.date), sort: j => j.id },
          {
            key: 'k',
            header: 'المصدر',
            cell: j => <Badge tone={SOURCE[j.source.kind].tone}>{SOURCE[j.source.kind].label}</Badge>,
          },
          {
            key: 'm',
            header: 'البيان',
            wrap: true,
            cell: j => <span className="line-clamp-2 max-w-[380px] text-xs">{j.memo}</span>,
          },
          {
            key: 'a',
            header: 'الحسابات',
            hideSm: true,
            cell: j => <span className="num text-2xs text-ink-3">{[...new Set(j.lines.map(l => l.account))].join(' · ')}</span>,
          },
          { key: 'v', header: 'القيمة', align: 'end', cell: j => <b>{money(amt(j))}</b>, sort: amt },
          { key: 'u', header: 'المستخدم', hideSm: true, cell: j => <span className="text-xs text-ink-3">{j.createdBy}</span> },
        ]}
      />
      {open && (
        <Drawer
          open
          onClose={() => setSp({})}
          title={<span className="num">{open.no}</span>}
          sub={fmtDate(open.date)}
          footer={
            <>
              {link && opens(link) && (
                <Button icon={<ExternalLink className="h-4 w-4" />} onClick={() => nav(link)}>
                  فتح المستند
                </Button>
              )}
              {open.source.kind === 'manual' && open.status === 'posted' && (
                <Button
                  op="reverseJournal"
                  variant="danger"
                  icon={<RotateCcw className="h-4 w-4" />}
                  onClick={async () => {
                    const r = await act('reverseJournal', { id: open.id, reason: 'تصحيح' });
                    if (r.ok) setSp({ je: r.ref! });
                  }}
                >
                  عكس القيد
                </Button>
              )}
            </>
          }
        >
          <div className="mb-3 flex gap-2">
            <Badge tone={SOURCE[open.source.kind].tone}>{SOURCE[open.source.kind].label}</Badge>
            <Badge tone={open.status === 'posted' ? 'ok' : 'bad'} dot>
              {open.status === 'posted' ? 'مرحّل' : 'معكوس'}
            </Badge>
          </div>
          <p className="mb-4 text-sm">{open.memo}</p>
          <JLines db={db} lines={open.lines} />
          <div className="mt-4 divide-y divide-line text-sm">
            <KV k="المستند" v={<span className="num">{open.source.ref ?? '—'}</span>} />
            <KV k="المستخدم" v={open.createdBy} />
            <KV k="وقت الترحيل" v={<span className="num text-xs">{open.createdAt.replace('T', ' ')}</span>} />
            {open.reversedBy && (
              <KV
                k="عُكس بالقيد"
                v={
                  <button className="num underline" onClick={() => setSp({ je: open.reversedBy! })}>
                    {open.reversedBy}
                  </button>
                }
              />
            )}
          </div>
        </Drawer>
      )}
      {sp.get('new') && may('journal') && <ManualEntry onClose={id => setSp(id ? { je: id } : {})} />}
    </div>
  );
}
