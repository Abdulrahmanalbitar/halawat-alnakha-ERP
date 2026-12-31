import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KeyRound, Lock, LockOpen, LogOut, MonitorSmartphone, Pencil, Smartphone, UserPlus } from 'lucide-react';
import { useSession } from '../../data/remote';
import { useAct, useDB } from '../../data/store';
import { Avatar, Badge, Button, cn, DataTable, Field, initials, Input, KV, Modal, Select } from '../../components/ui';
import { SendText } from '../../components/common';
import { arCount } from '../../lib/ar';
import { fmtDateShort } from '../../lib/dates';
import { OWN_ONLY } from '../../lib/own';
import { blankRep, monogram } from '../../lib/reps';
import { tell, useAsk } from './useAsk';

interface Person {
  id: string;
  name: string;
  login: string;
  role: string;
  active: boolean;
  /** For a rep: his card in the books. */
  rep?: string;
  /** The second step is on. */
  code: boolean;
  /** He still has the first password, the one the manager gave him. */
  fresh: boolean;
  seen: string | null;
  devices: number;
  locked: boolean;
}
/** What the manager hands to a person so that he can come in. */
interface Handed {
  name: string;
  login: string;
  password: string;
  address?: string;
  role?: string;
}
/** In the list of reps: one who has no card in the system yet. */
const NEW = 'new';

/** Who may enter the company's system, and as what. */
export function People() {
  const db = useDB(),
    { data, error, again } = useAsk<Person[]>('people'),
    [edit, setEdit] = useState<Person | 'new'>(),
    [open, setOpen] = useState<string>(),
    [handed, setHanded] = useState<Handed>(),
    [asked, setAsked] = useSearchParams(),
    rn = (id: string) => db.roles.find(r => r.id === id)?.name ?? id,
    card = (id?: string) => db.reps.find(r => r.id === id),
    p = data?.find(x => x.id === open),
    // From the page of the reps' app: an account for this rep
    wanted = card(asked.get('rep') ?? undefined);
  // The first steps on the dashboard count them too
  useEffect(() => {
    if (data) useSession.setState({ people: data.filter(x => x.active).length });
  }, [data]);
  const done = async (r: unknown) => {
    if (r) await again();
    return !!r;
  };
  return (
    <>
      {error && <div className="mb-3 rounded-xl bg-bad-bg px-3 py-2 text-sm text-bad">{error}</div>}
      <DataTable
        rows={data ?? []}
        rowKey={u => u.id}
        pageSize={20}
        search={u => `${u.name} ${u.login} ${rn(u.role)}`}
        onRow={u => {
          setOpen(u.id);
          void again(); // he may have come in, or been shut out, since the list was read
        }}
        toolbar={
          <Button size="sm" variant="primary" icon={<UserPlus className="h-4 w-4" />} onClick={() => setEdit('new')}>
            مستخدم
          </Button>
        }
        columns={[
          {
            key: 'n',
            header: 'المستخدم',
            cell: u => (
              <div className="flex items-center gap-2.5">
                <Avatar text={initials(u.name)} size={32} />
                <div>
                  <div className="font-medium">{u.name}</div>
                  <div className="num text-2xs text-ink-3">{u.login}</div>
                </div>
              </div>
            ),
          },
          {
            key: 'r',
            header: 'الدور',
            cell: u => (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <Badge tone="plum">{rn(u.role)}</Badge>
                {u.role === OWN_ONLY && card(u.rep)?.name !== u.name && (
                  <span className={cn('text-2xs', card(u.rep) ? 'text-ink-3' : 'text-bad')}>
                    {card(u.rep)?.name ?? 'غير مربوط ببطاقة مندوب'}
                  </span>
                )}
              </span>
            ),
          },
          {
            key: 'm',
            header: 'التحقق بخطوتين',
            hideSm: true,
            cell: u => (
              <Badge tone={u.code ? 'ok' : 'neutral'}>
                <Smartphone className="h-3 w-3" />
                {u.code ? 'مفعّل' : 'غير مفعّل'}
              </Badge>
            ),
          },
          {
            key: 'l',
            header: 'آخر دخول',
            hideSm: true,
            cell: u => <span className="text-xs text-ink-3">{seen(u)}</span>,
            sort: u => u.seen ?? '',
          },
          { key: 's', header: 'الحالة', cell: u => <State u={u} /> },
        ]}
      />
      {p && !edit && !handed && (
        <Modal
          open
          onClose={() => setOpen(undefined)}
          title={p.name}
          sub={rn(p.role)}
          width={440}
          footer={
            <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit(p)}>
              تعديل
            </Button>
          }
        >
          <div className="divide-y divide-line">
            <KV k="اسم الدخول" v={<span className="num">{p.login}</span>} />
            {p.role === OWN_ONLY && <KV k="بطاقة المندوب" v={card(p.rep)?.name ?? 'غير مربوط'} />}
            <KV k="الحالة" v={<State u={p} />} />
            <KV k="آخر دخول" v={seen(p)} />
            <KV k="داخل الآن على" v={p.devices ? arCount(p.devices, ['جهاز واحد', 'جهازين', 'أجهزة', 'جهازاً']) : 'لا يوجد'} />
          </div>
          <div className="mt-4 grid gap-2">
            {p.locked && (
              <Act
                icon={LockOpen}
                title="فتح القفل"
                sub="إذا كان هو من أخطأ وتذكّر كلمته الآن. وإلا فاتركه، يُفتح وحده"
                onClick={async () => done(await tell('people/unlock', { id: p.id }, 'فُتح القفل'))}
              />
            )}
            <Act
              icon={KeyRound}
              title="كلمة سر جديدة"
              sub="إذا نسيها، أو أُقفل حسابه. يخرج من كل أجهزته"
              sure="تبطل كلمته الحالية ويخرج الآن. متأكد؟"
              onClick={async () => {
                const r = await tell<Handed>('people/password', { id: p.id });
                if (await done(r)) setHanded({ ...r!, name: p.name, login: p.login, role: p.role });
              }}
            />
            {p.code && (
              <Act
                icon={Smartphone}
                title="إيقاف التحقق بخطوتين"
                sub="إذا ضاع جواله ورموزه الاحتياطية. تأكد منه بنفسك أولاً"
                sure="يصير دخوله بكلمة السر وحدها. متأكد؟"
                onClick={async () => done(await tell('people/code-off', { id: p.id }, 'أُوقف التحقق بخطوتين'))}
              />
            )}
            {p.devices > 0 && (
              <Act
                icon={MonitorSmartphone}
                title="إخراجه من كل أجهزته"
                sub="إذا ضاع جهاز كان مفتوحاً عليه"
                onClick={async () => done(await tell('people/out', { id: p.id }, 'خرج من كل أجهزته'))}
              />
            )}
            <Me id={p.id}>
              <Act
                icon={p.active ? LogOut : Lock}
                title={p.active ? 'إيقاف الحساب' : 'إعادة تفعيل الحساب'}
                sub={p.active ? 'يخرج فوراً ولا يدخل بعدها، وتبقى عملياته باسمه' : 'يدخل بكلمة السر نفسها'}
                sure={p.active ? 'يتوقف عمله على النظام الآن. متأكد؟' : undefined}
                onClick={async () =>
                  done(
                    await tell('people/change', { id: p.id, active: !p.active }, p.active ? 'أُوقف الحساب' : 'عاد الحساب للعمل'),
                  )
                }
              />
            </Me>
          </div>
        </Modal>
      )}
      {(edit || wanted) && data && (
        <PersonForm
          person={edit === 'new' ? undefined : edit}
          people={data}
          wanted={wanted?.id}
          onClose={() => {
            setEdit(undefined);
            setAsked({ tab: 'users' }, { replace: true });
          }}
          onDone={async h => {
            await again();
            setEdit(undefined);
            setAsked({ tab: 'users' }, { replace: true });
            if (h) setHanded(h);
          }}
        />
      )}
      {handed && (
        <SendText
          title={`حساب ${handed.name} جاهز`}
          sub="أرسلها له وحده. تظهر هنا مرة واحدة، ويغيّرها عند أول دخول"
          text={[
            `أهلاً ${handed.name}، هذا حسابك في نظام حلاوة النكهة:`,
            handed.address && `الرابط: ${handed.address}`,
            `اسم الدخول: ${handed.login}`,
            `كلمة السر المؤقتة: ${handed.password}`,
            'عند أول دخول يطلب منك النظام كلمة سر جديدة لا يعرفها غيرك.',
            handed.role === OWN_ONLY &&
              'افتح الرابط من جوالك، ثم من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية»، فيصير تطبيقاً على جوالك.',
          ]
            .filter(Boolean)
            .join('\n')}
          onClose={() => {
            setHanded(undefined);
            setOpen(undefined);
          }}
        />
      )}
    </>
  );
}
const seen = (u: Person) => (u.seen ? `${fmtDateShort(u.seen.slice(0, 10))}، ${u.seen.slice(11)}` : 'لم يدخل بعد');
const State = ({ u }: { u: Person }) =>
  !u.active ? (
    <Badge dot>موقوف</Badge>
  ) : u.locked ? (
    <Badge tone="bad" dot>
      مقفل بعد محاولات خاطئة
    </Badge>
  ) : u.fresh ? (
    <Badge tone="gold" dot>
      ينتظر أول دخول
    </Badge>
  ) : (
    <Badge tone="ok" dot>
      فعّال
    </Badge>
  );
/** The manager does not lock himself out. */
const Me = ({ id, children }: { id: string; children: React.ReactNode }) => (useSession(s => s.me?.id) === id ? null : children);
function Act({
  icon: Icon,
  title,
  sub,
  sure,
  onClick,
}: {
  icon: typeof KeyRound;
  title: string;
  sub: string;
  /** Asked first, where a slip of the finger would stop someone's work. */
  sure?: string;
  onClick: () => Promise<unknown>;
}) {
  const [state, setState] = useState<'asks' | 'busy'>();
  const go = async () => {
    setState('busy');
    await onClick();
    setState(undefined);
  };
  if (state === 'asks')
    return (
      <div className="flex items-center gap-2 rounded-xl border border-plum-200 bg-plum-50/60 px-3 py-2.5">
        <span className="min-w-0 flex-1 text-sm font-medium">{sure}</span>
        <Button size="sm" onClick={() => setState(undefined)}>
          لا
        </Button>
        <Button size="sm" variant="primary" onClick={go}>
          نعم
        </Button>
      </div>
    );
  return (
    <button
      disabled={state === 'busy'}
      onClick={sure ? () => setState('asks') : go}
      className="flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-right transition-colors hover:bg-canvas disabled:opacity-50"
    >
      <Icon className="h-4 w-4 shrink-0 text-plum-700" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-2xs text-ink-3">{sub}</span>
      </span>
    </button>
  );
}

function PersonForm({
  person,
  people,
  wanted,
  onClose,
  onDone,
}: {
  person?: Person;
  people: Person[];
  /** A rep who gets an account now. */
  wanted?: string;
  onClose: () => void;
  onDone: (h?: Handed) => Promise<void>;
}) {
  const db = useDB(),
    act = useAct(),
    mine = useSession(s => s.me?.id) === person?.id,
    // Behind each card stands one person
    taken = new Set(people.filter(p => p.active && p.id !== person?.id).map(p => p.rep)),
    free = db.reps.filter(r => !taken.has(r.id)),
    [x, setX] = useState({
      name: person?.name ?? db.reps.find(r => r.id === wanted)?.name ?? '',
      login: person?.login ?? '',
      role: person?.role ?? (wanted ? OWN_ONLY : ''),
      rep: person?.rep ?? free.find(r => r.id === wanted)?.id ?? '',
    }),
    [busy, setBusy] = useState(false),
    role = db.roles.find(r => r.id === x.role),
    sells = x.role === OWN_ONLY,
    ready = !!x.name.trim() && !!x.login.trim() && !!x.role && (!sells || !!x.rep);
  const save = async () => {
    setBusy(true);
    const name = x.name.trim();
    let rep = sells ? x.rep : undefined;
    if (rep === NEW) {
      const r = await act('repSave', { rep: { ...blankRep(db.reps.length), name, avatar: monogram(name) } });
      rep = r.ok ? r.ref : undefined;
      // His card is there by now: if the account is refused, the next try does not make a second one
      if (rep) setX({ ...x, rep });
    }
    if (sells && !rep) return setBusy(false);
    if (person) {
      if (await tell('people/change', { id: person.id, name, ...(!mine && { role: x.role, rep }) }, 'حُفظ التعديل'))
        await onDone();
    } else {
      const r = await tell<Handed>('people', { ...x, name, rep });
      if (r) await onDone({ ...r, name, login: x.login.trim().toLowerCase(), role: x.role });
    }
    setBusy(false);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={person ? 'تعديل المستخدم' : 'مستخدم جديد'}
      sub={person ? person.login : 'يعطيك النظام كلمة سر مؤقتة ترسلها له'}
      width={440}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button variant="primary" disabled={busy || !ready} onClick={save}>
            {person ? 'حفظ' : 'إضافة'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="الاسم" hint="يُكتب مع كل عملية يدخلها">
          <Input autoFocus value={x.name} onChange={e => setX({ ...x, name: e.target.value })} />
        </Field>
        {!person && (
          <Field label="اسم الدخول" hint="بالإنجليزي وبدون مسافات، أو بريده">
            <Input
              dir="ltr"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              value={x.login}
              onChange={e => setX({ ...x, login: e.target.value })}
            />
          </Field>
        )}
        <Field label="الدور" hint={mine ? 'لا يغيّر المدير دوره بنفسه' : role?.desc}>
          <Select value={x.role} disabled={mine} onChange={e => setX({ ...x, role: e.target.value })}>
            <option value="" disabled>
              اختر
            </option>
            {db.roles.map(r => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        {sells && (
          <Field
            label="أي مندوب هو؟"
            hint={
              x.rep === NEW
                ? 'تُفتح له بطاقة مندوب بهذا الاسم. هدفه ومنطقته تكتبهما من خطة المبيعات'
                : 'يرى في تطبيقه عملاء هذا المندوب فقط، وما يحصّله من نقد يُسجل عهدة عليه'
            }
          >
            <Select
              value={x.rep}
              disabled={mine}
              onChange={e => {
                const rep = e.target.value;
                setX({ ...x, rep, name: x.name || (db.reps.find(r => r.id === rep)?.name ?? '') });
              }}
            >
              <option value="" disabled>
                اختر
              </option>
              {free.map(r => (
                <option key={r.id} value={r.id}>
                  {[r.name, r.territory].filter(Boolean).join(' · ')}
                </option>
              ))}
              <option value={NEW}>مندوب جديد، ليست له بطاقة بعد</option>
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}
