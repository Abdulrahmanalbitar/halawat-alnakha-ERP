import { Lock, ShieldCheck } from 'lucide-react';
import { SERVER } from '../../data/remote';
import { useDB } from '../../data/store';
import { Badge, Card, CardHeader, cn } from '../../components/ui';

/** What only the manager is told about the server: whether the second step is forced, and whether copies go outside by themselves. */
interface Safe {
  forced: boolean;
  outside: boolean;
}
/** `true` works everywhere, `server` works where the company's server keeps the books, `later` is still to come. */
const LIST: [title: string, sub: string, on: true | 'server' | 'later' | keyof Safe][] = [
  ['سجل تدقيق لكل عملية', 'كل إضافة وتعديل باسم صاحبها ووقتها', true],
  ['لا حذف للقيود والسندات', 'التصحيح بقيد عكسي فقط', true],
  ['حسابات الذمم والمخزون مقفلة على القيد اليدوي', 'تتحرك من الفواتير والسندات والاستلام فقط', true],
  ['تطبيق صلاحيات الأدوار', 'كل موظف يصله ما يخصه فقط، والباقي لا يخرج من السيرفر أصلاً', 'server'],
  ['قفل الحساب بعد 5 محاولات', '15 دقيقة، وتطول كلما تكررت. يراه المدير ويفتحه', 'server'],
  ['التحقق بخطوتين', 'رمز من الجوال مع كلمة السر، إلزامي لمن يعتمد المبالغ إذا اختار المدير', 'forced'],
  ['كلمات السر لا يقرؤها أحد', 'تُحفظ مشفرة باتجاه واحد، ولا يعرفها حتى المدير', 'server'],
  ['سجل عمليات مختوم', 'كل عملية مربوطة بما قبلها، فأي تغيير من خارج النظام ينكشف', 'server'],
  ['نسخة احتياطية كل ليلة', 'تُفتح وتُفحص قبل اعتمادها', 'server'],
  ['نسخة خارج السيرفر', 'مشفرة وفي مكان ثانٍ، لو ضاع السيرفر نفسه', 'outside'],
  ['فصل المهام', 'من ينشئ سند الصرف لا يعتمده', 'later'],
];

/** The rules that keep the company's books safe, and honestly which of them are at work here. */
export function Rules({ safe }: { safe?: Safe }) {
  const own = useDB().mode === 'company',
    say = (on: (typeof LIST)[number][2]): [text: string, good: boolean] => {
      if (on === true || (on === 'server' && SERVER)) return ['يعمل الآن', true];
      if (on === 'later') return ['لاحقاً', false];
      if (!SERVER || !safe || on === 'server') return ['مع السيرفر', false];
      if (on === 'forced') return [safe.forced ? 'إلزامي' : 'اختياري', true];
      return safe.outside ? ['يعمل الآن', true] : ['باليد كل أسبوع', false];
    },
    rows = LIST.filter(([, , on]) => !SERVER || safe || (on !== 'forced' && on !== 'outside')).map(
      ([title, sub, on]) => [title, sub, ...say(on)] as const,
    );
  return (
    <Card>
      <CardHeader
        title="ضوابط الأمان"
        sub={
          SERVER
            ? 'بيانات الشركة على سيرفرها، ولا يصل إليها إلا من له حساب'
            : own
              ? 'النظام يعمل على هذا الجهاز بدون تسجيل دخول، فلا تفتحه على جهاز يستخدمه غيرك. باقي الضوابط تعمل مع سيرفر الشركة'
              : 'هذه نسخة عرض بدون تسجيل دخول، وباقي الضوابط تعمل مع سيرفر الشركة'
        }
        icon={<ShieldCheck className="h-4 w-4" />}
      />
      <div className="divide-y divide-line">
        {rows.map(([title, sub, text, good]) => (
          <div key={title} className="flex items-center gap-3 py-3">
            <span
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                good ? 'bg-ok-bg text-ok' : 'bg-gold-50 text-gold-700',
              )}
            >
              <Lock className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{title}</div>
              <div className="text-xs text-ink-3">{sub}</div>
            </div>
            <Badge tone={good ? 'ok' : 'gold'}>{text}</Badge>
          </div>
        ))}
      </div>
    </Card>
  );
}
