import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { CircleAlert, CircleCheck, Info, Lock } from 'lucide-react';
import { firstFor } from './nav';
import { Button, cn } from '../ui';
import { ask, useSession } from '../../data/remote';
import { useDB, useStore } from '../../data/store';
import { mayOpen, roleOf } from '../../lib/access';
import { dropDrafts } from '../../lib/basket';
import { OWN_ONLY } from '../../lib/own';
import { TODAY, dayNow } from '../../lib/dates';

/** Signs out. The page is loaded afresh and what was half written is dropped, so nothing of the company stays in this window. */
export const leave = () =>
  void ask('logout', {}).finally(() => {
    dropDrafts();
    location.reload();
  });

export function useMedia(query: string) {
  const [fits, setFits] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const h = () => setFits(m.matches);
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, [query]);
  return fits;
}

/** `top`: where the foot of the screen has its own buttons. */
export function Toasts({ top }: { top?: boolean }) {
  const toasts = useStore(s => s.toasts);
  return (
    <div
      className={cn(
        'toasts no-print pointer-events-none fixed inset-x-4 z-[60] flex flex-col items-center gap-2',
        top ? 'top-[calc(env(safe-area-inset-top)+12px)]' : 'bottom-[calc(env(safe-area-inset-bottom)+20px)]',
      )}
    >
      {toasts.map(t => (
        <div
          key={t.id}
          className="flex max-w-xl items-center gap-2 rounded-[20px] bg-ink px-4 py-2 text-sm text-white shadow-pop animate-fadeUp"
        >
          {t.kind === 'ok' ? (
            <CircleCheck className="h-4 w-4 shrink-0 text-green-300" />
          ) : t.kind === 'bad' ? (
            <CircleAlert className="h-4 w-4 shrink-0 text-red-300" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-lilac-200" />
          )}
          {t.text}
        </div>
      ))}
    </div>
  );
}

export const Strip = ({ children, button, onClick }: { children: ReactNode; button?: string; onClick?: () => void }) => (
  <div className="no-print flex flex-wrap items-center justify-center gap-3 bg-warn-bg px-3 py-2 text-xs font-medium text-warn">
    {children}
    {button && (
      <button className="rounded-full bg-warn px-3 py-1 text-white" onClick={onClick}>
        {button}
      </button>
    )}
  </div>
);
/** While the manager sits here as somebody else: in whose name he works, and the way back. */
export function Seat() {
  const as = useStore(s => s.as),
    { name } = useDB().me,
    sitAs = useStore(s => s.sitAs),
    nav = useNavigate();
  if (!as) return null;
  return (
    <div className="no-print flex items-center justify-center gap-3 bg-gold-50 px-3 py-1.5 text-xs text-gold-700">
      <span className="truncate">
        تجرّب النظام باسم <b className="font-semibold">{name}</b>
      </span>
      <button
        className="shrink-0 rounded-full bg-gold-700 px-3 py-1 font-medium text-white hover:bg-gold-600"
        onClick={() => {
          sitAs();
          nav(as.role === OWN_ONLY ? '/distribution/app' : '/settings?tab=roles');
        }}
      >
        رجوع للمدير
      </button>
    </div>
  );
}
/** Entries carry the day the page was opened, so a page left open overnight asks to be refreshed. */
export function NewDay() {
  const [old, setOld] = useState(false),
    stale = useSession(s => s.stale);
  useEffect(() => {
    const check = () => setOld(dayNow() !== TODAY),
      t = setInterval(check, 60000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  if (!old && !stale) return null;
  return (
    <Strip button="تحديث" onClick={() => location.reload()}>
      {old ? 'بدأ يوم جديد. حدّث الصفحة حتى تُسجل العمليات بتاريخ اليوم.' : 'صدر تحديث للنظام. احفظ ما تكتبه ثم حدّث الصفحة.'}
    </Strip>
  );
}
/** Shown when the line to the server has been broken for a moment, not at every blink of the network. */
export function Cut() {
  const linked = useSession(s => s.linked),
    [shown, setShown] = useState(false);
  useEffect(() => {
    if (linked) return setShown(false);
    const t = setTimeout(() => setShown(true), 4000);
    return () => clearTimeout(t);
  }, [linked]);
  return shown && <Strip>انقطع الاتصال بالسيرفر. تستطيع التصفح، وما تحفظه الآن ينتظر رجوع الاتصال.</Strip>;
}
/** An entry on its way to the server. A lost answer is said plainly, because the entry may have been recorded. */
export function Saving() {
  const saving = useSession(s => s.saving),
    [slow, setSlow] = useState(false),
    lost = !!saving?.lost;
  useEffect(() => {
    if (!saving) return setSlow(false);
    const t = setTimeout(() => setSlow(true), 500);
    return () => clearTimeout(t);
  }, [saving]);
  if (!saving) return null;
  if (!lost)
    return (
      <div className="no-print fixed inset-0 z-[70] cursor-wait">
        {slow && (
          <div className="absolute inset-x-4 bottom-5 flex justify-center">
            <div className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm text-white shadow-pop">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              جاري الحفظ...
            </div>
          </div>
        )}
      </div>
    );
  return (
    <div className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-plum-900/40 p-4 backdrop-blur-[2px]">
      <div role="alertdialog" aria-label="لم يصل تأكيد الحفظ" className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-pop">
        <div className="flex items-center gap-2.5 text-base font-semibold">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-plum-200 border-t-plum-800" />
          لم يصل تأكيد الحفظ
        </div>
        <p className="mt-2 text-sm leading-6 text-ink-2">
          الاتصال بالسيرفر ضعيف أو مقطوع. نعيد الإرسال لوحدنا، ولا تُسجّل العملية مرتين مهما تكررت المحاولة.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={saving.stop}>إيقاف المحاولة</Button>
          <Button variant="primary" onClick={saving.again}>
            حاول الآن
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The page, or word that it belongs to someone else's work. Whoever has no dashboard starts on the first page he has. */
export function Guard({ path, children }: { path: string; children: ReactNode }) {
  const role = roleOf(useDB()),
    first = firstFor(role);
  if (path === '/' && first && first !== '/') return <Navigate to={first} replace />;
  if (mayOpen(role, path)) return children;
  return (
    <div className="mx-auto mt-16 max-w-sm text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-plum-700 shadow-card">
        <Lock className="h-6 w-6" />
      </span>
      <div className="mt-4 text-base font-semibold">هذه الشاشة ليست ضمن دورك</div>
      <p className="mt-1 text-sm leading-6 text-ink-3">
        دورك الآن «{role?.name ?? 'غير محدد'}». إذا كنت تحتاجها في عملك، يفتحها لك مدير النظام من الصلاحيات.
      </p>
    </div>
  );
}
