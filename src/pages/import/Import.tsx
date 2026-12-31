import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  CircleAlert,
  CircleHelp,
  Copy,
  FileSpreadsheet,
  FileUp,
  Info,
  Lock,
  PackagePlus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { useDB, useStore } from '../../data/store';
import { SERVER } from '../../data/remote';
import { companyDB } from '../../data/seed/empty';
import type { CompanyData } from '../../data/companyOps';
import { Badge, Button, Card, CardHeader, Field, IconButton, Input, Modal, PageHeader, Segmented, cn } from '../../components/ui';
import { readXlsx } from '../../lib/xlsx';
import { LISTS, scanBook, type FileScan, type Table } from '../../lib/import/tables';
import {
  LEVEL,
  arSheets,
  buildImport,
  defaultUse,
  issuesText,
  place,
  type ImportOptions,
  type Issue,
} from '../../lib/import/build';
import { weekStart } from '../../lib/plan';
import { TODAY, addDays, weekday } from '../../lib/dates';
import { arCount } from '../../lib/ar';
import { copyText } from '../../lib/platform';
import { Preview } from './Preview';
import { RestoreButton } from './RestoreButton';

const nextSaturday = weekday(TODAY) === 6 ? TODAY : addDays(weekStart(TODAY), 7);
const READS: [string, string][] = [
  ['المخزون والأسعار', 'الأكواد والتعبئة والتكلفة وسعر الجملة والتجزئة والأرصدة وحركة الوارد'],
  ['العملاء والمعارض', 'بيانات كل عميل وحدّه الائتماني وفروعه وزياراته وفواتيره المفتوحة'],
  ['خطة المبيعات', 'أهداف المناديب وزياراتهم وعمولاتهم ومهام خطة الـ 90 يوماً'],
  ['متابعة المناديب', 'الزيارات اليومية والعروض والعملاء المحتملون'],
];
/** Counts of what is about to come in, in the order people think of them. */
const COUNTS: [keyof CompanyData, ...Parameters<typeof arCount>[1]][] = [
  ['products', 'صنف', 'صنفان', 'أصناف', 'صنفاً'],
  ['customers', 'عميل', 'عميلان', 'عملاء', 'عميلاً'],
  ['branches', 'معرض', 'معرضان', 'معارض', 'معرضاً'],
  ['leads', 'عميل محتمل', 'عميلان محتملان', 'عملاء محتملين', 'عميلاً محتملاً'],
  ['reps', 'مندوب', 'مندوبان', 'مناديب', 'مندوباً'],
  ['visits', 'زيارة', 'زيارتان', 'زيارات', 'زيارة'],
  ['dues', 'فاتورة مفتوحة', 'فاتورتان مفتوحتان', 'فواتير مفتوحة', 'فاتورة مفتوحة'],
  ['promotions', 'عرض', 'عرضان', 'عروض', 'عرضاً'],
  ['tasks', 'مهمة', 'مهمتان', 'مهام', 'مهمة'],
];

/**
 * Opens the company's own Excel files, shows what is wrong or missing in them, and starts the system on their data. `alone`: on
 * the company's server, before there are any books.
 */
export default function Import({ alone }: { alone?: boolean }) {
  const db = useDB(),
    nav = useNavigate(),
    { act, toast, startCompany, open, hasCompany } = useStore.getState();
  const [scans, setScans] = useState<FileScan[]>([]),
    [failed, setFailed] = useState<{ name: string; text: string }[]>([]),
    [use, setUse] = useState<Record<string, boolean>>({}),
    [vatIncluded, setVat] = useState(false),
    [expiry, setExpiry] = useState<Record<string, string>>({}),
    [planStart, setPlanStart] = useState(nextSaturday),
    [busy, setBusy] = useState(false),
    [sure, setSure] = useState<(() => void) | null>(null);
  const adding = db.mode === 'company' && !alone,
    base = useMemo(() => (adding ? db : companyDB()), [adding, db]);
  const read = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const ok: FileScan[] = [],
      bad: typeof failed = [];
    for (const f of files) {
      try {
        ok.push(scanBook(f.name.replace(/\.xlsx$/i, ''), await readXlsx(await f.arrayBuffer())));
      } catch (e) {
        bad.push({ name: f.name, text: e instanceof Error ? e.message : 'تعذرت قراءة الملف' });
      }
    }
    const names = new Set(ok.map(s => s.name));
    setScans([...scans.filter(s => !names.has(s.name)), ...ok]);
    setUse({ ...use, ...defaultUse(ok) });
    setFailed(bad);
    setBusy(false);
  };
  const result = useMemo(() => {
    const o: ImportOptions = { use, vatIncluded, expiry, planStart, today: TODAY };
    return scans.length ? buildImport(scans, o, base) : undefined;
  }, [scans, use, vatIncluded, expiry, planStart, base]);
  const counts = COUNTS.flatMap(([k, ...words]) => {
    const n = (result?.data[k] as unknown[] | undefined)?.length;
    return n ? [arCount(n, words)] : [];
  });

  const start = async (data: CompanyData) => {
    if ((await startCompany(data)).ok) nav('/');
  };
  /** The company already has books on this device: starting again would replace them, so that is asked first. */
  const guard = (go: () => void) => (!adding && hasCompany ? setSure(() => go) : go());
  const finish = async () => {
    if (!result) return;
    if (!adding) return guard(() => start(result.data));
    if ((await act('companyImport', result.data)).ok) nav('/');
  };

  return (
    <div>
      <PageHeader
        crumbs={['البيانات']}
        title="استيراد من إكسل"
        sub={adding ? 'يُضاف الجديد إلى بيانات الشركة، وتُحدّث الأصناف والعملاء الموجودون' : 'افتح النظام بملفات الشركة كما هي'}
      />
      {!scans.length ? (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <Card>
            <Drop busy={busy} onFiles={read} />
            <Failed list={failed} />
            <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              {READS.map(([t, d]) => (
                <div key={t} className="flex items-start gap-2.5">
                  <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
                  <div>
                    <div className="text-sm font-medium">{t}</div>
                    <div className="text-xs leading-5 text-ink-3">{d}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <div className="space-y-4">
            {!adding && (
              <Card>
                <CardHeader title="بداية بدون ملفات" icon={<PackagePlus className="h-4 w-4" />} />
                <p className="text-sm leading-6 text-ink-2">نظام فارغ بدليل حسابات جاهز، وتُدخل الأصناف والعملاء من الشاشات.</p>
                <Button className="mt-3" onClick={() => guard(() => start({}))}>
                  ابدأ فارغاً
                </Button>
              </Card>
            )}
            {/* The server does not let a file take the place of the company's books */}
            {!(SERVER && adding) && (
              <Card>
                <CardHeader title="نسخة احتياطية سابقة" icon={<RotateCcw className="h-4 w-4" />} />
                <p className="text-sm leading-6 text-ink-2">
                  {SERVER
                    ? 'لمن بدأ العمل على جهازه قبل السيرفر: ترجع كل بيانات الشركة كما كانت يوم أخذت النسخة.'
                    : 'ترجع كل بيانات الشركة كما كانت يوم أخذت النسخة، على هذا الجهاز أو على جهاز جديد.'}
                </p>
                <RestoreButton className="mt-3" onDone={() => nav('/')} />
              </Card>
            )}
            {!adding && hasCompany && (
              <Card>
                <CardHeader title="بيانات الشركة محفوظة على هذا الجهاز" icon={<CheckCircle2 className="h-4 w-4 text-ok" />} />
                <Button
                  variant="primary"
                  onClick={() => {
                    open('company');
                    nav('/');
                  }}
                >
                  فتح بيانات الشركة
                </Button>
              </Card>
            )}
          </div>
        </div>
      ) : (
        result && (
          <div className="pb-24">
            <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
              <Card>
                <CardHeader
                  title="الملفات"
                  sub="اختر الأوراق التي تدخل النظام"
                  icon={<FileSpreadsheet className="h-4 w-4" />}
                  actions={<Pick busy={busy} onFiles={read} />}
                />
                <Failed list={failed} />
                <div className="space-y-3">
                  {scans.map(f => (
                    <FileBox
                      key={f.name}
                      f={f}
                      use={use}
                      onUse={(id, on) => setUse({ ...use, [id]: on })}
                      onRemove={() => setScans(scans.filter(x => x !== f))}
                    />
                  ))}
                </div>
              </Card>
              <Issues list={result.issues} onCopy={async () => toast(...(await copyResult(issuesText(result.issues))))} />
            </div>
            {!!(result.data.products.length || result.data.tasks.length) && (
              <Card className="mt-4 flex flex-wrap gap-x-10 gap-y-4">
                {!!result.data.products.length && (
                  <Field label="أسعار البيع في الملف" hint="تكلفة الشراء لا تتأثر بهذا الخيار">
                    <Segmented
                      value={vatIncluded ? 'in' : 'out'}
                      onChange={v => setVat(v === 'in')}
                      items={[
                        { value: 'out', label: 'قبل الضريبة' },
                        { value: 'in', label: 'شاملة الضريبة' },
                      ]}
                    />
                  </Field>
                )}
                {!!result.data.tasks.length && (
                  <Field label="بداية خطة الـ 90 يوماً" hint="تُحسب منها مواعيد «الأسبوع 1» وما بعده" className="w-52">
                    <Input type="date" value={planStart} onChange={e => e.target.value && setPlanStart(e.target.value)} />
                  </Field>
                )}
              </Card>
            )}
            <Preview data={result.data} base={base} expiry={expiry} onExpiry={setExpiry} />
            <div
              className={cn(
                'no-print fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 px-4 py-3 backdrop-blur',
                !alone && 'lg:ms-[244px]',
              )}
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 text-sm font-medium text-ink-2">
                  {counts.length ? counts.join(' · ') : 'لم تُحدد أي ورقة فيها بيانات'}
                </div>
                <Button variant="primary" size="lg" disabled={!counts.length} onClick={finish}>
                  {adding ? 'إضافة إلى بيانات الشركة' : 'فتح النظام بهذه البيانات'}
                </Button>
              </div>
            </div>
          </div>
        )
      )}
      <Modal
        open={!!sure}
        onClose={() => setSure(null)}
        title="استبدال بيانات الشركة المحفوظة؟"
        sub="على هذا الجهاز بيانات شركة مدخلة من قبل"
        width={420}
        footer={
          <>
            <Button onClick={() => setSure(null)}>إلغاء</Button>
            <Button variant="danger" onClick={() => sure?.()}>
              استبدال
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-ink-2">
          البداية الجديدة تمسح ما أدخلته سابقاً. لإضافة الملفات إلى البيانات الموجودة، افتح بيانات الشركة أولاً ثم استورد.
        </p>
      </Modal>
    </div>
  );
}
const copyResult = async (text: string): Promise<[string, 'ok' | 'bad']> =>
  (await copyText(text)) ? ['تم نسخ الملاحظات', 'ok'] : ['النسخ غير متاح داخل هذه النافذة', 'bad'];

function Pick({ busy, onFiles }: { busy: boolean; onFiles: (f: FileList | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept=".xlsx"
        className="hidden"
        onChange={e => {
          onFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <Button size="sm" disabled={busy} icon={<Plus className="h-3.5 w-3.5" />} onClick={() => input.current?.click()}>
        ملف آخر
      </Button>
    </>
  );
}
function Drop({ busy, onFiles }: { busy: boolean; onFiles: (f: FileList | null) => void }) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={e => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={e => {
        e.preventDefault();
        setOver(false);
        onFiles(e.dataTransfer.files);
      }}
      className={cn(
        'flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-12 text-center transition-colors focus-within:border-plum-400',
        over ? 'border-plum-500 bg-plum-50' : 'border-line-2 bg-canvas/50 hover:border-plum-200',
      )}
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-plum-700 shadow-card">
        <FileUp className="h-6 w-6" />
      </span>
      <span className="mt-1 text-base font-semibold">
        {busy ? 'جاري القراءة...' : 'اسحب ملفات الإكسل إلى هنا أو اضغط لاختيارها'}
      </span>
      <span className="flex items-center gap-1.5 text-xs text-ink-3">
        <Lock className="h-3.5 w-3.5" />
        {SERVER ? 'تُقرأ على جهازك، وما تختاره منها فقط يُحفظ على سيرفر الشركة' : 'تُقرأ على جهازك ولا تُرفع إلى أي مكان'}
      </span>
      <input type="file" multiple accept=".xlsx" className="sr-only" disabled={busy} onChange={e => onFiles(e.target.files)} />
    </label>
  );
}
const Failed = ({ list }: { list: { name: string; text: string }[] }) =>
  list.map(f => (
    <div key={f.name} className="mb-2 mt-3 flex items-start gap-2 rounded-xl bg-bad-bg px-3 py-2 text-xs leading-5 text-bad">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        <b>{f.name}</b>: {f.text}
      </span>
    </div>
  ));

const rowsText = (n: number) => arCount(n, ['صف واحد', 'صفان', 'صفوف', 'صفاً']);
function FileBox({
  f,
  use,
  onUse,
  onRemove,
}: {
  f: FileScan;
  use: Record<string, boolean>;
  onUse: (id: string, on: boolean) => void;
  onRemove: () => void;
}) {
  const state = (t: Table): ReactNode =>
    t.kind === 'week' ? (
      <Badge tone="ai">يحسبها النظام</Badge>
    ) : !t.rows.length ? (
      <Badge>فارغة</Badge>
    ) : t.example ? (
      <Badge tone="gold">{t.rows.length === 1 ? 'صف مثال' : 'صفوف مثال'}</Badge>
    ) : (
      <Badge tone="ok">{rowsText(t.rows.filter(r => !r.sample).length)}</Badge>
    );
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="flex items-center gap-2 bg-canvas/70 px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{f.name}</span>
        <IconButton label={`إزالة ${f.name}`} className="!h-7 !w-7" onClick={onRemove}>
          <X className="h-3.5 w-3.5" />
        </IconButton>
      </div>
      {f.tables.map(t => {
        const off = t.kind === 'week' || !t.rows.length;
        return (
          <label
            key={t.id}
            className={cn(
              'flex items-center gap-2.5 border-t border-line px-3 py-2 text-sm',
              off ? 'text-ink-3' : 'cursor-pointer',
            )}
          >
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#3F1337]"
              checked={!!use[t.id] && !off}
              disabled={off}
              onChange={e => onUse(t.id, e.target.checked)}
            />
            <span className="min-w-0 flex-1 truncate">
              {t.sheet}
              {t.sheet !== LISTS[t.kind].label && <span className="text-xs text-ink-3"> · {LISTS[t.kind].label}</span>}
            </span>
            {state(t)}
          </label>
        );
      })}
      {f.other.length > 0 && (
        <div className="border-t border-line px-3 py-2 text-xs leading-5 text-ink-3">
          {arSheets(f.other.length)} للملخص فقط، والنظام يعرض أرقامها في لوحاته: {f.other.join('، ')}
        </div>
      )}
      {!f.tables.length && !f.other.length && <div className="border-t border-line px-3 py-2 text-xs text-ink-3">الملف فارغ</div>}
    </div>
  );
}

const ICON = { bad: CircleAlert, warn: CircleHelp, info: Info } as const;
const INK = { bad: 'text-bad', warn: 'text-warn', info: 'text-info' } as const;
function Issues({ list, onCopy }: { list: Issue[]; onCopy: () => void }) {
  const levels = Object.keys(LEVEL) as Issue['level'][];
  return (
    <Card>
      <CardHeader
        title="ملاحظات على الملفات"
        sub="تُرسل لصاحب الملفات ليصححها أو يجيب عنها"
        icon={<CircleAlert className="h-4 w-4" />}
        actions={
          list.length > 0 && (
            <Button size="sm" icon={<Copy className="h-3.5 w-3.5" />} onClick={onCopy}>
              نسخ
            </Button>
          )
        }
      />
      {!list.length && (
        <div className="flex items-center gap-2 rounded-xl bg-ok-bg px-3 py-2.5 text-sm text-ok">
          <CheckCircle2 className="h-4 w-4" /> لم يجد النظام أخطاء أو نواقص
        </div>
      )}
      <div className="space-y-4">
        {levels.map(l => {
          const items = list.filter(i => i.level === l),
            Icon = ICON[l];
          return (
            items.length > 0 && (
              <div key={l}>
                <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold">
                  {LEVEL[l].label}
                  <Badge tone={LEVEL[l].tone}>{items.length}</Badge>
                </div>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {items.map((i, k) => (
                    <li key={k} className="flex items-start gap-2.5 px-3 py-2.5">
                      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', INK[l])} />
                      <div className="min-w-0 text-sm leading-6">
                        {i.text}
                        {i.action && <div className="text-xs leading-5 text-ink-2">{i.action}</div>}
                        {i.where && <div className="text-2xs leading-5 text-ink-3">{place(i.where)}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )
          );
        })}
      </div>
    </Card>
  );
}
