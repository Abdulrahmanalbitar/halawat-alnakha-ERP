import { useContext, useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { install, useWay } from '../../lib/install';
import { read, write } from '../../lib/local';
import { cn } from '../ui';
import { Whose } from './Frame';

/** Puts the app on the home screen, or says how. It is not there once that is done. */
export function Install({ onLater, className }: { onLater?: () => void; className?: string }) {
  const way = useWay();
  if (!way) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-3 rounded-2xl bg-plum-50 p-3.5', className)}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-plum-800">
        <Smartphone className="h-[22px] w-[22px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold">ثبّت التطبيق على جوالك</div>
        <div className="text-[13px] leading-5 text-ink-2">
          {way === 'offer'
            ? 'يظهر بين تطبيقاتك ويفتح على شاشة كاملة'
            : way === 'share'
              ? 'اضغط زر المشاركة في المتصفح، ثم «إضافة إلى الشاشة الرئيسية»'
              : 'من قائمة المتصفح ⋮ اختر «إضافة إلى الشاشة الرئيسية»'}
        </div>
      </div>
      {way === 'offer' && (
        <button onClick={install} className="h-10 shrink-0 rounded-full bg-plum-800 px-4 text-sm font-semibold text-white">
          تثبيت
        </button>
      )}
      {onLater && (
        <button
          aria-label="ليس الآن"
          onClick={onLater}
          className="-me-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-3 active:bg-plum-100"
        >
          <X className="h-5 w-5" />
        </button>
      )}
    </div>
  );
}
const LATER = 'hn-erp-install-later';
/** The same, once, on the first page of the app. After "not now" it stays in the menu only. */
export function InstallOnce() {
  const [later, setLater] = useState(() => !!read(LATER)),
    looking = useContext(Whose);
  if (later || looking) return null;
  return (
    <Install
      className="mt-3 border border-plum-100"
      onLater={() => {
        write(LATER, '1');
        setLater(true);
      }}
    />
  );
}
