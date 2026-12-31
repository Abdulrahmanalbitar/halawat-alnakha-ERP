import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, Eye, EyeOff, KeyRound, MapPin, MessageCircle, Smartphone, Wallet } from 'lucide-react';
import type { Rep } from '../../data/types';
import { SERVER } from '../../data/remote';
import { useDB, useMay, useStore } from '../../data/store';
import { QR, SendText } from '../../components/common';
import { TabBar, Whose, useAppLink } from '../../components/my/Frame';
import { Arrived, partyInfo } from '../../components/visits';
import { Avatar, Badge, Button, Card, CardHeader, Empty, PageHeader, Progress, cn } from '../../components/ui';
import { arDays, arOrders } from '../../lib/ar';
import { TODAY, diffDays } from '../../lib/dates';
import { custody, dayFigures, dayOf } from '../../lib/day';
import { money0 } from '../../lib/format';
import { OWN_ONLY } from '../../lib/own';
import Day from '../my/Day';

/** The reps' app from the office: where each rep is in his day, his phone as he sees it now, and how the app gets onto it. */
export default function RepApp() {
  const db = useDB(),
    may = useMay(),
    nav = useNavigate(),
    sitAs = useStore(s => s.sitAs),
    [params] = useSearchParams(),
    asked = db.reps.find(r => r.id === params.get('open')),
    [sel, setSel] = useState(''),
    rep = db.reps.find(r => r.id === sel) ?? asked ?? db.reps[0];
  const open = (r: Rep, replace = false) => {
    sitAs({ role: OWN_ONLY, rep: r.id });
    nav('/my', { replace });
  };
  // A phone that has read the code goes straight into the app
  useEffect(() => {
    if (asked && !SERVER) open(asked, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <PageHeader
        crumbs={['التوزيع', 'المناديب']}
        title="تطبيق المندوب"
        sub="يفتحه المندوب على جواله: زيارات يومه، وطلبات عملائه، وما يحصّله منهم"
        actions={<Button onClick={() => nav('/distribution')}>المناديب</Button>}
      />
      {!rep ? (
        <Card>
          <Empty
            title="لا يوجد مناديب بعد"
            sub="أضف المندوب أولاً، ثم افتح تطبيقه من هنا"
            action={
              <Button op="repSave" variant="primary" onClick={() => nav('/distribution/plan?tab=targets')}>
                إضافة مندوب
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_auto_1fr] xl:grid-cols-[minmax(0,1fr)_330px]">
          <Card className="min-w-0">
            <CardHeader title="المناديب الآن" sub="اختر مندوباً ليظهر يومه على الجوال" />
            <div className="divide-y divide-line">
              {db.reps.map(r => (
                <div key={r.id} className="py-1 first:pt-0 last:pb-0">
                  <Line r={r} on={r.id === rep.id} onPick={() => setSel(r.id)} />
                </div>
              ))}
            </div>
          </Card>
          <div className="mx-auto flex w-[296px] flex-col gap-4 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:flex-col-reverse">
            {!SERVER && (
              <Button variant="primary" icon={<Smartphone className="h-4 w-4" />} onClick={() => open(rep)}>
                افتح التطبيق باسم {rep.name.split(' ')[0]}
              </Button>
            )}
            {SERVER && may('admin') && (
              <Button icon={<KeyRound className="h-4 w-4" />} onClick={() => nav(`/settings?tab=users&rep=${rep.id}`)}>
                حساب {rep.name.split(' ')[0]} في النظام
              </Button>
            )}
            <Phone rep={rep} />
          </div>
          <Start rep={rep} />
          <Card className="min-w-0">
            <CardHeader title="ماذا يرى المندوب، وماذا يصلك منه" />
            <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Point icon={<Eye />} title="عملاؤه وحده">
                عملاؤه وطلباتهم وحساباتهم ومتى تصلهم البضاعة، ومخزون الأصناف وعروضها.
              </Point>
              <Point icon={<EyeOff />} title="ما لا يظهر له">
                التكلفة والأرباح، وعملاء المناديب الآخرين ومبيعاتهم، والبنوك والرواتب.
              </Point>
              <Point icon={<Banknote />} title="النقد عهدة عليه">
                كل مبلغ يقبضه نقداً يُسجل عليه مع سند للعميل، ويبقى حتى تستلمه منه بسند.
              </Point>
              <Point icon={<MapPin />} title="الموقع مرة واحدة">
                يُحفظ موقعه عندما يضغط «وصلت» فقط. وإذا كان بعيداً عن المحل يظهر لك ذلك بجانب الزيارة.
              </Point>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

const Point = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <div className="flex gap-3">
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-plum-50 text-plum-700 [&>svg]:h-[18px] [&>svg]:w-[18px]">
      {icon}
    </span>
    <div className="min-w-0">
      <div className="text-sm font-semibold">{title}</div>
      <p className="mt-0.5 text-xs leading-5 text-ink-3">{children}</p>
    </div>
  </div>
);

/** One rep: how far his day has come, where he was last, and the money that he carries. */
function Line({ r, on, onPick }: { r: Rep; on: boolean; onPick: () => void }) {
  const db = useDB(),
    day = dayOf(db, r),
    fig = dayFigures(db, r.id),
    cash = custody(db, r.id),
    seen = day.over.filter(v => v.status === 'done').length,
    last = day.here ?? day.over.filter(v => v.status === 'done').at(-1),
    kept = cash.since ? diffDays(TODAY, cash.since) : 0;
  return (
    <button
      onClick={onPick}
      aria-pressed={on}
      className={cn(
        '-mx-2 flex w-[calc(100%+16px)] flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-2 py-3 text-right transition-colors',
        on ? 'bg-plum-50' : 'hover:bg-canvas/70',
      )}
    >
      <Avatar text={r.avatar} color={r.color} size={38} />
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate text-sm font-semibold">{r.name}</span>
        <span className="block truncate text-2xs text-ink-3">
          {day.here
            ? `عند ${partyInfo(db, day.here).name} الآن`
            : last
              ? `آخر زيارة: ${partyInfo(db, last).name}`
              : day.all
                ? 'لم يبدأ زياراته بعد'
                : 'لا زيارات له اليوم'}
        </span>
        {last?.arrived && (
          <span className="mt-1 block">
            <Arrived v={last} />
          </span>
        )}
      </span>
      <span className="w-24">
        <span className="flex justify-between text-2xs text-ink-3">
          الزيارات
          <b className="font-semibold tabular-nums text-ink">
            {seen}/{day.all}
          </b>
        </span>
        <Progress className="mt-1.5" height={5} value={day.all ? seen / day.all : 0} />
      </span>
      <span className="w-24">
        <span className="block text-2xs text-ink-3">طلبات اليوم</span>
        <span className="block text-sm font-semibold tabular-nums">{fig.orders ? money0(fig.ordered) : '—'}</span>
        {fig.orders > 0 && (
          <span className="block text-2xs text-ink-3">{fig.orders > 1 ? arOrders(fig.orders) : 'طلب واحد'}</span>
        )}
      </span>
      <span className="w-24">
        <span className="flex items-center gap-1 text-2xs text-ink-3">
          <Wallet className="h-3 w-3" />
          نقد معه
        </span>
        <span className="block text-sm font-semibold tabular-nums">{cash.sum ? money0(cash.sum) : '—'}</span>
        {kept > 1 && <Badge tone={kept > 3 ? 'warn' : 'neutral'}>منذ {arDays(kept)}</Badge>}
      </span>
    </button>
  );
}

/** His phone as it looks at this moment. It is only looked at: nothing can be pressed on it. */
function Phone({ rep }: { rep: Rep }) {
  return (
    <div className="rounded-[46px] bg-ink p-[9px] shadow-pop" role="img" aria-label={`جوال ${rep.name} الآن`}>
      <div className="relative h-[592px] overflow-hidden rounded-[37px] bg-canvas" inert>
        <div className="my-app absolute start-0 top-0 flex h-[789px] w-[371px] origin-top-right scale-75 flex-col">
          <div className="min-h-0 flex-1 overflow-hidden">
            <Whose.Provider value={rep}>
              <Day key={rep.id} />
            </Whose.Provider>
          </div>
          <TabBar path="/my" onAdd={() => {}} />
        </div>
      </div>
    </div>
  );
}

const Step = ({ n, title, children }: { n: number; title: string; children?: ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-plum-800 text-xs font-semibold text-white">
      {n}
    </span>
    <div className="min-w-0 pt-0.5">
      <div className="text-sm font-semibold">{title}</div>
      {children && <div className="mt-1 text-xs leading-5 text-ink-3">{children}</div>}
    </div>
  </li>
);
/** How the app gets onto a phone. In a company's books on one computer it cannot: they are on no other device. */
function Start({ rep }: { rep: Rep }) {
  const db = useDB(),
    may = useMay(),
    nav = useNavigate(),
    [send, setSend] = useState(false),
    first = rep.name.split(' ')[0],
    link = useAppLink(rep.id),
    // In the office network, before the system has its own address on the internet
    plain = !!link?.startsWith('http:');
  if (!SERVER && db.mode === 'company')
    return (
      <Card>
        <CardHeader title="على جوال المندوب" />
        <p className="text-sm leading-6 text-ink-2">
          بيانات شركتك محفوظة على هذا الجهاز وحده، فالتطبيق يفتح هنا للتجربة. ليعمل كل مندوب من جواله وتصلك زياراته وطلباته في
          لحظتها، يلزم أن يعمل النظام على سيرفر الشركة.
        </p>
      </Card>
    );
  return (
    <Card>
      <CardHeader title="على جوال المندوب" sub="لا يحتاج متجر تطبيقات، ويعمل على أندرويد وآيفون" />
      <div className="flex flex-wrap items-start gap-6">
        <ol className="min-w-0 flex-1 basis-72 space-y-4">
          {SERVER ? (
            <>
              <Step n={1} title={`حساب لـ${first} بدور مندوب`}>
                يُربط ببطاقته حتى يرى عملاءه هو فقط.
                {may('admin') && (
                  <Button size="sm" className="mt-2" onClick={() => nav(`/settings?tab=users&rep=${rep.id}`)}>
                    حسابات المستخدمين
                  </Button>
                )}
              </Step>
              <Step n={2} title="يفتح الرابط على جواله ويدخل">
                {link
                  ? `يوجّه الكاميرا إلى الرمز، أو ترسله له بالواتساب.${plain ? ' يعمل ما دام جواله على واي فاي الشركة.' : ''}`
                  : 'وصّل هذا الكمبيوتر بواي فاي الشركة، فيظهر هنا رمز يفتحه على جواله.'}
              </Step>
            </>
          ) : (
            <Step n={1} title={link ? 'افتح الكاميرا ووجّهها إلى الرمز' : 'افتح النظام على جوالك'}>
              {link ? `يفتح على جوالك تطبيق ${first}` : `من رابطه على الإنترنت، ثم ادخل هذه الصفحة وافتح تطبيق ${first}`}{' '}
              بالبيانات التجريبية. جرّب ما تشاء، لا يتأثر أحد.
            </Step>
          )}
          <Step n={SERVER ? 3 : 2} title="يثبّته على الشاشة الرئيسية">
            {plain
              ? 'عندما يعمل النظام على رابطه الآمن في الإنترنت. قبل ذلك يفتحه من المتصفح.'
              : 'من زر «المزيد» في أعلى التطبيق. بعدها يفتح بضغطة مثل أي تطبيق.'}
          </Step>
          {link && (
            <Button icon={<MessageCircle className="h-4 w-4 text-ok" />} onClick={() => setSend(true)}>
              أرسل الرابط
            </Button>
          )}
        </ol>
        {link && (
          <div className="shrink-0 rounded-2xl border border-line p-3">
            <QR text={link} size={132} />
          </div>
        )}
      </div>
      {send && (
        <SendText
          title="رابط تطبيق المندوب"
          sub={`إلى ${rep.name}`}
          text={`مرحباً ${first}، هذا رابط تطبيق المندوب في ${db.company.name}:\n${link}\n${plain ? 'افتحه من جوالك وهو على واي فاي الشركة.' : 'افتحه من جوالك ثم ثبّته على الشاشة الرئيسية من زر «المزيد».'}`}
          phone={rep.phone}
          onClose={() => setSend(false)}
        />
      )}
    </Card>
  );
}
