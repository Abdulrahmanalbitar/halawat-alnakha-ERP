import { useState } from 'react';
import { Archive, ArchiveRestore, HardDriveDownload, KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Badge, Button, Card, CardHeader, cn, DataTable, Modal, Segmented, type Tone } from '../../components/ui';
import { CsvButton } from '../../components/common';
import { arCount } from '../../lib/ar';
import { fmtDate, TODAY } from '../../lib/dates';
import { deviceName } from '../../lib/device';
import { ask } from '../../data/remote';
import { Password, useSend, Wrong } from '../door/parts';
import { Rules } from './Rules';
import { tell, useAsk } from './useAsk';

interface Happening {
  seq: number;
  at: string;
  kind: string;
  name: string;
  ip: string;
  detail: string;
}
export interface Safety {
  events: Happening[];
  copies: {
    failed: string;
    files: { day: string; size: number }[];
    /** Day of the last copy that is not on the server. */
    away?: string;
    /** Set when each night's copy goes outside by itself, with the reason if the last one did not. */
    outside?: { failed: string };
  };
  codeForced: boolean;
  /** Number of the first entry that was changed behind the system's back, or 0. */
  broken: number;
}
const KIND: Record<string, [string, Tone]> = {
  in: ['دخول', 'ok'],
  fail: ['محاولة خاطئة', 'warn'],
  lock: ['قفل حساب', 'bad'],
  refused: ['طلب مرفوض', 'warn'],
  password: ['كلمة سر', 'info'],
  code: ['خطوة ثانية', 'info'],
  person: ['مستخدمون', 'plum'],
  out: ['إخراج من الأجهزة', 'neutral'],
  backup: ['نسخة احتياطية', 'neutral'],
};
const WATCH = new Set(['fail', 'lock', 'refused']);
export const sizeText = (n: number) =>
  n < 1e6 ? `${Math.max(1, Math.round(n / 1024))} كيلوبايت` : `${(n / 1048576).toFixed(1)} ميجابايت`;

const Failed = ({ what, why }: { what: string; why: string }) => (
  <div className="mb-3 rounded-xl bg-bad-bg px-3 py-2 text-xs leading-5 text-bad">
    {what}: {why}
  </div>
);
const Copy = ({ icon: Icon, good, title, sub }: { icon: typeof Archive; good: boolean; title: string; sub: string }) => (
  <div className="flex items-center gap-3">
    <span
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
        good ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn',
      )}
    >
      <Icon className="h-5 w-5" />
    </span>
    <div>
      <div className="text-sm font-semibold">{title}</div>
      <div className="text-xs text-ink-3">{sub}</div>
    </div>
  </div>
);
/** Should the server be lost one day, the copies outside open with this and with nothing else. */
function CopyKey({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState(''),
    [key, setKey] = useState(''),
    { busy, error, send } = useSend(),
    show = () => send(async () => setKey((await ask<{ key: string }>('security/copy-key', { password })).key));
  return (
    <Modal
      open
      onClose={onClose}
      title="مفتاح النسخ الخارجية"
      sub="تُفتح به النسخ المشفرة إذا ضاع السيرفر"
      width={420}
      footer={
        <>
          <Button onClick={onClose}>{key ? 'تم' : 'إلغاء'}</Button>
          {!key && (
            <Button variant="primary" disabled={!password || busy} onClick={show}>
              إظهار المفتاح
            </Button>
          )}
        </>
      }
    >
      {key ? (
        <>
          <div dir="ltr" className="select-all rounded-xl bg-canvas px-4 py-3 text-center text-lg font-semibold leading-8">
            {key}
          </div>
          <p className="mt-3 text-sm leading-6 text-ink-2">
            اكتبه على ورقة واحفظها خارج الشركة. بدونه لا يفتح أحد هذه النسخ، ولا نحن.
          </p>
        </>
      ) : (
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault();
            if (password) void show();
          }}
        >
          <Password
            label="كلمة السر للتأكيد"
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          {error && <Wrong>{error}</Wrong>}
        </form>
      )}
    </Modal>
  );
}
/** What guards the company's server, and everything that happened at its door. */
export function Guarding() {
  const { data, error, again } = useAsk<Safety>('security'),
    [show, setShow] = useState<'all' | 'watch'>('all'),
    [key, setKey] = useState(false);
  if (!data) return <div className="py-16 text-center text-sm text-ink-3">{error || 'جاري القراءة من السيرفر...'}</div>;
  const events = data.events.filter(e => show === 'all' || WATCH.has(e.kind)),
    { away, outside, failed, files } = data.copies,
    [last] = files;
  return (
    <div className="space-y-4">
      {data.broken > 0 && (
        <div className="flex items-start gap-3 rounded-2xl bg-bad-bg p-4 text-sm leading-6 text-bad">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            <b>سجل العمليات تغيّر من خارج النظام</b> عند العملية رقم {data.broken}. لا تكمل العمل قبل أن يفحص السيرفر من ركّبه.
          </span>
        </div>
      )}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Rules safe={{ forced: data.codeForced, outside: !!outside }} />
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="التحقق بخطوتين لمن يعتمد المبالغ"
              sub="رمز من الجوال مع كلمة السر، للمدير والمدير المالي"
              icon={<ShieldCheck className="h-4 w-4" />}
            />
            <Segmented
              value={data.codeForced ? 'on' : 'off'}
              onChange={async v => {
                if (await tell('security/code-forced', { on: v === 'on' }, 'حُفظ الاختيار')) await again();
              }}
              items={[
                { value: 'on', label: 'إلزامي' },
                { value: 'off', label: 'اختياري' },
              ]}
            />
            <p className="mt-2 text-xs leading-5 text-ink-3">
              عند الإلزام يطلبه النظام منهم فوراً، وأنت أولهم. جهّز جوالك قبل الضغط.
            </p>
          </Card>
          <Card>
            <CardHeader
              title="النسخ الاحتياطية"
              icon={<Archive className="h-4 w-4" />}
              actions={
                outside && (
                  <Button size="sm" icon={<KeyRound className="h-4 w-4" />} onClick={() => setKey(true)}>
                    المفتاح
                  </Button>
                )
              }
            />
            {failed && <Failed what="آخر نسخة على السيرفر لم تنجح" why={failed} />}
            {outside?.failed && <Failed what="النسخة المشفرة لم تخرج من السيرفر" why={outside.failed} />}
            <div className="space-y-3">
              <Copy
                icon={ArchiveRestore}
                good={!!last}
                title={last ? `على السيرفر: نسخة ${fmtDate(last.day)}` : 'على السيرفر: أول نسخة الليلة'}
                sub={
                  last
                    ? `${sizeText(last.size)} · المحفوظ ${arCount(files.length, ['نسخة واحدة', 'نسختان', 'نسخ', 'نسخة'])}`
                    : 'يفتحها السيرفر ويفحصها قبل اعتمادها'
                }
              />
              <Copy
                icon={HardDriveDownload}
                good={!!away}
                title={away ? `خارج السيرفر: نسخة ${fmtDate(away)}` : 'خارج السيرفر: لا توجد نسخة بعد'}
                sub={outside ? 'تخرج نسخة مشفرة كل ليلة لوحدها' : 'نزّلها على جهازك من تبويب «البيانات» كل أسبوع'}
              />
            </div>
            <p className="mt-3 text-xs leading-5 text-ink-3">
              تبقى على السيرفر نسخة كل ليلة لمدة 30 يوماً، وواحدة من كل شهر لسنة.
            </p>
          </Card>
          {key && <CopyKey onClose={() => setKey(false)} />}
        </div>
      </div>
      <DataTable
        rows={events}
        rowKey={e => String(e.seq)}
        pageSize={15}
        dense
        search={e => `${e.name} ${e.detail} ${e.ip} ${KIND[e.kind]?.[0] ?? ''}`}
        toolbar={
          <>
            <Segmented
              size="sm"
              value={show}
              onChange={setShow}
              items={[
                { value: 'all', label: 'كل الأحداث' },
                { value: 'watch', label: 'تستحق الانتباه' },
              ]}
            />
            <CsvButton
              name={`سجل-الدخول-${TODAY}`}
              header={['الوقت', 'الحدث', 'المستخدم', 'التفاصيل', 'IP']}
              rows={() => data.events.map(e => [e.at, KIND[e.kind]?.[0] ?? e.kind, e.name, e.detail, e.ip])}
            />
          </>
        }
        columns={[
          { key: 't', header: 'الوقت', cell: e => <span className="num text-xs">{e.at.replace('T', ' ')}</span> },
          {
            key: 'k',
            header: 'الحدث',
            cell: e => <Badge tone={KIND[e.kind]?.[1]}>{KIND[e.kind]?.[0] ?? e.kind}</Badge>,
          },
          { key: 'u', header: 'المستخدم', cell: e => e.name || '—' },
          {
            key: 'd',
            header: 'التفاصيل',
            hideSm: true,
            cell: e => <span className="text-xs text-ink-2">{e.kind === 'in' ? deviceName(e.detail) : e.detail}</span>,
          },
          { key: 'i', header: 'IP', hideSm: true, cell: e => <span className="num text-2xs text-ink-4">{e.ip}</span> },
        ]}
      />
    </div>
  );
}
