import { useState } from 'react';
import { CheckCircle2, Cloud, Database, Download, KeyRound, Lock, Plug, RotateCcw, ShieldCheck, UserPlus } from 'lucide-react';
import type { User } from '../data/types';
import { useAct, useDB, useStore } from '../data/store';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  DataTable,
  Field,
  initials,
  Input,
  KV,
  Modal,
  PageHeader,
  Select,
  Stat,
  Tabs,
} from '../components/ui';
import { CsvButton } from '../components/common';
import { Logo } from '../components/brand';
import { TODAY } from '../lib/dates';
import { num } from '../lib/format';
import { downloadJSON } from '../lib/export';

const MOD: Record<string, string> = {
  dashboard: 'لوحة التحكم',
  shipments: 'الشحنات',
  purchasing: 'المشتريات',
  inventory: 'المخزون',
  sales: 'المبيعات',
  pos: 'نقطة البيع',
  customers: 'العملاء',
  distribution: 'التوزيع',
  finance: 'المالية',
  hr: 'الموارد البشرية',
  compliance: 'الوثائق',
  reports: 'التقارير',
  settings: 'الإعدادات',
};
const PERM = { view: 'عرض', create: 'إضافة', approve: 'اعتماد', delete: 'حذف' } as const;
const INTEG: { n: string; d: string; s: 'sim' | 'plan' }[] = [
  { n: 'زاتكا - فاتورة المرحلة الثانية', d: 'اعتماد وإبلاغ الفواتير', s: 'sim' },
  { n: 'منصة فسح', d: 'متابعة البيان الجمركي', s: 'plan' },
  { n: 'الغذاء والدواء', d: 'أذونات الفسح وتسجيل الأصناف', s: 'plan' },
  { n: 'سابر', d: 'شهادات المطابقة', s: 'plan' },
  { n: 'مدد - حماية الأجور', d: 'رفع ملف الرواتب', s: 'plan' },
  { n: 'كشف البنك', d: 'مطابقة تلقائية', s: 'sim' },
  { n: 'مدى - أجهزة الدفع', d: 'نقطة البيع والمناديب', s: 'plan' },
  { n: 'GPS الشاحنات والحرارة', d: 'التتبع المباشر', s: 'sim' },
  { n: 'واتساب للأعمال', d: 'إرسال الفواتير والتذكير', s: 'plan' },
  { n: 'Claude', d: 'المساعد الذكي وقراءة الوثائق', s: 'plan' },
];
const SEC: [string, string, boolean][] = [
  ['سجل تدقيق لكل عملية', 'كل إضافة وتعديل باسم صاحبها ووقتها', true],
  ['لا حذف للقيود والسندات', 'التصحيح بقيد عكسي فقط', true],
  ['الحسابات المراقبة مقفلة على القيد اليدوي', 'ذمم العملاء والموردين والمخزون تُرحّل من مستنداتها', true],
  ['تطبيق صلاحيات الأدوار', 'كل موظف يرى ما يخصه فقط، حسب جدول الأدوار', false],
  ['التحقق بخطوتين لمن يعتمد المبالغ', 'إلزامي للمدير والمالية', false],
  ['فصل المهام', 'من ينشئ سند الصرف لا يعتمده', false],
  ['تشفير البيانات', 'أثناء النقل وفي التخزين', false],
  ['نسخ احتياطي يومي خارج الموقع', 'مع تجربة استرجاع شهرية', false],
  ['قفل الحساب بعد 5 محاولات', 'وتنبيه المدير', false],
];
export default function Settings() {
  const db = useDB(),
    act = useAct(),
    reset = useStore(s => s.reset),
    ops = useStore(s => s.ops);
  const [tab, setTab] = useState<'company' | 'users' | 'roles' | 'security' | 'audit' | 'integ' | 'data'>('users'),
    [role, setRole] = useState('accountant'),
    [add, setAdd] = useState(false),
    [sure, setSure] = useState(false),
    [nu, setNu] = useState({ name: '', email: '', role: 'accountant' });
  const R = db.roles.find(r => r.id === role)!,
    rn = (id: string) => db.roles.find(r => r.id === id)?.name ?? id;
  return (
    <div>
      <PageHeader crumbs={['الإعدادات']} title="الإعدادات والصلاحيات" />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'users', label: 'المستخدمون', count: db.users.length },
          { value: 'roles', label: 'الأدوار والصلاحيات' },
          { value: 'security', label: 'الأمان' },
          { value: 'audit', label: 'سجل التدقيق' },
          { value: 'integ', label: 'الربط' },
          { value: 'company', label: 'الشركة' },
          { value: 'data', label: 'البيانات' },
        ]}
      />
      {tab === 'users' && (
        <DataTable
          rows={db.users}
          rowKey={u => u.id}
          pageSize={20}
          search={u => `${u.name} ${u.email} ${rn(u.role)}`}
          toolbar={
            <Button size="sm" variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setAdd(true)}>
              مستخدم
            </Button>
          }
          columns={[
            {
              key: 'n',
              header: 'المستخدم',
              cell: u => (
                <div className="flex items-center gap-2.5">
                  <Avatar text={initials(u.name)} size={32} />
                  <div>
                    <div className="font-medium">{u.name}</div>
                    <div className="num text-2xs text-ink-3">{u.email}</div>
                  </div>
                </div>
              ),
            },
            { key: 'r', header: 'الدور', cell: u => <Badge tone="plum">{rn(u.role)}</Badge> },
            {
              key: 'm',
              header: 'التحقق بخطوتين',
              cell: u => (
                <Badge tone={u.mfa ? 'ok' : 'warn'}>
                  <KeyRound className="h-3 w-3" />
                  {u.mfa ? 'مفعّل' : 'غير مفعّل'}
                </Badge>
              ),
            },
            { key: 'l', header: 'آخر دخول', cell: u => <span className="text-xs text-ink-3">{u.lastLogin}</span> },
            {
              key: 's',
              header: 'الحالة',
              cell: u => (
                <Badge tone={u.status === 'active' ? 'ok' : 'neutral'} dot>
                  {u.status === 'active' ? 'فعّال' : 'موقوف'}
                </Badge>
              ),
            },
            {
              key: 'x',
              header: '',
              cell: u =>
                u.id === 'U-01' ? null : (
                  <Button
                    size="sm"
                    variant={u.status === 'active' ? 'outline' : 'soft'}
                    onClick={() => act('userStatus', { id: u.id, status: u.status === 'active' ? 'disabled' : 'active' })}
                  >
                    {u.status === 'active' ? 'إيقاف' : 'تفعيل'}
                  </Button>
                ),
            },
          ]}
        />
      )}
      {tab === 'roles' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <Card className="!p-2">
            {db.roles.map(r => (
              <button
                key={r.id}
                onClick={() => setRole(r.id)}
                className={cn('w-full rounded-xl px-3 py-2.5 text-right', role === r.id ? 'bg-plum-50' : 'hover:bg-canvas')}
              >
                <div className="flex items-center justify-between text-sm font-semibold">
                  {r.name}
                  <span className="text-2xs font-normal text-ink-3">{db.users.filter(u => u.role === r.id).length}</span>
                </div>
                <div className="text-2xs text-ink-3">{r.desc}</div>
              </button>
            ))}
          </Card>
          <Card pad={false} className="overflow-hidden">
            <div className="border-b border-line px-5 py-4">
              <div className="font-semibold">{R.name}</div>
              <div className="text-xs text-ink-3">
                {role === 'admin' ? 'صلاحيات مدير النظام ثابتة' : 'اضغط على المربع لتغيير الصلاحية، ويُسجّل التغيير في التدقيق'}
              </div>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-canvas text-2xs text-ink-3">
                  <th className="px-5 py-2.5 text-right font-medium">الوحدة</th>
                  {Object.values(PERM).map(p => (
                    <th key={p} className="w-24 text-center font-medium">
                      {p}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(MOD).map(([k, l]) => (
                  <tr key={k} className="border-t border-line">
                    <td className="px-5 py-2.5">{l}</td>
                    {(Object.keys(PERM) as (keyof typeof PERM)[]).map(p => {
                      const on = R.perms[k]?.includes(p);
                      return (
                        <td key={p} className="text-center">
                          <button
                            disabled={role === 'admin'}
                            role="checkbox"
                            aria-checked={!!on}
                            aria-label={`${l} ${PERM[p]}`}
                            onClick={() => act('rolePerm', { role, module: k, perm: p })}
                            className={cn(
                              'inline-flex h-6 w-6 items-center justify-center rounded-lg border',
                              on ? 'border-plum-800 bg-plum-800 text-white' : 'border-line-2 bg-white hover:border-plum-400',
                            )}
                          >
                            {on && <CheckCircle2 className="h-3.5 w-3.5" />}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
      {tab === 'security' && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader
              title="ضوابط الأمان"
              sub="هذه نسخة عرض بدون تسجيل دخول، وباقي الضوابط تُطبّق عند ربط الخادم"
              icon={<ShieldCheck className="h-4 w-4" />}
            />
            <div className="divide-y divide-line">
              {SEC.map(([t, d, on]) => (
                <div key={t} className="flex items-center gap-3 py-3">
                  <span
                    className={cn(
                      'flex h-9 w-9 items-center justify-center rounded-xl',
                      on ? 'bg-ok-bg text-ok' : 'bg-gold-50 text-gold-700',
                    )}
                  >
                    <Lock className="h-4 w-4" />
                  </span>
                  <div className="flex-1">
                    <div className="text-sm font-medium">{t}</div>
                    <div className="text-xs text-ink-3">{d}</div>
                  </div>
                  <Badge tone={on ? 'ok' : 'gold'}>{on ? 'يعمل الآن' : 'مع الخادم'}</Badge>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="حالة الحسابات" />
            <div className="grid grid-cols-2 gap-5">
              <Stat label="بدون تحقق بخطوتين" value={db.users.filter(u => !u.mfa && u.status === 'active').length} />
              <Stat label="حسابات موقوفة" value={db.users.filter(u => u.status !== 'active').length} />
              <Stat label="أحداث أمنية" value={db.audit.filter(a => a.entity === 'أمان').length} />
              <Stat label="سجلات التدقيق" value={num(db.audit.length)} />
            </div>
          </Card>
        </div>
      )}
      {tab === 'audit' && (
        <DataTable
          rows={db.audit}
          rowKey={a => a.id}
          pageSize={18}
          dense
          search={a => `${a.user} ${a.action} ${a.ref} ${a.detail}`}
          toolbar={
            <CsvButton
              name={`سجل-التدقيق-${TODAY}`}
              header={['الوقت', 'المستخدم', 'العملية', 'النوع', 'المرجع', 'التفاصيل', 'IP']}
              rows={() => db.audit.map(a => [a.time, a.user, a.action, a.entity, a.ref, a.detail, a.ip])}
            />
          }
          columns={[
            {
              key: 't',
              header: 'الوقت',
              cell: a => <span className="num text-xs">{a.time.replace('T', ' ').slice(0, 16)}</span>,
              sort: a => a.time,
            },
            { key: 'u', header: 'المستخدم', cell: a => a.user, sort: a => a.user },
            {
              key: 'a',
              header: 'العملية',
              cell: a => (
                <Badge tone={/فاشل|إلغاء|إتلاف|إيقاف/.test(a.action) ? 'bad' : /ذكي/.test(a.action) ? 'ai' : 'neutral'}>
                  {a.action}
                </Badge>
              ),
            },
            { key: 'r', header: 'المرجع', cell: a => <span className="num text-xs font-medium">{a.ref}</span> },
            { key: 'd', header: 'التفاصيل', cell: a => <span className="text-xs text-ink-2">{a.detail}</span> },
            { key: 'i', header: 'IP', hideSm: true, cell: a => <span className="num text-2xs text-ink-4">{a.ip}</span> },
          ]}
        />
      )}
      {tab === 'integ' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {INTEG.map(x => (
            <Card key={x.n} className="flex items-center gap-3">
              <span
                className={cn(
                  'flex h-11 w-11 items-center justify-center rounded-2xl',
                  x.s === 'sim' ? 'bg-ok-bg text-ok' : 'bg-canvas text-ink-3',
                )}
              >
                <Plug className="h-5 w-5" />
              </span>
              <div className="flex-1">
                <div className="text-sm font-semibold">{x.n}</div>
                <div className="text-xs text-ink-3">{x.d}</div>
              </div>
              <Badge tone={x.s === 'sim' ? 'info' : 'neutral'}>{x.s === 'sim' ? 'محاكاة' : 'مخطط'}</Badge>
            </Card>
          ))}
        </div>
      )}
      {tab === 'company' && (
        <Card className="max-w-2xl">
          <div className="mb-4 flex items-center justify-between border-b border-line pb-4">
            <Logo />
            <Badge tone="info">بيئة المحاكاة</Badge>
          </div>
          <div className="divide-y divide-line">
            <KV k="الاسم" v={db.company.name} />
            <KV k="الاسم بالإنجليزي" v={<span className="num">{db.company.nameEn}</span>} />
            <KV k="الرقم الضريبي" v={<span className="num">{db.company.vatNo}</span>} />
            <KV k="السجل التجاري" v={<span className="num">{db.company.crNo}</span>} />
            <KV k="العنوان" v={`${db.company.address}، ${db.company.city}`} />
            <KV k="العملة الأساسية" v="ريال سعودي" />
            <KV k="سعر صرف الدولار" v={db.company.usdRate} />
            <KV k="السنة المالية" v="تبدأ 1 يناير" />
          </div>
          <p className="mt-4 text-xs text-ink-3">الأرقام الرسمية هنا قوالب، وتُعبأ ببيانات الشركة الفعلية قبل التشغيل.</p>
        </Card>
      )}
      {tab === 'data' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="البيانات التجريبية"
              sub="كل الأسماء والأرقام في هذه النسخة وهمية"
              icon={<Database className="h-4 w-4" />}
            />
            <div className="grid grid-cols-3 gap-4">
              <Stat label="فواتير" value={num(db.invoices.length)} />
              <Stat label="قيود" value={num(db.journal.length)} />
              <Stat label="عمليات أدخلتها" value={num(ops.length)} />
            </div>
            <p className="mt-4 text-sm text-ink-2">
              ما تدخله يُحفظ في متصفحك فقط. إعادة الضبط تمسح عملياتك وترجع البيانات الأصلية.
            </p>
            <Button
              className="mt-3"
              variant="danger"
              disabled={!ops.length}
              icon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setSure(true)}
            >
              إعادة الضبط
            </Button>
          </Card>
          <Card>
            <CardHeader title="التصدير" icon={<Cloud className="h-4 w-4" />} />
            <p className="text-sm text-ink-2">نسخة كاملة من قاعدة البيانات بصيغة JSON، تفيد عند نقلها للخادم.</p>
            <Button
              className="mt-3"
              icon={<Download className="h-4 w-4" />}
              onClick={() => downloadJSON(`halawat-erp-${TODAY}`, db)}
            >
              تنزيل نسخة كاملة
            </Button>
          </Card>
        </div>
      )}
      {sure && (
        <Modal
          open
          onClose={() => setSure(false)}
          title="مسح عملياتك التجريبية؟"
          sub={`${ops.length} عملية ستُمسح ولا يمكن استرجاعها`}
          width={380}
          footer={
            <>
              <Button onClick={() => setSure(false)}>إلغاء</Button>
              <Button
                variant="danger"
                onClick={() => {
                  reset();
                  setSure(false);
                }}
              >
                مسح وإعادة الضبط
              </Button>
            </>
          }
        >
          <p className="text-sm text-ink-2">ترجع الفواتير والسندات والمخزون كما كانت أول مرة.</p>
        </Modal>
      )}
      {add && (
        <Modal
          open
          onClose={() => setAdd(false)}
          title="مستخدم جديد"
          width={420}
          footer={
            <>
              <Button onClick={() => setAdd(false)}>إلغاء</Button>
              <Button
                variant="primary"
                disabled={!nu.name.trim() || !/^\S+@\S+\.\S+$/.test(nu.email)}
                onClick={() => {
                  const r = act('userAdd', {
                    id: `U-${String(db.users.length + 1).padStart(2, '0')}`,
                    ...nu,
                    status: 'active',
                    lastLogin: 'لم يدخل بعد',
                    mfa: false,
                    avatar: initials(nu.name),
                  } satisfies User);
                  if (r.ok) {
                    setAdd(false);
                    setNu({ name: '', email: '', role: 'accountant' });
                  }
                }}
              >
                إضافة
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label="الاسم">
              <Input value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} />
            </Field>
            <Field label="البريد">
              <Input
                dir="ltr"
                value={nu.email}
                onChange={e => setNu({ ...nu, email: e.target.value })}
                placeholder="name@example.sa"
              />
            </Field>
            <Field label="الدور">
              <Select value={nu.role} onChange={e => setNu({ ...nu, role: e.target.value })}>
                {db.roles.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
