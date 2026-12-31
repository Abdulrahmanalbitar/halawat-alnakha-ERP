import { useState } from 'react';
import { Archive, ArchiveRestore, CloudUpload, HardDriveDownload, KeyRound } from 'lucide-react';
import { Button, Card, CardHeader, cn, Modal } from '../../components/ui';
import { arCount } from '../../lib/ar';
import { fmtDate } from '../../lib/dates';
import { ask } from '../../data/remote';
import { Line, Password, useSend, Wrong } from '../door/parts';

export interface CopiesState {
  failed: string;
  files: { day: string; size: number }[];
  /** Day of the last copy that is not on the server. */
  away?: string;
  /** Set when each night's copy goes outside by itself: where to, and the reason if the last one did not arrive. */
  outside?: { failed: string; host?: string };
  /** The place was chosen on the server itself. */
  fixed: boolean;
}
const sizeText = (n: number) =>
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
const Key = ({ value }: { value: string }) => (
  <>
    <div dir="ltr" className="select-all text-balance rounded-xl bg-canvas px-4 py-3 text-center text-lg font-semibold leading-8">
      {value}
    </div>
    <p className="mt-3 text-sm leading-6 text-ink-2">اكتبه على ورقة واحفظها خارج الشركة. بدونه لا يفتح أحد هذه النسخ، ولا نحن.</p>
  </>
);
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
        <Key value={key} />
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
/** Where the closed copies go. The last one is sent at once, so a wrong link shows here and not on the day it is needed. */
function CopyPlace({ host, onClose, again }: { host?: string; onClose: () => void; again: () => Promise<void> }) {
  const [to, setTo] = useState(''),
    [password, setPassword] = useState(''),
    [key, setKey] = useState(''),
    { busy, error, send } = useSend(),
    save = (to: string) =>
      send(async () => {
        const r = await ask<{ key?: string }>('security/copies', { to, password });
        await again();
        if (r.key) setKey(r.key);
        else onClose();
      });
  return (
    <Modal
      open
      onClose={onClose}
      title={key ? 'وصلت أول نسخة مشفرة' : 'مكان النسخ المشفرة'}
      sub={key ? 'بقيت خطوة واحدة: المفتاح الذي يفتحها' : 'تخرج إليه نسخة كل ليلة، فتبقى بياناتك لو ضاع السيرفر'}
      width={460}
      footer={
        key ? (
          <Button variant="primary" onClick={onClose}>
            كتبته على ورقة
          </Button>
        ) : (
          <>
            {host && (
              <Button variant="danger" className="me-auto" disabled={!password || busy} onClick={() => save('')}>
                إيقاف
              </Button>
            )}
            <Button onClick={onClose}>إلغاء</Button>
            <Button variant="primary" disabled={!to.trim() || !password || busy} onClick={() => save(to.trim())}>
              {busy ? 'جاري إرسال نسخة...' : 'جرّب واحفظ'}
            </Button>
          </>
        )
      }
    >
      {key ? (
        <Key value={key} />
      ) : (
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault();
            if (to.trim() && password) void save(to.trim());
          }}
        >
          {host && (
            <p className="text-sm leading-6 text-ink-2">
              المكان الحالي: <span dir="ltr">{host}</span>
            </p>
          )}
          <Line
            label={host ? 'رابط المكان الجديد' : 'رابط المكان'}
            dir="ltr"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://"
            hint="رابط للكتابة فقط من مساحة تخزين سحابية باسم الشركة، فلا يقرأ أحد به النسخ ولا يحذفها"
            value={to}
            onChange={e => setTo(e.target.value)}
          />
          <Password
            label="كلمة السر للتأكيد"
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <button type="submit" hidden />
          {error && <Wrong>{error}</Wrong>}
        </form>
      )}
    </Modal>
  );
}

/** The copies of each night: those on the server, and those that would be left without it. */
export function Copies({ copies, again }: { copies: CopiesState; again: () => Promise<void> }) {
  const [open, setOpen] = useState<'key' | 'place'>(),
    { away, outside, failed, files, fixed } = copies,
    [last] = files,
    close = () => setOpen(undefined);
  return (
    <Card>
      <CardHeader
        title="النسخ الاحتياطية"
        icon={<Archive className="h-4 w-4" />}
        actions={
          outside && (
            <Button size="sm" icon={<KeyRound className="h-4 w-4" />} onClick={() => setOpen('key')}>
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
      {!fixed && (
        <Button size="sm" className="mt-3 w-full" icon={<CloudUpload className="h-4 w-4" />} onClick={() => setOpen('place')}>
          {outside ? 'تغيير مكان النسخ المشفرة' : 'إخراج نسخة مشفرة كل ليلة'}
        </Button>
      )}
      <p className="mt-3 text-xs leading-5 text-ink-3">
        تبقى على السيرفر نسخة كل ليلة لمدة 30 يوماً، وواحدة من كل شهر لسنة.
        {outside && ' ونزّل نسخة على جهازك مرة كل شهر من تبويب «البيانات»، فتبقى واحدة بيدك.'}
      </p>
      {open === 'key' && <CopyKey onClose={close} />}
      {open === 'place' && <CopyPlace host={outside?.host} onClose={close} again={again} />}
    </Card>
  );
}
