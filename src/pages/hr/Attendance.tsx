import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarPlus, Check, ClipboardCheck, X } from 'lucide-react';
import type { LeaveRequest } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  Empty,
  Field,
  IconButton,
  initials,
  Input,
  Modal,
  PageHeader,
  Select,
  Stat,
} from '../../components/ui';
import { empMap } from '../../lib/selectors';
import { TODAY, addDays, dayName, diffDays, fmtDateShort, parse } from '../../lib/dates';
import { pct } from '../../lib/format';
import { arDays } from '../../lib/ar';
import { freeId } from '../../data/opsKit';

const C = {
  present: ['حاضر', '#8FC7AD'],
  late: ['متأخر', '#E0A645'],
  absent: ['غائب', '#D9534F'],
  leave: ['إجازة', '#A9B9E8'],
  off: ['راحة', '#EFEDF1'],
} as const;
function LeaveModal({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    [e, setE] = useState(db.employees[0].id),
    [t, setT] = useState('إجازة سنوية'),
    [a, setA] = useState(addDays(TODAY, 7)),
    [b, setB] = useState(addDays(TODAY, 13)),
    [n, setN] = useState('');
  const d = diffDays(b, a) + 1,
    emp = db.employees.find(x => x.id === e)!,
    over = t === 'إجازة سنوية' && d > emp.leaveBalance;
  return (
    <Modal
      open
      onClose={onClose}
      title="طلب إجازة"
      width={460}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={!(d >= 1)}
            onClick={async () => {
              const r = await act('leaveAdd', {
                id: freeId(db.leaves, 'LV', 3),
                employeeId: e,
                type: t,
                from: a,
                to: b,
                days: d,
                status: 'pending',
                note: n || undefined,
              } satisfies LeaveRequest);
              if (r.ok) onClose();
            }}
          >
            تسجيل الطلب
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="الموظف" className="col-span-2">
          <Select value={e} onChange={x => setE(x.target.value)}>
            {db.employees.map(x => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="النوع" className="col-span-2">
          <Select value={t} onChange={x => setT(x.target.value)}>
            {['إجازة سنوية', 'إجازة مرضية', 'إجازة اضطرارية', 'إجازة بدون راتب'].map(x => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="من">
          <Input type="date" value={a} onChange={x => setA(x.target.value)} />
        </Field>
        <Field label="إلى">
          <Input type="date" value={b} min={a} onChange={x => setB(x.target.value)} />
        </Field>
        <Field label="ملاحظة" className="col-span-2">
          <Input value={n} onChange={x => setN(x.target.value)} />
        </Field>
      </div>
      <div className="mt-3 flex gap-2 text-xs">
        <Badge>{arDays(Math.max(0, d))}</Badge>
        <Badge tone={over ? 'bad' : 'ok'}>الرصيد {arDays(emp.leaveBalance)}</Badge>
      </div>
    </Modal>
  );
}
/** The attendance of one day, for a company that has no fingerprint device connected. */
function DayModal({ onClose }: { onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    staff = db.employees.filter(e => e.status !== 'terminated');
  const [rows, setRows] = useState(() =>
    staff.map(e => {
      const a = db.attendance.find(x => x.employeeId === e.id && x.date === TODAY);
      return {
        employeeId: e.id,
        status: a?.status ?? (e.status === 'leave' ? ('leave' as const) : ('present' as const)),
        in: a?.in ?? '',
        out: a?.out ?? '',
      };
    }),
  );
  const set = (i: number, x: Partial<(typeof rows)[number]>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...x } : r)));
  return (
    <Modal
      open
      onClose={onClose}
      width={640}
      title="حضور اليوم"
      sub={`${dayName(TODAY)} ${fmtDateShort(TODAY)}، والوقت اختياري`}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            onClick={async () =>
              (
                await act('attendanceSave', {
                  date: TODAY,
                  rows: rows.map(r => {
                    const came = r.status === 'present' || r.status === 'late';
                    return { ...r, in: (came && r.in) || undefined, out: (came && r.out) || undefined };
                  }),
                })
              ).ok && onClose()
            }
          >
            حفظ
          </Button>
        </>
      }
    >
      <div className="divide-y divide-line">
        {rows.map((r, i) => {
          const came = r.status === 'present' || r.status === 'late';
          return (
            <div key={r.employeeId} className="grid grid-cols-[minmax(0,1fr)_110px_90px_90px] items-center gap-2 py-2">
              <span className="truncate text-sm">{staff[i].name}</span>
              <Select className="!h-8" value={r.status} onChange={e => set(i, { status: e.target.value as typeof r.status })}>
                {Object.entries(C).map(([k, [l]]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
              <Input
                type="time"
                aria-label="وقت الدخول"
                className="!h-8"
                disabled={!came}
                value={came ? r.in : ''}
                onChange={e => set(i, { in: e.target.value })}
              />
              <Input
                type="time"
                aria-label="وقت الخروج"
                className="!h-8"
                disabled={!came}
                value={came ? r.out : ''}
                onChange={e => set(i, { out: e.target.value })}
              />
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
export default function Attendance() {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    em = empMap(db),
    staff = db.employees.filter(e => e.status !== 'terminated'),
    [add, setAdd] = useState(false),
    [day, setDay] = useState(false);
  const days = [...new Set(db.attendance.map(a => a.date))].sort().slice(-26),
    today = db.attendance.filter(a => a.date === TODAY),
    idx = new Map(db.attendance.map(a => [`${a.employeeId}|${a.date}`, a]));
  const cnt = (s: string) => today.filter(a => a.status === s).length,
    wk = db.attendance.filter(a => a.status !== 'off' && a.status !== 'leave'),
    rate = wk.filter(a => a.status !== 'absent').length / Math.max(1, wk.length);
  if (!staff.length)
    return (
      <div>
        <PageHeader crumbs={['الموارد البشرية', 'الحضور']} title="الحضور والإجازات" />
        <Card>
          <Empty
            title="لا يوجد موظفون بعد"
            sub="أضف الموظفين أولاً ليظهر سجل حضورهم وطلبات إجازاتهم"
            action={
              <Button op="employeeSave" variant="primary" onClick={() => nav('/hr')}>
                إضافة الموظفين
              </Button>
            }
          />
        </Card>
      </div>
    );
  return (
    <div>
      <PageHeader
        crumbs={['الموارد البشرية', 'الحضور']}
        title="الحضور والإجازات"
        sub={`${dayName(TODAY)} ${fmtDateShort(TODAY)}`}
        actions={
          <>
            <Button op="attendanceSave" icon={<ClipboardCheck className="h-4 w-4" />} onClick={() => setDay(true)}>
              حضور اليوم
            </Button>
            <Button op="leaveAdd" variant="primary" icon={<CalendarPlus className="h-4 w-4" />} onClick={() => setAdd(true)}>
              طلب إجازة
            </Button>
          </>
        }
      />
      <Card className="mb-4 grid grid-cols-2 gap-5 md:grid-cols-5">
        <Stat label="حاضرون اليوم" value={`${cnt('present') + cnt('late')}/${staff.length}`} />
        <Stat label="متأخرون" value={cnt('late')} />
        <Stat label="غائبون" value={cnt('absent')} />
        <Stat label="في إجازة" value={cnt('leave')} />
        <Stat label="نسبة الحضور" value={wk.length ? pct(rate) : '—'} hint={wk.length ? 'آخر 26 يوماً' : 'سجّل حضور اليوم أولاً'} />
      </Card>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card pad={false} className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <span className="font-semibold">سجل الشهر</span>
            <div className="flex flex-wrap gap-3 text-2xs text-ink-3">
              {Object.entries(C).map(([k, [l, c]]) => (
                <span key={k} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded" style={{ background: c }} />
                  {l}
                </span>
              ))}
            </div>
          </div>
          <div className="x-scroll p-3 2xl:p-4">
            <table className="w-full border-separate border-spacing-[3px]">
              <thead>
                <tr>
                  <th />
                  {days.map(d => (
                    <th
                      key={d}
                      className={cn('text-center text-[10px] font-normal text-ink-4', d === TODAY && 'font-bold text-plum-800')}
                    >
                      {parse(d).getDate()}
                    </th>
                  ))}
                  <th className="ps-2 text-2xs font-normal text-ink-3">الدخول</th>
                </tr>
              </thead>
              <tbody>
                {staff.map(e => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap pe-3 text-xs">{e.name}</td>
                    {days.map(d => {
                      const a = idx.get(`${e.id}|${d}`),
                        s = a?.status ?? 'off';
                      return (
                        <td
                          key={d}
                          title={`${e.name} · ${fmtDateShort(d)} · ${C[s][0]}${a?.in ? ` · ${a.in}` : ''}${a?.out ? ` - ${a.out}` : ''}`}
                          className={cn('h-6 min-w-[14px] rounded-[5px] 2xl:min-w-[16px]', d === TODAY && 'ring-1 ring-plum-400')}
                          style={{ background: C[s][1] }}
                        />
                      );
                    })}
                    <td className="num ps-2 text-2xs text-ink-3">{idx.get(`${e.id}|${TODAY}`)?.in ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader title="طلبات الإجازة" />
          {!db.leaves.length && <div className="py-4 text-sm text-ink-3">لا توجد طلبات</div>}
          <div className="space-y-2.5">
            {db.leaves.map(l => {
              const e = em.get(l.employeeId)!;
              return (
                <div key={l.id} className="rounded-xl border border-line p-3">
                  <div className="flex items-center gap-2.5">
                    <Avatar text={initials(e.name)} size={30} />
                    <div className="flex-1">
                      <div className="text-sm font-medium">{e.name}</div>
                      <div className="text-2xs text-ink-3">
                        {l.type} · {arDays(l.days)}
                      </div>
                    </div>
                    {l.status === 'pending' ? (
                      <div className="flex gap-1">
                        <IconButton
                          op="leave"
                          label="موافقة"
                          className="!bg-ok-bg !text-ok"
                          onClick={() => act('leave', { id: l.id, status: 'approved' })}
                        >
                          <Check className="h-4 w-4" />
                        </IconButton>
                        <IconButton
                          op="leave"
                          label="رفض"
                          className="!bg-bad-bg !text-bad"
                          onClick={() => act('leave', { id: l.id, status: 'rejected' })}
                        >
                          <X className="h-4 w-4" />
                        </IconButton>
                      </div>
                    ) : (
                      <Badge tone={l.status === 'approved' ? 'ok' : 'bad'}>{l.status === 'approved' ? 'مقبولة' : 'مرفوضة'}</Badge>
                    )}
                  </div>
                  <div className="mt-2 text-xs text-ink-2">
                    {fmtDateShort(l.from)} - {fmtDateShort(l.to)}
                    {l.note && <span className="text-ink-3"> · {l.note}</span>}
                  </div>
                  {l.status === 'pending' && db.reps.some(r => r.employeeId === e.id) && (
                    <div className="mt-1.5 text-2xs text-warn">مندوب: يحتاج بديلاً لمساره خلال هذه الأيام</div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </div>
      {add && <LeaveModal onClose={() => setAdd(false)} />}
      {day && <DayModal onClose={() => setDay(false)} />}
    </div>
  );
}
