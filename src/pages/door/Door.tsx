import { useState } from 'react';
import { Hourglass, LogOut, RefreshCw, WifiOff } from 'lucide-react';
import { ask, Refused, useSession } from '../../data/remote';
import { reload } from '../../data/live';
import { useStore } from '../../data/store';
import { Button } from '../../components/ui';
import { Logo } from '../../components/brand';
import Import from '../import/Import';
import { Code, digits, SecondStep } from './SecondStep';
import { Form, Frame, HINT, Line, Note, Password, useSend } from './parts';

/** The password that was typed a moment ago, so that a person who has to change it does not type it again. */
let typed = '';
export const leave = async () => {
  try {
    await ask('logout', {});
  } finally {
    location.reload(); // nothing of the company stays in this window
  }
};

/** Everything that stands between a person and the books. The server says what is missing, one thing at a time. */
export default function Door() {
  const { need, linked, me } = useSession();
  if (!linked && !need) return <NoAnswer />;
  switch (need) {
    case 'setup':
      return <SetUp />;
    case 'login':
      return <Login />;
    case 'password':
      return <NewPassword />;
    case 'code':
      return (
        <Frame title="تأمين حسابك بالجوال" sub="حسابك يعتمد مبالغ، فيُطلب منه رمز من جوالك مع كلمة السر." foot={<Leave />}>
          <SecondStep onDone={() => void reload()} />
        </Frame>
      );
    case 'books':
      return me?.role === 'admin' ? <Books /> : <Waiting />;
    default:
      return <Opening />;
  }
}

const Leave = () => (
  <button className="inline-flex items-center gap-1.5 text-xs text-ink-3 hover:text-ink" onClick={leave}>
    <LogOut className="h-3.5 w-3.5" /> خروج
  </button>
);
const Opening = () => (
  <div className="flex min-h-screen items-center justify-center bg-canvas">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-plum-200 border-t-plum-800" />
  </div>
);

function NoAnswer() {
  const { busy, send } = useSend();
  return (
    <Frame title="لا يوجد اتصال بالسيرفر" sub="تأكد أن هذا الجهاز متصل بالإنترنت أو بشبكة الشركة. النظام يعيد المحاولة لوحده.">
      <div className="flex items-center gap-3 rounded-2xl bg-canvas p-4 text-sm text-ink-2">
        <WifiOff className="h-5 w-5 shrink-0 text-warn" />
        <span className="flex-1">بيانات الشركة محفوظة على السيرفر ولم تتأثر.</span>
        <Button disabled={busy} icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => send(reload)}>
          الآن
        </Button>
      </div>
    </Frame>
  );
}

function SetUp() {
  const { here } = useSession(),
    [x, setX] = useState({ code: '', name: '', login: '', password: '' }),
    { busy, error, send } = useSend(),
    text = (k: keyof typeof x) => ({
      value: x[k],
      onChange: (e: { target: { value: string } }) => setX({ ...x, [k]: e.target.value }),
    });
  return (
    <Frame title="أهلاً بك" sub="أنشئ حساب المدير. بعده تضيف بقية الموظفين من الإعدادات، وكل واحد يدخل باسمه.">
      <Form
        busy={busy}
        error={error}
        label="إنشاء الحساب والدخول"
        disabled={!x.name.trim() || !x.login.trim() || !x.password || (!here && !x.code.trim())}
        onSend={() =>
          send(async () => {
            await ask('setup', x);
            await reload();
          })
        }
      >
        {!here && (
          <Line
            label="رمز التشغيل"
            dir="ltr"
            autoCapitalize="none"
            autoComplete="off"
            placeholder="xxxx-xxxx-xxxx"
            hint="الذي اخترته عند التركيب، أو ظهر في شاشة السيرفر. به لا يسبقك أحد إلى حساب المدير"
            {...text('code')}
          />
        )}
        <Line label="اسمك" autoComplete="name" autoFocus={here} {...text('name')} />
        <Line
          label="اسم الدخول"
          dir="ltr"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          hint="بالإنجليزي وبدون مسافات، أو بريدك"
          {...text('login')}
        />
        <Password label="كلمة السر" autoComplete="new-password" hint={HINT} {...text('password')} />
      </Form>
    </Frame>
  );
}

function Login() {
  const was = useSession(s => s.me),
    open = useStore(s => s.loaded),
    [login, setLogin] = useState(was?.login ?? ''),
    [password, setPassword] = useState(''),
    [stay, setStay] = useState(false),
    [code, setCode] = useState<string>(),
    { busy, error, send, setError } = useSend();
  const enter = () =>
    send(async () => {
      try {
        await ask('login', { login, password, stay, ...(code !== undefined && { code: digits(code) }) });
      } catch (e) {
        if (!(e instanceof Refused) || e.need !== 'code') throw e;
        setCode('');
        return;
      }
      typed = password;
      await reload();
    });
  if (code !== undefined)
    return (
      <Frame title="الخطوة الثانية" sub="اكتب الرمز الظاهر الآن في تطبيق المصادقة على جوالك.">
        <Form busy={busy} error={error} label="دخول" disabled={digits(code).length < 6} onSend={enter}>
          <Code value={code} onChange={setCode} />
          <p className="text-xs leading-5 text-ink-3">الجوال ليس معك؟ اكتب أحد الرموز الاحتياطية التي حفظتها عند التفعيل.</p>
          <button
            type="button"
            className="text-xs font-medium text-plum-700"
            onClick={() => {
              setCode(undefined);
              setError('');
            }}
          >
            الرجوع لكلمة السر
          </button>
        </Form>
      </Frame>
    );
  return (
    <Frame
      title={open ? 'ادخل من جديد' : 'تسجيل الدخول'}
      sub={open ? 'انتهت الجلسة لحماية بيانات الشركة. ما كنت تكتبه باقٍ في مكانه.' : undefined}
    >
      <Form busy={busy} error={error} label="دخول" disabled={!login.trim() || !password} onSend={enter}>
        <Line
          label="اسم الدخول"
          dir="ltr"
          autoFocus={!login}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={login}
          onChange={e => setLogin(e.target.value)}
        />
        <Password
          label="كلمة السر"
          autoFocus={!!login}
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink-2">
          <input
            type="checkbox"
            className="mt-0.5 h-[18px] w-[18px] accent-[#3F1337]"
            checked={stay}
            onChange={e => setStay(e.target.checked)}
          />
          <span>
            هذا جهازي الخاص
            <span className="block text-2xs leading-4 text-ink-3">يبقى الدخول عليه 30 يوماً. على جهاز مشترك اتركه فارغاً.</span>
          </span>
        </label>
      </Form>
      <p className="mt-5 text-center text-xs text-ink-3">نسيت كلمة السر؟ يعطيك مدير النظام كلمة جديدة من صفحة المستخدمين.</p>
    </Frame>
  );
}

function NewPassword() {
  const { me } = useSession(),
    [old, setOld] = useState(typed),
    [given] = useState(!!typed),
    [password, setPassword] = useState(''),
    { busy, error, send } = useSend();
  return (
    <Frame title={`أهلاً ${me?.name.split(' ')[0] ?? ''}`} sub="اختر كلمة سر لا يعرفها غيرك، ولا حتى المدير." foot={<Leave />}>
      <Form
        busy={busy}
        error={error}
        label="حفظ والدخول"
        disabled={!old || !password}
        onSend={() =>
          send(async () => {
            await ask('me/password', { old, password });
            typed = '';
            await reload();
          })
        }
      >
        {!given && (
          <Password
            label="الكلمة التي أعطاك إياها المدير"
            autoComplete="current-password"
            value={old}
            onChange={e => setOld(e.target.value)}
          />
        )}
        <Password
          label="كلمة السر الجديدة"
          autoComplete="new-password"
          hint={HINT}
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
        <Note>كل عملية في النظام تُسجّل باسم صاحبها ووقتها، فلا تعطِ كلمة السر لأحد.</Note>
      </Form>
    </Frame>
  );
}

/** The system has a manager and no books yet. */
function Books() {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex h-16 items-center justify-between border-b border-line bg-white px-4 sm:px-8">
        <Logo />
        <Leave />
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-8">
        <Import alone />
      </main>
    </div>
  );
}
const Waiting = () => (
  <Frame title="النظام ينتظر المدير" sub="حسابك جاهز. تفتح الشاشات لوحدها عندما يبدأ المدير دفاتر الشركة." foot={<Leave />}>
    <div className="flex items-center gap-3 rounded-2xl bg-canvas p-4 text-sm text-ink-2">
      <Hourglass className="h-5 w-5 shrink-0 text-gold-600" />
      لا حاجة لتحديث الصفحة.
    </div>
  </Frame>
);
