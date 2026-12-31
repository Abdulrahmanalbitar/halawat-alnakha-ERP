import { Smartphone } from 'lucide-react';
import { install, useWay } from '../../lib/install';

/** Puts the app on the home screen, or says how. It is not there once that is done. */
export function Install() {
  const way = useWay();
  if (!way) return null;
  return (
    <div className="mb-2 flex items-center gap-3 rounded-2xl bg-plum-50 p-3.5">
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
    </div>
  );
}
