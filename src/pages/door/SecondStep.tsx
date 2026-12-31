import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, Smartphone } from 'lucide-react';
import { ask } from '../../data/remote';
import { Button } from '../../components/ui';
import { normalizeDigits } from '../../lib/num';
import { copyText, saveFile } from '../../lib/platform';
import { Form, Line, Wrong, useSend } from './parts';

/** Six digits, whichever keyboard they come from. */
export const digits = (s: string) => normalizeDigits(s).replace(/\s/g, '');

/** Ties the account to an app on the person's phone, then hands out the spare codes for a day without it. */
export function SecondStep({ onDone }: { onDone: () => void }) {
  const [x, setX] = useState<{ key: string; uri: string; picture: string }>(),
    [code, setCode] = useState(''),
    [spare, setSpare] = useState<string[]>(),
    [failed, setFailed] = useState(''),
    { busy, error, send } = useSend();
  useEffect(() => {
    let here = true;
    ask<{ key: string; uri: string }>('me/code/start', {})
      .then(async r => ({ ...r, picture: await QRCode.toDataURL(r.uri, { margin: 1, width: 400, color: { dark: '#2A0C25' } }) }))
      .then(r => here && setX(r))
      .catch(e => here && setFailed(e.message));
    return () => {
      here = false;
    };
  }, []);
  if (failed) return <Wrong>{failed}</Wrong>;
  if (spare) return <Spare list={spare} onDone={onDone} />;
  if (!x) return <div className="py-16 text-center text-sm text-ink-3">جاري التجهيز...</div>;
  return (
    <Form
      busy={busy}
      error={error}
      label="تفعيل"
      disabled={digits(code).length !== 6}
      onSend={() => send(async () => setSpare((await ask<{ spare: string[] }>('me/code/confirm', { code: digits(code) })).spare))}
    >
      <ol className="space-y-4 text-sm leading-6 text-ink-2">
        <li>
          <b className="text-ink">1.</b> نزّل على جوالك تطبيق <b className="text-ink">Google Authenticator</b> أو{' '}
          <b className="text-ink">Microsoft Authenticator</b>.
        </li>
        <li>
          <b className="text-ink">2.</b> افتحه وامسح هذه الصورة:
          <div className="mt-2 flex items-center gap-4 rounded-2xl border border-line p-3">
            <img src={x.picture} alt="رمز التفعيل" className="h-36 w-36 shrink-0" />
            <div className="min-w-0 space-y-2 text-xs leading-5 text-ink-3">
              <a
                href={x.uri}
                className="inline-flex items-center gap-1.5 rounded-full bg-plum-50 px-3 py-1.5 font-medium text-plum-800"
              >
                <Smartphone className="h-3.5 w-3.5" /> أنا على الجوال نفسه
              </a>
              <div>أو اكتب المفتاح بيدك:</div>
              <div dir="ltr" className="break-all text-left font-medium text-ink">
                {x.key.match(/.{1,4}/g)!.join(' ')}
              </div>
            </div>
          </div>
        </li>
        <li>
          <b className="text-ink">3.</b> اكتب الرقم الظاهر في التطبيق:
        </li>
      </ol>
      <Code value={code} onChange={setCode} />
    </Form>
  );
}
export const Code = ({ value, onChange, label = 'الرمز' }: { value: string; onChange: (s: string) => void; label?: string }) => (
  <Line
    label={label}
    value={value}
    onChange={e => onChange(e.target.value)}
    autoComplete="one-time-code"
    inputMode="numeric"
    dir="ltr"
    maxLength={12}
    placeholder="000 000"
    className="text-center !text-[22px] font-semibold tracking-[0.3em]"
  />
);

function Spare({ list, onDone }: { list: string[]; onDone: () => void }) {
  const [kept, setKept] = useState(false),
    text = `حلاوة النكهة - رموز احتياطية للدخول\nكل رمز يُستخدم مرة واحدة إذا لم يكن الجوال معك.\n\n${list.join('\n')}\n`;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 rounded-xl bg-ok-bg px-3 py-2.5 text-sm font-medium text-ok">
        <Check className="h-4 w-4" /> صار الدخول بخطوتين
      </div>
      <p className="text-sm leading-6 text-ink-2">
        احفظ هذه الرموز في مكان غير الجوال. إذا ضاع الجوال تدخل بواحد منها، وكل رمز يعمل مرة واحدة. لن تظهر مرة ثانية.
      </p>
      <div
        dir="ltr"
        className="grid grid-cols-2 gap-2 rounded-2xl bg-canvas p-3 text-center text-base font-semibold tabular-nums"
      >
        {list.map(c => (
          <span key={c} className="rounded-lg bg-white py-1.5">
            {c}
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          size="lg"
          className="flex-1"
          icon={<Copy className="h-4 w-4" />}
          onClick={async () => setKept(await copyText(text))}
        >
          نسخ
        </Button>
        <Button
          size="lg"
          className="flex-1"
          icon={<Download className="h-4 w-4" />}
          onClick={async () =>
            setKept((await saveFile('رموز-الدخول-الاحتياطية.txt', text, 'text/plain;charset=utf-8')) === 'saved')
          }
        >
          تنزيل
        </Button>
      </div>
      <Button size="lg" variant={kept ? 'primary' : 'outline'} className="w-full" onClick={onDone}>
        {kept ? 'متابعة' : 'كتبتها عندي، متابعة'}
      </Button>
    </div>
  );
}
