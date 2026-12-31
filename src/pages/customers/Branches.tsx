import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, ClipboardPen, Pencil, Plus } from 'lucide-react';
import type { Branch, ShelfState } from '../../data/types';
import { useAct, useDB, useMay } from '../../data/store';
import { Badge, Button, Card, DataTable, Drawer, Empty, KV, PageHeader, Select, Stat, cn } from '../../components/ui';
import { CsvButton } from '../../components/common';
import { ContactModal, placeText, type ContactInput } from '../../components/visits';
import { ContactLog } from '../../components/visits/ContactLog';
import { GRADE, SHELF, branchPlans, branchVisits } from '../../lib/plan';
import { customerMap, repMap } from '../../lib/selectors';
import { TODAY, diffDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { arCustomers, arDays } from '../../lib/ar';
import { num } from '../../lib/format';
import { BranchForm, newBranch } from './BranchForm';

const STALE = 14;
const DOT: Record<ShelfState, string> = { good: 'bg-ok', refill: 'bg-warn', missing: 'bg-bad', setup: 'bg-info' };

export default function Branches() {
  const db = useDB(),
    cm = customerMap(db),
    rm = repMap(db),
    last = branchVisits(db),
    next = branchPlans(db),
    [params, setParams] = useSearchParams(),
    [shelf, setShelf] = useState<ShelfState | 'stale' | ''>(''),
    [grade, setGrade] = useState(''),
    [city, setCity] = useState(''),
    [edit, setEdit] = useState<Branch | null>(null),
    [contact, setContact] = useState<ContactInput | null>(null);
  const age = (b: Branch) => (last.has(b.id) ? diffDays(TODAY, last.get(b.id)!.date) : Infinity),
    stale = (b: Branch) => age(b) > STALE,
    rows = db.branches.filter(
      b =>
        (!grade || b.grade === grade) &&
        (!city || b.city === city) &&
        (!shelf || (shelf === 'stale' ? stale(b) : b.shelf === shelf)),
    ),
    shown = db.branches.find(b => b.id === params.get('id')),
    show = (id?: string) => setParams(id ? { id } : {});
  const repOf = (b: Branch) => rm.get(cm.get(b.customerId)?.repId ?? '');
  return (
    <div>
      <PageHeader
        crumbs={['العملاء']}
        title="معارض العملاء وفروعهم"
        sub="حالة عرض أصنافنا في كل موقع، وآخر زيارة والقادمة"
        actions={
          <>
            <CsvButton
              name="المعارض-والفروع"
              header={[
                'الكود',
                'العميل',
                'المعرض أو الفرع',
                'المدينة',
                'الحي',
                'المدير',
                'الجوال',
                'التصنيف',
                'حالة العرض',
                'آخر زيارة',
                'الزيارة القادمة',
                'ملاحظات',
              ]}
              rows={() =>
                rows.map(b => [
                  b.id,
                  cm.get(b.customerId)?.name,
                  b.name,
                  b.city,
                  b.district,
                  b.manager,
                  b.phone,
                  `${b.grade} - ${GRADE[b.grade]}`,
                  SHELF[b.shelf].label,
                  last.get(b.id)?.date,
                  next.get(b.id)?.date,
                  b.note,
                ])
              }
            />
            <Button op="branchSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit(newBranch())}>
              معرض أو فرع
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="كل المواقع"
          value={num(db.branches.length)}
          hint={`عند ${arCustomers(new Set(db.branches.map(b => b.customerId)).size, 'of')}`}
        />
        {(Object.keys(SHELF) as ShelfState[]).map(k => (
          <Filter key={k} on={shelf === k} onClick={() => setShelf(shelf === k ? '' : k)}>
            <Stat
              label={
                <>
                  <span className={cn('h-2 w-2 rounded-full', DOT[k])} />
                  {SHELF[k].label}
                </>
              }
              value={num(db.branches.filter(b => b.shelf === k).length)}
            />
          </Filter>
        ))}
        <Filter on={shelf === 'stale'} onClick={() => setShelf(shelf === 'stale' ? '' : 'stale')}>
          <Stat label="بدون زيارة" value={num(db.branches.filter(stale).length)} hint={`منذ أكثر من ${arDays(STALE)}`} />
        </Filter>
      </Card>
      <DataTable
        rows={rows}
        rowKey={b => b.id}
        pageSize={15}
        onRow={b => show(b.id)}
        search={b => `${b.name} ${b.district} ${b.city} ${b.manager} ${cm.get(b.customerId)?.name} ${b.id}`}
        searchPlaceholder="عميل أو فرع أو حي..."
        toolbar={
          <>
            <Select className="!h-8 !w-36" aria-label="التصنيف" value={grade} onChange={e => setGrade(e.target.value)}>
              <option value="">كل التصنيفات</option>
              {(['A', 'B', 'C'] as const).map(k => (
                <option key={k} value={k}>
                  {k} - {GRADE[k]}
                </option>
              ))}
            </Select>
            <Select className="!h-8 !w-36" aria-label="المدينة" value={city} onChange={e => setCity(e.target.value)}>
              <option value="">كل المدن</option>
              {[...new Set(db.branches.map(b => b.city))].map(c => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </>
        }
        empty={
          <Empty
            title={db.branches.length ? 'لا توجد مواقع بهذه الشروط' : 'لا توجد معارض أو فروع بعد'}
            sub={db.branches.length ? undefined : 'أضف مواقع كل عميل لمتابعة العرض والزيارات'}
          />
        }
        columns={[
          {
            key: 'n',
            header: 'الموقع',
            cell: b => (
              <div>
                <div className="font-medium">{b.name}</div>
                <div className="text-2xs text-ink-3">
                  {b.district && `${b.district}، `}
                  {b.city}
                </div>
              </div>
            ),
            sort: b => b.name,
          },
          {
            key: 'c',
            header: 'العميل',
            cell: b => cm.get(b.customerId)?.name ?? '—',
            sort: b => cm.get(b.customerId)?.name ?? '',
          },
          {
            key: 'g',
            header: 'التصنيف',
            cell: b => (
              <Badge tone={b.grade === 'A' ? 'plum' : 'neutral'}>
                {b.grade} · {GRADE[b.grade]}
              </Badge>
            ),
            sort: b => b.grade,
          },
          {
            key: 's',
            header: 'حالة العرض',
            cell: b => <Badge tone={SHELF[b.shelf].tone}>{SHELF[b.shelf].label}</Badge>,
            sort: b => b.shelf,
          },
          {
            key: 'l',
            header: 'آخر زيارة',
            cell: b =>
              last.has(b.id) ? (
                <span className={stale(b) ? 'text-bad' : undefined}>
                  {fmtDateShort(last.get(b.id)!.date)}{' '}
                  <span className="text-2xs text-ink-3">{age(b) ? `(${arDays(age(b))})` : '(اليوم)'}</span>
                </span>
              ) : (
                <span className="text-ink-4">لم يُزر</span>
              ),
            sort: b => last.get(b.id)?.date ?? '',
          },
          {
            key: 'x',
            header: 'القادمة',
            cell: b => (next.has(b.id) ? fmtDateShort(next.get(b.id)!.date) : <span className="text-ink-4">غير مجدولة</span>),
            sort: b => next.get(b.id)?.date ?? '9',
          },
          { key: 'r', header: 'المندوب', hideSm: true, cell: b => repOf(b)?.name ?? '—' },
        ]}
      />
      {shown && <BranchDrawer b={shown} onClose={() => show()} onEdit={() => setEdit(shown)} setContact={setContact} />}
      {contact && <ContactModal {...contact} onClose={() => setContact(null)} />}
      {edit && <BranchForm branch={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
const Filter = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button
    aria-pressed={on}
    onClick={onClick}
    className={cn('-m-2 rounded-xl p-2 text-right hover:bg-canvas', on && 'bg-plum-50 hover:bg-plum-50')}
  >
    {children}
  </button>
);

function BranchDrawer({
  b,
  onClose,
  onEdit,
  setContact,
}: {
  b: Branch;
  onClose: () => void;
  onEdit: () => void;
  setContact: (x: ContactInput) => void;
}) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate(),
    c = customerMap(db).get(b.customerId),
    next = branchPlans(db).get(b.id),
    who = { customerId: b.customerId, branchId: b.id };
  return (
    <Drawer
      open
      onClose={onClose}
      width={500}
      title={b.name}
      sub={c?.name}
      footer={
        <>
          <Button op="branchSave" icon={<Pencil className="h-4 w-4" />} onClick={onEdit}>
            تعديل
          </Button>
          <span className="flex-1" />
          <Button
            op="visitAdd"
            icon={<CalendarPlus className="h-4 w-4" />}
            onClick={() => setContact({ mode: 'plan', ...who, goal: 'display' })}
          >
            جدولة
          </Button>
          <Button
            op="visitAdd"
            variant="primary"
            icon={<ClipboardPen className="h-4 w-4" />}
            onClick={() => setContact({ mode: 'log', ...who, goal: 'display' })}
          >
            تسجيل زيارة
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 text-xs font-medium text-ink-2">حالة العرض على الرف</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(SHELF) as ShelfState[]).map(k => (
              <button
                key={k}
                aria-pressed={b.shelf === k}
                disabled={!may('branchSave')}
                onClick={() => b.shelf !== k && act('branchSave', { branch: { ...b, shelf: k } })}
                className={cn(
                  'flex items-center gap-2 rounded-xl border px-3 py-2 text-sm',
                  b.shelf === k ? 'border-plum-400 bg-plum-50 font-semibold' : 'border-line-2 enabled:hover:bg-canvas',
                )}
              >
                <span className={cn('h-2 w-2 rounded-full', DOT[k])} />
                {SHELF[k].label}
              </button>
            ))}
          </div>
          {b.note && <div className="mt-2 rounded-xl bg-canvas px-3 py-2 text-xs leading-5 text-ink-2">{b.note}</div>}
        </div>
        <div className="divide-y divide-line">
          <KV
            k="العميل"
            v={
              <button className="font-medium text-plum-700 hover:underline" onClick={() => nav(`/customers/${b.customerId}`)}>
                {c?.name}
              </button>
            }
          />
          <KV k="التصنيف" v={`${b.grade} - ${GRADE[b.grade]}`} />
          <KV k="المكان" v={placeText(b)} />
          <KV k="مدير المعرض" v={b.manager || '—'} />
          <KV k="الجوال" v={<span className="num">{b.phone || '—'}</span>} />
          <KV k="الزيارة القادمة" v={next ? `${fmtDate(next.date)} الساعة ${next.plannedTime}` : 'غير مجدولة'} />
        </div>
        <div>
          <div className="mb-2 text-sm font-semibold">زيارات هذا الموقع</div>
          <ContactLog
            visits={db.visits.filter(v => v.branchId === b.id && v.date <= TODAY)}
            limit={12}
            empty="لا توجد زيارات مسجلة"
          />
        </div>
      </div>
    </Drawer>
  );
}
