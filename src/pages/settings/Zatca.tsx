import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, CircleAlert, ExternalLink, FlaskConical, Link2, Play, RefreshCw, ShieldCheck } from 'lucide-react';
import { SERVER } from '../../data/remote';
import { useAct, useDB } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  KV,
  Modal,
  PageLink,
  Progress,
  Stat,
  cn,
  type Tone,
} from '../../components/ui';
import { arCustomers } from '../../lib/ar';
import { WALK_IN } from '../../lib/customers';
import { TODAY, daysFromToday, fmtDate } from '../../lib/dates';
import { buyerGaps, companyGaps, taxDoc, isNote, unanswered } from '../../lib/einvoice/paper';
import { num } from '../../lib/format';
import { normalizeDigits } from '../../lib/num';
import { customerMap } from '../../lib/selectors';
import { kindFor } from '../../lib/zatca';
import { Password, Wrong } from '../door/parts';
import { zatcaOf } from '../sales/shared';
import { CompanyForm } from './CompanyCard';
import { tell, useAsk } from './useAsk';

interface About {
  made: string;
  ends: string;
  usable: boolean;
}
interface Tried {
  id: string;
  state: 'fine' | 'remark' | 'rejected' | 'missing';
  text: string;
}
/** How the link stands, as the server tells the manager. */
export interface LinkState {
  link?: About;
  trial?: About;
  tried?: { at: string; list: Tried[] };
  step?: { what: string; done: number; of: number };
  failed?: string;
  /** To which of the two links the step or the failure belongs. */
  asked?: 'simulation' | 'production';
  waiting: number;
  cleared: number;
  reported: number;
  last?: { at: string; status: number };
  trouble?: string;
  /** The books came here from another machine, which may have issued papers that they do not have. */
  moved?: boolean;
}
const PORTAL = 'https://fatoora.zatca.gov.sa/',
  SAID: Record<Tried['state'], { label: string; tone: Tone }> = {
    fine: { label: 'مقبولة', tone: 'ok' },
    remark: { label: 'مقبولة مع تنبيه', tone: 'warn' },
    rejected: { label: 'مرفوضة', tone: 'bad' },
    missing: { label: 'لم تُرسل', tone: 'warn' },
  };
const moment = (at: string) => `${fmtDate(at.slice(0, 10))} ${at.slice(11, 16)}`;

/** The tax authority: from the company's own data to the day on which every invoice goes there by itself. */
export function Zatca() {
  const db = useDB();
  if (db.mode === 'demo') return <Played />;
  return SERVER ? <Real /> : <Alone />;
}

/** The books of one device cannot issue tax invoices, and this says why. */
function Alone() {
  return (
    <Card className="max-w-2xl">
      <CardHeader title="الفواتير الضريبية" sub="تصدر من سيرفر الشركة" icon={<ShieldCheck className="h-4 w-4" />} />
      <p className="text-sm leading-7 text-ink-2">
        النظام على هذا الجهاز وحده، والفواتير هنا نسخ داخلية. الفاتورة الضريبية والربط مع زاتكا يحتاجان سيرفر الشركة: عليه يُحفظ
        مفتاح التوقيع، ومنه تُرسل كل فاتورة، وعنده تبقى محفوظة. عندما يُركّب السيرفر تظهر هنا خطوات الربط.
      </p>
    </Card>
  );
}

function Real() {
  const db = useDB(),
    { data, error, again } = useAsk<LinkState>('zatca'),
    busy = !!data?.step;
  // While the server is at it, the bar moves; otherwise each change of the books may have changed something here
  useEffect(() => {
    if (!busy) return void again();
    const t = setInterval(again, 700);
    return () => clearInterval(t);
  }, [busy, again, db]);
  if (!data) return <div className="py-16 text-center text-sm text-ink-3">{error || 'جاري القراءة من السيرفر...'}</div>;
  return <Link state={data} again={again} />;
}

/** The sample company shows a link that has been at work for a while. */
function Played() {
  const db = useDB(),
    count = (s: string) => [...db.invoices, ...db.creditNotes].filter(d => d.zatca.status === s).length,
    last = db.invoices.at(-1);
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-info-bg px-4 py-3 text-sm leading-6 text-info">
        هذه محاكاة لنظام مربوط. في بيانات شركتك تظهر هنا خطوات الربط الحقيقي مع زاتكا: بيانات الشركة، ثم رمز من بوابة فاتورة، ثم
        تجربة على نسخ من آخر الفواتير، ثم التشغيل.
      </div>
      <Working
        since={db.invoices[0]?.date}
        state={{
          link: {
            made: `${db.invoices[0]?.date}T09:00`,
            ends: `${Number(TODAY.slice(0, 4)) + 4}${TODAY.slice(4)}`,
            usable: true,
          },
          waiting: count('pending'),
          cleared: count('cleared'),
          reported: count('reported'),
          last: last && { at: `${last.date}T${last.time}`, status: 200 },
        }}
      />
    </div>
  );
}

/** The link at work: what went out, what waits, and what has to be put right. */
function Working({ state, since, children }: { state: LinkState; since?: string; children?: ReactNode }) {
  const db = useDB(),
    cm = customerMap(db),
    // One that has just been written gets its answer within seconds, so it is no matter for anybody yet
    open = [...db.invoices, ...db.creditNotes].filter(
      d => d.zatca.status === 'rejected' || (d.zatca.status === 'pending' && (db.mode === 'demo' || unanswered(d.zatca))),
    ),
    refused = open.filter(d => d.zatca.status === 'rejected'),
    { link, last } = state;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        {state.trouble && (
          <div role="alert" className="flex items-start gap-3 rounded-2xl bg-bad-bg p-4 text-sm leading-6 text-bad">
            <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" />
            {state.trouble}
          </div>
        )}
        <Card>
          <CardHeader
            title="الفواتير مربوطة مع زاتكا"
            sub={since && `منذ ${fmtDate(since)}`}
            icon={<ShieldCheck className="h-4 w-4" />}
            actions={
              <Badge tone={state.trouble ? 'bad' : 'ok'} dot>
                {state.trouble ? 'الإرسال متوقف' : 'يعمل'}
              </Badge>
            }
          />
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Stat label="اعتُمدت" value={num(state.cleared)} />
            <Stat label="أُبلغت" value={num(state.reported)} />
            <Stat label="بانتظار الإرسال" value={num(state.waiting)} />
            <Stat label="مرفوضة" value={num(refused.length)} />
          </div>
          <p className="mt-4 text-xs leading-6 text-ink-3">
            فاتورة الشركة تعتمدها زاتكا قبل أن يستلمها العميل، والفاتورة المبسطة تُطبع فوراً ويصل بلاغها خلال لحظات. إذا انقطع
            الإنترنت تبقى الفواتير محفوظة وتُرسل وحدها عند عودته.
          </p>
        </Card>
        {open.length > 0 && (
          <Card pad={false} className="overflow-hidden">
            <div className="px-5 pt-4">
              <CardHeader title="تحتاج متابعة" sub="المرفوضة تُصحّح وتُرسل من صفحتها" />
            </div>
            <div className="divide-y divide-line">
              {[...refused, ...open.filter(d => d.zatca.status === 'pending')].slice(0, 30).map(d => (
                <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm">
                  <PageLink
                    to={isNote(d) ? `/sales/returns/${d.id}` : `/sales/invoices/${d.id}`}
                    className="num"
                    look="font-semibold text-plum-700 hover:underline"
                  >
                    {d.id}
                  </PageLink>
                  <span>{cm.get(d.customerId)?.name}</span>
                  <Badge tone={zatcaOf(d).tone} dot>
                    {zatcaOf(d).label}
                  </Badge>
                  {d.zatca.error && <span className="line-clamp-2 w-full text-xs leading-5 text-ink-3">{d.zatca.error}</span>}
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
      <Card>
        <CardHeader title="شهادة هذا السيرفر" icon={<Link2 className="h-4 w-4" />} />
        <div className="divide-y divide-line">
          {link && <KV k="صدرت" v={moment(link.made)} />}
          {link && (
            <KV
              k="تنتهي"
              v={<span className={cn(daysFromToday(link.ends) < 60 && 'font-semibold text-warn')}>{fmtDate(link.ends)}</span>}
            />
          )}
          <KV k="آخر اتصال" v={last ? `${moment(last.at)}${last.status ? '' : '، بدون رد'}` : 'لا يوجد بعد'} />
        </div>
        {children}
      </Card>
    </div>
  );
}

/** One step on the way, with its number, or a tick once it is done. */
function StepCard({
  n,
  title,
  sub,
  done,
  off,
  children,
}: {
  n: number;
  title: string;
  sub: ReactNode;
  done?: boolean;
  /** An earlier one comes first. */
  off?: boolean;
  children?: ReactNode;
}) {
  return (
    <Card className={cn('flex gap-4', off && 'opacity-60')}>
      <span
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold',
          done ? 'bg-ok-bg text-ok' : off ? 'bg-canvas text-ink-3' : 'bg-plum-800 text-white',
        )}
      >
        {done ? <CheckCircle2 className="h-5 w-5" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{title}</div>
        <div className="mt-0.5 text-sm leading-6 text-ink-2">{sub}</div>
        {children}
      </div>
    </Card>
  );
}

function Link({ state, again }: { state: LinkState; again: () => Promise<void> }) {
  const db = useDB(),
    act = useAct(),
    nav = useNavigate(),
    { zatca } = db,
    [ask, setAsk] = useState<'trial' | 'real' | 'start' | 'phase1' | 'company'>(),
    gaps = companyGaps(db.company),
    firms = db.customers.filter(c => c.id !== WALK_IN && kindFor(c) === 'standard'),
    unready = firms.filter(c => buyerGaps(c).length),
    ready = !gaps.length && !state.step,
    dialogs = (
      <>
        {ask === 'company' && <CompanyForm onClose={() => setAsk(undefined)} />}
        {(ask === 'trial' || ask === 'real') && (
          <CodeModal
            trial={ask === 'trial'}
            moved={state.moved}
            group={db.company.vatNo[10] === '1'}
            onClose={() => setAsk(undefined)}
            again={again}
          />
        )}
        {ask === 'start' && <StartModal onClose={() => setAsk(undefined)} again={again} />}
        {ask === 'phase1' && (
          <Modal
            open
            onClose={() => setAsk(undefined)}
            title="إصدار فواتير ضريبية بدون ربط؟"
            width={460}
            footer={
              <>
                <Button onClick={() => setAsk(undefined)}>إلغاء</Button>
                <Button
                  variant="primary"
                  onClick={async () => (await act('zatcaStart', { stage: 'phase1' })).ok && setAsk(undefined)}
                >
                  ابدأ الإصدار
                </Button>
              </>
            }
          >
            <p className="text-sm leading-7 text-ink-2">
              من هذه اللحظة تصدر فواتير هذا النظام بعنوان «فاتورة ضريبية» ورمز QR، وهي الفواتير الرسمية لشركتك. لا تصدر الفاتورة
              نفسها من برنامج آخر، ولا تُحذف فاتورة صدرت.
            </p>
          </Modal>
        )}
      </>
    ),
    /** What the manager is waiting for, or why it came to nothing, at the step that he pressed. */
    news = (env: LinkState['asked']) =>
      state.asked !== env ? null : state.step ? (
        <Running step={state.step} />
      ) : state.failed ? (
        <div className="mt-3 whitespace-pre-line">
          <Wrong>{state.failed}</Wrong>
        </div>
      ) : null;
  if (zatca?.stage === 'linked')
    return (
      <>
        <Working state={state} since={zatca.since.slice(0, 10)}>
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-xs leading-6 text-ink-3">
              الشهادة صالحة خمس سنوات. قبل انتهائها، أو إذا نُقل النظام إلى سيرفر آخر، اربط من جديد برمز من بوابة فاتورة. أرقام
              الفواتير تكمل كما هي.
            </p>
            <Button
              size="sm"
              className="mt-2"
              variant={state.trouble || !state.link?.usable ? 'primary' : 'outline'}
              disabled={!!state.step}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => setAsk('real')}
            >
              اربط من جديد
            </Button>
            {news('production')}
          </div>
        </Working>
        {dialogs}
      </>
    );
  const usable = !!state.link?.usable,
    tried = state.tried?.list ?? [],
    bad = tried.filter(t => t.state === 'rejected' || t.state === 'missing').length;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="space-y-3">
        <StepCard
          n={1}
          done={!gaps.length}
          title="بيانات الشركة"
          sub={gaps.length ? `ناقص: ${gaps.join('، ')}` : 'مكتملة: الاسم والرقم الضريبي والسجل والعنوان الوطني'}
        >
          {gaps.length > 0 && (
            <Button size="sm" variant="primary" className="mt-3" onClick={() => setAsk('company')}>
              أكمل البيانات
            </Button>
          )}
        </StepCard>
        <StepCard
          n={2}
          done={!unready.length}
          title="عناوين العملاء أصحاب الرقم الضريبي"
          sub={
            unready.length
              ? `${arCustomers(unready.length)} بدون عنوان وطني كامل. لا تصدر لهم فاتورة ضريبية حتى يكتمل، ويمكنك إكماله لاحقاً`
              : firms.length
                ? 'مكتملة'
                : 'لا يوجد عميل برقم ضريبي بعد'
          }
        >
          {unready.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {unready.slice(0, 6).map(c => (
                <button
                  key={c.id}
                  onClick={() => nav(`/customers/${c.id}`)}
                  className="rounded-full border border-line-2 bg-white px-3 py-1 text-xs text-ink-2 hover:bg-canvas"
                >
                  {c.name}
                </button>
              ))}
              {unready.length > 6 && <span className="py-1 text-xs text-ink-3">و{num(unready.length - 6)} غيرهم</span>}
            </div>
          )}
        </StepCard>
        <StepCard
          n={3}
          done={!!state.trial?.usable && !!state.tried && !bad}
          off={!!gaps.length}
          title="تجربة قبل البدء"
          sub="يرسل السيرفر نسخاً من آخر فواتيرك إلى بيئة المحاكاة في زاتكا ويعرض ردّها. لا أثر لذلك على دفاترك ولا على ضريبتك."
        >
          <div className="mt-3 flex flex-wrap gap-2">
            {state.trial?.usable ? (
              <Button
                size="sm"
                variant={bad ? 'primary' : 'outline'}
                disabled={!ready}
                icon={<FlaskConical className="h-3.5 w-3.5" />}
                onClick={async () => {
                  await tell('zatca/try', {});
                  await again();
                }}
              >
                {state.tried ? 'جرّب مرة ثانية' : 'جرّب آخر الفواتير'}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={!ready}
                icon={<FlaskConical className="h-3.5 w-3.5" />}
                onClick={() => setAsk('trial')}
              >
                أدخل رمز التجربة
              </Button>
            )}
          </div>
          {news('simulation')}
          {state.tried && <Results at={state.tried.at} list={tried} />}
        </StepCard>
        <StepCard
          n={4}
          done={usable}
          off={!!gaps.length}
          title="الربط مع زاتكا"
          sub={
            usable
              ? `السيرفر عنده شهادة من زاتكا حتى ${fmtDate(state.link!.ends)}`
              : 'رمز من بوابة فاتورة بحساب الشركة، وبه تعطي زاتكا هذا السيرفر شهادته'
          }
        >
          {!usable && (
            <Button
              size="sm"
              className="mt-3"
              variant={state.trial?.usable ? 'primary' : 'outline'}
              disabled={!ready}
              icon={<Link2 className="h-3.5 w-3.5" />}
              onClick={() => setAsk('real')}
            >
              أدخل رمز الربط
            </Button>
          )}
          {news('production')}
        </StepCard>
        <StepCard
          n={5}
          off={!usable}
          title="بدء الإرسال"
          sub="من هذه اللحظة كل فاتورة وإشعار دائن من هذا النظام يصل إلى زاتكا، ولا يُوقف ذلك بعدها."
        >
          <Button
            size="sm"
            variant="primary"
            className="mt-3"
            disabled={!usable || !ready}
            icon={<Play className="h-3.5 w-3.5" />}
            onClick={() => setAsk('start')}
          >
            ابدأ الإرسال
          </Button>
        </StepCard>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader
            title="الوضع الآن"
            icon={<ShieldCheck className="h-4 w-4" />}
            actions={<Badge tone={zatca ? 'info' : 'neutral'}>{zatca ? 'فواتير ضريبية بدون ربط' : 'نسخ داخلية'}</Badge>}
          />
          {zatca ? (
            <>
              <p className="text-sm leading-6 text-ink-2">
                تصدر الفواتير من هذا النظام بعنوانها الضريبي ورمز QR منذ {fmtDate(zatca.since.slice(0, 10))}، ولا تُرسل إلى زاتكا
                حتى تكمل الربط.
              </p>
              <Button size="sm" className="mt-3" op="zatcaStop" onClick={() => act('zatcaStop', {})}>
                رجوع إلى النسخ الداخلية
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm leading-6 text-ink-2">
                فواتير هذا النظام للاستخدام الداخلي. الفاتورة الرسمية للعميل تصدر من برنامجكم الحالي حتى يبدأ الإرسال من هنا.
              </p>
              <div className="mt-3 border-t border-line pt-3">
                <div className="text-sm font-medium">لم يصل دور شركتكم في الربط؟</div>
                <p className="mt-0.5 text-xs leading-5 text-ink-3">
                  يمكن أن تصدر الفواتير الضريبية من هنا برمز QR بدون إرسال، إلى أن تحدد زاتكا موعدكم.
                </p>
                <Button size="sm" className="mt-2" disabled={!!gaps.length} onClick={() => setAsk('phase1')}>
                  إصدار بدون ربط
                </Button>
              </div>
            </>
          )}
        </Card>
        <Card>
          <CardHeader title="متى يصبح الربط إلزامياً؟" />
          <p className="text-sm leading-6 text-ink-2">
            تحدد زاتكا لكل شركة موعدها حسب إيراداتها الخاضعة للضريبة، وتبلغها به قبل ستة أشهر على الأقل. من زادت إيراداته عن
            187,500 ريال في سنة من 2022 إلى 2025 فموعده 1 فبراير 2027.
          </p>
        </Card>
      </div>
      {dialogs}
    </div>
  );
}

const Running = ({ step }: { step: NonNullable<LinkState['step']> }) => (
  <div className="mt-3 rounded-xl border border-line p-3.5">
    <div role="status" className="mb-2 flex items-center justify-between text-sm">
      <span className="font-medium">{step.what}...</span>
      <span className="text-xs text-ink-3">
        {num(step.done)} من {num(step.of)}
      </span>
    </div>
    <Progress value={step.of ? step.done / step.of : 0} />
    <p className="mt-2 text-2xs text-ink-3">ردّ زاتكا يأخذ أحياناً نصف دقيقة لكل خطوة</p>
  </div>
);

/** What the authority said about the copies of the last papers. */
function Results({ at, list }: { at: string; list: Tried[] }) {
  const db = useDB(),
    cm = customerMap(db),
    good = list.filter(t => t.state === 'fine' || t.state === 'remark').length;
  if (!list.length) return <p className="mt-3 text-xs text-ink-3">لا توجد فواتير بعد لتجربتها. الشهادة التجريبية جاهزة.</p>;
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-line">
      <div className="flex justify-between bg-canvas px-3 py-2 text-xs">
        <b>
          قبلت زاتكا {num(good)} من {num(list.length)}
        </b>
        <span className="text-ink-3">{moment(at)}</span>
      </div>
      <div className="divide-y divide-line">
        {list.map(t => {
          const d = taxDoc(db, t.id);
          return (
            <div key={t.id} className="px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="num font-semibold">{t.id}</span>
                {d && (
                  <PageLink
                    to={`/customers/${d.customerId}${t.state === 'missing' ? '?edit=1' : ''}`}
                    className="text-xs"
                    look="text-ink-2 underline decoration-line-2 underline-offset-2 hover:text-ink"
                  >
                    {cm.get(d.customerId)?.name}
                  </PageLink>
                )}
                <Badge className="ms-auto" tone={SAID[t.state].tone}>
                  {SAID[t.state].label}
                </Badge>
              </div>
              {t.text && <div className="mt-1 whitespace-pre-line break-words text-xs leading-5 text-ink-2">{t.text}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Asks for the code from the company's page on the Fatoora portal, and says where it is found. */
function CodeModal({
  trial,
  moved,
  group,
  onClose,
  again,
}: {
  trial: boolean;
  moved?: boolean;
  /** The tax number belongs to a group of companies. */
  group: boolean;
  onClose: () => void;
  again: () => Promise<void>;
}) {
  const db = useDB(),
    [code, setCode] = useState(''),
    [member, setMember] = useState(''),
    [invoice, setInvoice] = useState(db.invoices.findLast(i => !i.opening)?.id ?? ''),
    [note, setNote] = useState(db.creditNotes.at(-1)?.id ?? ''),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false);
  const digits = (s: string, n: number) => normalizeDigits(s).replace(/\D/g, '').slice(0, n),
    lost = moved && !trial;
  return (
    <Modal
      open
      onClose={onClose}
      title={trial ? 'رمز التجربة' : 'رمز الربط'}
      sub={trial ? 'من بوابة محاكاة فاتورة' : 'من بوابة فاتورة'}
      width={500}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={busy || code.length !== 6 || !password || (group && member.length !== 10)}
            onClick={async () => {
              setBusy(true);
              const r = await tell('zatca/link', { trial, code, password, member, ...(lost ? { invoice, note } : {}) });
              setBusy(false);
              if (!r) return;
              onClose();
              await again();
            }}
          >
            {trial ? 'ابدأ التجربة' : 'اربط'}
          </Button>
        </>
      }
    >
      <ol className="list-decimal space-y-1.5 ps-5 text-sm leading-6 text-ink-2">
        <li>
          افتح{' '}
          <a href={PORTAL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-plum-700 underline">
            بوابة فاتورة
            <ExternalLink className="h-3 w-3" />
          </a>{' '}
          وادخل بحساب الشركة في زاتكا.
        </li>
        {trial && (
          <li>
            اضغط <b dir="ltr">FATOORA Portal Simulation</b> أعلى الصفحة ووافق على الشروط.
          </li>
        )}
        <li>
          اختر إضافة جهاز جديد <b dir="ltr">Onboard New Solution Unit/Device</b> واطلب رمزاً واحداً.
        </li>
        <li>اكتب الرمز هنا خلال ساعة.</li>
      </ol>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="الرمز (OTP)" hint="6 أرقام">
          <Input
            autoFocus
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            className="num !h-11 text-center !text-lg tracking-[0.3em]"
            value={code}
            onChange={e => setCode(digits(e.target.value, 6))}
          />
        </Field>
        <Password
          label="كلمة سرك للتأكيد"
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
        {lost && (
          <>
            <p className="rounded-xl bg-gold-50 px-3 py-2 text-xs leading-6 text-gold-700 sm:col-span-2">
              الدفاتر على هذا السيرفر رجعت من نسخة احتياطية. إذا صدرت أوراق بعد تلك النسخة فاكتب آخر رقم منها، حتى لا يأخذ عميل
              آخر الرقم نفسه.
            </p>
            {(
              [
                ['آخر فاتورة عند عميل', invoice, setInvoice],
                ['آخر إشعار دائن', note, setNote],
              ] as const
            ).map(([label, value, set]) => (
              <Field key={label} label={label}>
                <Input dir="ltr" value={value} onChange={e => set(normalizeDigits(e.target.value).trim().toUpperCase())} />
              </Field>
            ))}
          </>
        )}
        {group && (
          <Field
            label="الرقم المميز للشركة (TIN)"
            hint="رقمكم الضريبي لمجموعة شركات، فتطلب زاتكا رقم هذه الشركة: 10 أرقام"
            className="sm:col-span-2"
          >
            <Input dir="ltr" inputMode="numeric" value={member} onChange={e => setMember(digits(e.target.value, 10))} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function StartModal({ onClose, again }: { onClose: () => void; again: () => Promise<void> }) {
  const [password, setPassword] = useState(''),
    [sure, setSure] = useState(false),
    [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title="بدء إرسال الفواتير لزاتكا؟"
      width={460}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="primary"
            disabled={busy || !password || !sure}
            onClick={async () => {
              setBusy(true);
              const r = await tell('zatca/start', { password }, 'بدأ الإرسال. الفاتورة القادمة أول فاتورة تصل إلى زاتكا');
              setBusy(false);
              if (!r) return;
              onClose();
              await again();
            }}
          >
            ابدأ الإرسال
          </Button>
        </>
      }
    >
      <ul className="list-disc space-y-1.5 ps-5 text-sm leading-6 text-ink-2">
        <li>كل فاتورة بعد هذه اللحظة هي الفاتورة الرسمية للعميل، وتصل إلى زاتكا.</li>
        <li>لا تصدر الفاتورة نفسها من برنامج آخر، فتُحسب ضريبتها مرتين.</li>
        <li>الفواتير السابقة في النظام تبقى كما هي ولا تُرسل.</li>
      </ul>
      <label className="mt-4 flex items-start gap-2 text-sm leading-6">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-plum-800" checked={sure} onChange={() => setSure(!sure)} />
        اتفقنا في الشركة أن الفواتير تصدر من هذا النظام فقط، ولا يُوقف الإرسال بعد بدئه
      </label>
      <div className="mt-3">
        <Password
          label="كلمة سرك للتأكيد"
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
      </div>
    </Modal>
  );
}
