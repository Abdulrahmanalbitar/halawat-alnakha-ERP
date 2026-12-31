import { useState } from 'react';
import { ShieldCheck, TriangleAlert } from 'lucide-react';
import { Badge, Card, CardHeader, DataTable, Segmented, type Tone } from '../../components/ui';
import { CsvButton } from '../../components/common';
import { TODAY } from '../../lib/dates';
import { deviceName } from '../../lib/device';
import { Copies, type CopiesState } from './Copies';
import { Program, type ProgramState } from './Program';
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
  copies: CopiesState;
  codeForced: boolean;
  /** Number of the first entry that was changed behind the system's back, or 0. */
  broken: number;
  /** Where the machine can bring a newer version of the system. */
  program?: ProgramState;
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
  update: ['تحديث النظام', 'info'],
  zatca: ['زاتكا', 'info'],
};
const WATCH = new Set(['fail', 'lock', 'refused']);

/** What guards the company's server, and everything that happened at its door. */
export function Guarding() {
  const { data, error, again } = useAsk<Safety>('security'),
    [show, setShow] = useState<'all' | 'watch'>('all');
  if (!data) return <div className="py-16 text-center text-sm text-ink-3">{error || 'جاري القراءة من السيرفر...'}</div>;
  const events = data.events.filter(e => show === 'all' || WATCH.has(e.kind));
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
        <Rules safe={{ forced: data.codeForced, outside: !!data.copies.outside }} />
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
          <Copies copies={data.copies} again={again} />
          {data.program?.version && <Program program={data.program} again={again} />}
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
