import { useState } from 'react';
import { CheckCircle2, RefreshCw, TriangleAlert } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Modal } from '../../components/ui';
import { fmtDate } from '../../lib/dates';
import { ask, Refused } from '../../data/remote';
import { Wrong } from '../door/parts';

export interface ProgramState {
  version: string;
  newest: string;
  busy: boolean;
  /** How the last try ended when it did not end well: the new version did not start, or it did not arrive. */
  failed?: 'back' | 'lost';
}
/** A version is called after its day and its place in the code, such as 2026.12.31-6177dda. */
const dayOf = (version: string) => fmtDate(version.slice(0, 10).replaceAll('.', '-')),
  FAILED = {
    back: 'النسخة الجديدة لم تعمل على هذا السيرفر، فرجع النظام إلى نسختك. بياناتك كما كانت.',
    lost: 'لم تصل النسخة الجديدة إلى السيرفر، والنظام يعمل على نسختك. جرّب بعد قليل.',
  };
const pause = (ms: number) => new Promise(done => setTimeout(done, ms));

function Bring({ program, onClose, again }: { program: ProgramState; onClose: () => void; again: () => Promise<void> }) {
  const [step, setStep] = useState<'ask' | 'busy' | 'done'>('ask'),
    [error, setError] = useState('');
  const go = async () => {
    setStep('busy');
    setError('');
    try {
      await ask('security/update', {});
      // The server stops in between, so an answer that does not come is a good sign
      for (let left = 100; left; left--) {
        await pause(1500);
        const now = await ask<{ program?: ProgramState }>('security').then(
          x => x.program,
          e => {
            if (e instanceof Refused) throw e;
          },
        );
        if (!now || now.busy) continue;
        if (now.version !== program.version) return setStep('done');
        throw new Error(FAILED[now.failed ?? 'lost']);
      }
      throw new Error('أخذ التحديث وقتاً أطول من المعتاد. افتح هذه الصفحة من جديد بعد دقيقة.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep('ask');
      void again();
    }
  };
  return (
    <Modal
      open
      onClose={() => step !== 'busy' && onClose()}
      title={step === 'done' ? 'تم التحديث' : 'تحديث النظام'}
      sub={`نسخة ${dayOf(program.newest)}`}
      width={420}
      footer={
        step === 'done' ? (
          <Button variant="primary" onClick={() => location.reload()}>
            فتح النسخة الجديدة
          </Button>
        ) : (
          <>
            <Button disabled={step === 'busy'} onClick={onClose}>
              {error ? 'إغلاق' : 'لاحقاً'}
            </Button>
            <Button variant="primary" disabled={step === 'busy'} onClick={go}>
              {error ? 'جرّب مرة ثانية' : 'تحديث الآن'}
            </Button>
          </>
        )
      }
    >
      {step === 'ask' && !error && (
        <p className="text-sm leading-6 text-ink-2">
          يتوقف النظام ثواني عند كل الموظفين ثم يرجع لوحده، وما يحفظونه في هذه اللحظة ينتظر ولا يضيع. إذا لم تعمل النسخة الجديدة
          يرجع السيرفر إلى نسختك الحالية.
        </p>
      )}
      {step === 'ask' && error && <Wrong>{error}</Wrong>}
      {step === 'busy' && (
        <div role="status" className="flex items-center gap-3 py-2 text-sm text-ink-2">
          <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-plum-200 border-t-plum-800" />
          جاري التحديث. اترك هذه الصفحة مفتوحة.
        </div>
      )}
      {step === 'done' && (
        <div className="flex items-center gap-3 py-2 text-sm text-ink-2">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-ok" />
          السيرفر يعمل على آخر نسخة، والبيانات كما هي.
        </div>
      )}
    </Modal>
  );
}
/** Which version of the system the company's server runs, and the way to the newest one. */
export function Program({ program, again }: { program: ProgramState; again: () => Promise<void> }) {
  const [open, setOpen] = useState(false),
    newer = !!program.newest && program.newest !== program.version;
  return (
    <Card>
      <CardHeader
        title="نسخة النظام"
        sub={`${dayOf(program.version)} · ${program.version.slice(11)}`}
        icon={<RefreshCw className="h-4 w-4" />}
        actions={
          newer ? (
            <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
              تحديث
            </Button>
          ) : (
            program.newest && <Badge tone="ok">آخر نسخة</Badge>
          )
        }
      />
      <p className="text-sm leading-6 text-ink-2">
        {newer ? `نسخة جديدة جاهزة، بتاريخ ${dayOf(program.newest)}.` : 'عند صدور نسخة جديدة يظهر هنا زر التحديث.'}
      </p>
      {newer && program.failed && !open && (
        <div className="mt-2 flex items-start gap-2 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          {FAILED[program.failed]}
        </div>
      )}
      {open && <Bring program={program} onClose={() => setOpen(false)} again={again} />}
    </Card>
  );
}
