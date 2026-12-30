import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useDB } from '../../data/store';
import { AIBadge, Button, cn } from '../../components/ui';
import { alerts } from '../../lib/alerts';
import { arCount } from '../../lib/ar';

const BAR = { bad: 'bg-bad', warn: 'bg-warn', ai: 'bg-ai', info: 'bg-info' } as const;
/** The day's brief for a real company: what needs a person now, worked out from its own records. */
export function Attention() {
  const list = alerts(useDB()),
    nav = useNavigate();
  return (
    <div className="rounded-2xl bg-ai-bg p-4">
      <div className="flex items-center justify-between">
        <AIBadge>موجز اليوم</AIBadge>
        <span className="text-2xs text-ink-3">من بيانات الشركة الآن</span>
      </div>
      <div className="mt-2.5 text-[17px] font-semibold leading-7">
        {list.length
          ? `${arCount(list.length, ['أمر واحد يحتاج', 'أمران يحتاجان', 'أمور تحتاج', 'أمراً يحتاج'])} انتباهك اليوم.`
          : 'لا يوجد ما يحتاج انتباهك الآن.'}
      </div>
      {!list.length && (
        <div className="mt-3 flex items-center gap-2 rounded-2xl bg-white p-3.5 text-sm text-ok">
          <CheckCircle2 className="h-4 w-4" />
          الصلاحيات والتحصيل والمتابعات كلها في موعدها
        </div>
      )}
      <div className="mt-3 space-y-2">
        {list.slice(0, 6).map(a => (
          <div key={a.key} className="flex gap-3 rounded-2xl border border-ai/15 bg-white p-3.5">
            <span className={cn('w-1 shrink-0 rounded-full', BAR[a.tone])} />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold leading-5">{a.text}</div>
              <div className="mt-0.5 text-xs leading-5 text-ink-3">{a.sub}</div>
              <Button size="sm" className="mt-2" icon={<ArrowLeft className="h-3.5 w-3.5" />} onClick={() => nav(a.to)}>
                {a.cta}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <button onClick={() => nav('/assistant')} className="mt-3 w-full text-center text-xs font-medium text-ai">
        اسأل المساعد عن أي رقم
      </button>
    </div>
  );
}
