import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileBadge2, Phone, Plus } from 'lucide-react';
import type { Employee } from '../../data/types';
import { useDB } from '../../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Drawer,
  Empty,
  initials,
  KV,
  PageHeader,
  Progress,
  Segmented,
  Stat,
  type Tone,
} from '../../components/ui';
import { HBars } from '../../components/charts';
import { CsvButton } from '../../components/common';
import { ModuleSuggestions } from '../../components/ai';
import { docExpiry } from '../../lib/selectors';
import { TODAY, diffDays, fmtDate, fmtDateShort } from '../../lib/dates';
import { money0, pct } from '../../lib/format';
import { arCount, arDays, arEmployees } from '../../lib/ar';
import { gross } from '../../lib/payroll';
import { EmployeeForm } from './EmployeeForm';

/** End-of-service award: half a month per year for the first five years, then a full month. */
const eos = (e: Employee) => {
  const y = diffDays(TODAY, e.hireDate) / 365.25;
  return (Math.min(5, y) * 0.5 + Math.max(0, y - 5)) * gross(e);
};
const docs = (e: Employee) =>
  [
    ['الهوية / الإقامة', e.idExpiry],
    ['العقد', e.contractEnd],
    ['الشهادة الصحية', e.healthCertExpiry],
    ['رخصة القيادة', e.licenseExpiry],
    ['جواز السفر', e.passportExpiry],
  ]
    .filter((x): x is [string, string] => !!x[1])
    .map(([l, d]) => ({ l, d, ...docExpiry({ expiryDate: d }) }))
    .sort((a, b) => a.days - b.days);
export default function Employees() {
  const db = useDB(),
    nav = useNavigate();
  const [f, setF] = useState<'all' | 'alert'>('all'),
    [open, setOpen] = useState<string | null>(null),
    [form, setForm] = useState<Employee | true | null>(null);
  const es = db.employees.filter(e => e.status !== 'terminated'),
    sa = es.filter(e => e.saudi).length,
    alert = (e: Employee) => docs(e).some(d => d.days <= 60);
  const dept = [...new Set(es.map(e => e.dept))]
    .map(d => ({ label: d, value: es.filter(e => e.dept === d).length }))
    .sort((a, b) => b.value - a.value);
  const rows = es.filter(e => f === 'all' || alert(e)),
    O = es.find(e => e.id === open);
  return (
    <div>
      <PageHeader
        crumbs={['الموارد البشرية', 'الموظفون']}
        title="الموظفون"
        sub={
          es.length
            ? `${arEmployees(es.length)} في ${arCount(dept.length, ['قسم واحد', 'قسمين', 'أقسام', 'قسماً'])}`
            : 'ملف كل موظف مع راتبه ووثائقه وتواريخ انتهائها'
        }
        actions={
          <>
            <CsvButton
              name={`الموظفون-${TODAY}`}
              header={['الرقم', 'الاسم', 'المسمى', 'القسم', 'الجنسية', 'المباشرة', 'نهاية العقد', 'انتهاء الهوية', 'الراتب']}
              rows={() =>
                es.map(e => [e.id, e.name, e.title, e.dept, e.nationality, e.hireDate, e.contractEnd, e.idExpiry, gross(e)])
              }
            />
            <Button onClick={() => nav('/hr/payroll')}>مسير الرواتب</Button>
            <Button op="employeeSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm(true)}>
              موظف
            </Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card>
          <div className="grid grid-cols-2 gap-5">
            <Stat
              label="على رأس العمل"
              value={es.filter(e => e.status === 'active').length}
              hint={`${es.filter(e => e.status === 'leave').length} في إجازة`}
            />
            <Stat label="الرواتب الشهرية" value={money0(es.reduce((s, e) => s + gross(e), 0))} unit="ر.س" />
          </div>
          <div className="mt-4 border-t border-line pt-4">
            <div className="flex items-center justify-between text-sm">
              <span>نسبة السعودة</span>
              <b>
                {pct(es.length ? sa / es.length : 0)}{' '}
                <span className="text-xs font-normal text-ink-3">
                  ({sa} من {es.length})
                </span>
              </b>
            </div>
            <Progress className="mt-2" height={8} value={es.length ? sa / es.length : 0} tone="ok" />
            <div className="mt-1.5 text-2xs text-ink-3">
              نسبة عددية تقريبية، ونطاق المنشأة الفعلي يظهر من منصة قوى حسب النشاط والحجم
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="حسب القسم" />
          {dept.length ? (
            <HBars rows={dept} />
          ) : (
            <div className="py-4 text-sm text-ink-3">يظهر هنا توزيع الموظفين على الأقسام</div>
          )}
        </Card>
        <ModuleSuggestions module="hr" />
      </div>
      <DataTable
        rows={rows}
        rowKey={e => e.id}
        onRow={e => setOpen(e.id)}
        pageSize={14}
        empty={
          es.length ? (
            'لا يوجد موظف بهذه الشروط'
          ) : (
            <Empty
              title="لا يوجد موظفون بعد"
              sub="أضف الموظفين ليُحسب مسير الرواتب ويصلك تنبيه قبل انتهاء الإقامات والعقود"
              action={
                <Button op="employeeSave" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm(true)}>
                  إضافة موظف
                </Button>
              }
            />
          )
        }
        search={e => `${e.name} ${e.title} ${e.dept} ${e.nationality}`}
        toolbar={
          <Segmented
            size="sm"
            value={f}
            onChange={setF}
            items={[
              { value: 'all', label: 'الكل' },
              { value: 'alert', label: `وثائق قريبة (${es.filter(alert).length})` },
            ]}
          />
        }
        columns={[
          {
            key: 'n',
            header: 'الموظف',
            cell: e => (
              <div className="flex items-center gap-2.5">
                <Avatar text={initials(e.name)} size={32} color={e.saudi ? '#14855A' : '#5A2652'} />
                <div>
                  <div className="font-medium">{e.name}</div>
                  <div className="text-2xs text-ink-3">{e.title}</div>
                </div>
              </div>
            ),
            sort: e => e.name,
          },
          { key: 'd', header: 'القسم', cell: e => e.dept, sort: e => e.dept },
          { key: 'na', header: 'الجنسية', hideSm: true, cell: e => e.nationality, sort: e => e.nationality },
          { key: 'h', header: 'المباشرة', hideSm: true, cell: e => fmtDate(e.hireDate), sort: e => e.hireDate },
          {
            key: 'x',
            header: 'أقرب وثيقة تنتهي',
            cell: e => {
              const d = docs(e)[0];
              if (!d) return <span className="text-xs text-ink-4">لم تُسجل</span>;
              return (
                <span className="flex items-center gap-2 text-xs">
                  {d.l}
                  <Badge tone={d.tone}>{d.days < 0 ? `منتهية منذ ${arDays(-d.days)}` : `باقي ${arDays(d.days)}`}</Badge>
                </span>
              );
            },
            sort: e => docs(e)[0]?.days ?? 1e6,
          },
          { key: 'g', header: 'الراتب', align: 'end', cell: e => <b>{money0(gross(e))}</b>, sort: gross },
          {
            key: 's',
            header: 'الحالة',
            cell: e => (
              <Badge tone={e.status === 'active' ? 'ok' : 'info'} dot>
                {e.status === 'active' ? 'يعمل' : 'إجازة'}
              </Badge>
            ),
          },
        ]}
      />
      {O && (
        <Drawer
          open
          onClose={() => setOpen(null)}
          title={O.name}
          sub={`${O.title} · ${O.dept}`}
          footer={
            <>
              <Button op="employeeSave" onClick={() => setForm(O)}>
                تعديل
              </Button>
              <Button onClick={() => nav('/hr/attendance')}>الحضور</Button>
              <Button variant="primary" onClick={() => nav('/hr/payroll')}>
                الراتب
              </Button>
            </>
          }
        >
          <div className="flex items-center gap-4">
            <Avatar text={initials(O.name)} size={60} color={O.saudi ? '#14855A' : '#5A2652'} />
            <div>
              <Badge tone={(O.status === 'active' ? 'ok' : 'info') as Tone} dot>
                {O.status === 'active' ? 'على رأس العمل' : 'في إجازة'}
              </Badge>
              <div className="mt-1.5 flex items-center gap-1 text-xs text-ink-3">
                <Phone className="h-3 w-3" />
                <span className="num">{O.phone}</span> · {O.nationality}
              </div>
            </div>
          </div>
          <CardHeader className="mt-5" title="تواريخ الوثائق" icon={<FileBadge2 className="h-4 w-4" />} />
          <div className="divide-y divide-line">
            {!docs(O).length && <div className="py-2 text-sm text-ink-3">لم تُسجل تواريخ بعد، أضفها من زر التعديل</div>}
            {docs(O).map(d => (
              <KV
                key={d.l}
                k={d.l}
                v={
                  <span className="flex items-center gap-2">
                    {fmtDate(d.d)}
                    <Badge tone={d.tone}>{d.days < 0 ? 'منتهية' : arDays(d.days)}</Badge>
                  </span>
                }
              />
            ))}
          </div>
          <CardHeader className="mt-5" title="الراتب" />
          <div className="divide-y divide-line">
            <KV k="الأساسي" v={money0(O.basic)} />
            <KV k="بدل السكن" v={money0(O.housing)} />
            <KV k="بدل النقل" v={money0(O.transport)} />
            {O.other > 0 && <KV k="بدلات أخرى" v={money0(O.other)} />}
            <KV k="الإجمالي" v={<b>{money0(gross(O))} ر.س</b>} />
            <KV k="الآيبان" v={O.iban ? <span className="num text-xs">{O.iban}</span> : '—'} />
          </div>
          <CardHeader className="mt-5" title="الخدمة" />
          <div className="divide-y divide-line">
            <KV k="تاريخ المباشرة" v={fmtDate(O.hireDate)} />
            <KV k="رصيد الإجازات" v={arDays(O.leaveBalance)} />
            <KV k="مكافأة نهاية الخدمة حتى اليوم" v={`${money0(eos(O))} ر.س`} />
          </div>
          <CardHeader className="mt-5" title="آخر الحضور" />
          <div className="flex flex-wrap gap-1.5">
            {!db.attendance.some(a => a.employeeId === O.id) && <span className="text-sm text-ink-3">لم يُسجل حضور بعد</span>}
            {db.attendance
              .filter(a => a.employeeId === O.id)
              .slice(-14)
              .map(a => (
                <span
                  key={a.date}
                  title={fmtDateShort(a.date)}
                  className={`rounded-lg px-2 py-1 text-2xs ${a.status === 'present' ? 'bg-ok-bg text-ok' : a.status === 'late' ? 'bg-gold-50 text-gold-700' : a.status === 'absent' ? 'bg-bad-bg text-bad' : 'bg-canvas text-ink-3'}`}
                >
                  {fmtDateShort(a.date)}
                  {a.in && <span className="num mr-1">{a.in}</span>}
                </span>
              ))}
          </div>
        </Drawer>
      )}
      {form && <EmployeeForm employee={form === true ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}
