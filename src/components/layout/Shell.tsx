import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Search,
  Plus,
  ChevronDown,
  Sparkles,
  CircleCheck,
  CircleAlert,
  Info,
  Command,
  Menu,
  PanelRightClose,
  PanelRightOpen,
  KeyRound,
  Lock,
  LogOut,
  X,
} from 'lucide-react';
import { NAV, ALL_PAGES, entryOf, navFor } from './nav';
import { Logo, LogoMark } from '../brand';
import { cn, Avatar, Badge, Button } from '../ui';
import { ask, SERVER, useSession } from '../../data/remote';
import { backupDue, useMay, useStore, useDB } from '../../data/store';
import { mayOpen, roleOf } from '../../lib/access';
import { TODAY, dayNow, fmtDate, fmtHijri, dayName } from '../../lib/dates';
import { read, write } from '../../lib/local';
import { partyOf, waiting } from '../../lib/salesOrders';
import { customerMap, expiryRows } from '../../lib/selectors';
import { alerts } from '../../lib/alerts';
import { ErrorBoundary } from './ErrorBoundary';

/** Signs out. The page is loaded afresh, so nothing of the company stays in this window. */
const leave = () => void ask('logout', {}).finally(() => location.reload());

/** From this width up the menu is a column beside the page, and below it a drawer. A small screen needs the room of an open column. */
const LARGE = '(min-width: 1024px)',
  SMALL = '(max-width: 1279px)',
  MENU = 'hn-erp-menu';
function useMedia(query: string) {
  const [fits, setFits] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const h = () => setFits(m.matches);
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, [query]);
  return fits;
}

/** How many things wait on a page. */
interface Waits {
  n: number;
  look: string;
}
const Count = ({ of: w }: { of?: Waits }) =>
  !!w?.n && <span className={cn('rounded-full px-1.5 text-2xs font-medium tabular-nums', w.look)}>{w.n}</span>;

function Sidebar({ collapsed, open: shown, onClose }: { collapsed: boolean; open: boolean; onClose: () => void }) {
  const here = entryOf(useLocation().pathname),
    activeGroup = NAV.find(g => (g.items ?? [g]).some(i => i.to === here))?.key;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (activeGroup) setOpen(o => ({ ...o, [activeGroup]: true }));
  }, [activeGroup]);
  const db = useDB(),
    role = roleOf(db);
  const pending = db.suggestions.filter(s => s.status === 'pending').length,
    waits: Record<string, Waits | undefined> = {
      '/inventory/expiry': { n: expiryRows(db).filter(r => r.days <= 30).length, look: 'bg-bad text-white' },
      '/inventory/picking': { n: waiting(db).length, look: 'bg-plum-100 text-plum-800' },
    };
  return (
    <aside
      className={cn(
        'no-print flex shrink-0 flex-col border-l border-line bg-white',
        'max-lg:fixed max-lg:inset-y-0 max-lg:start-0 max-lg:z-50 max-lg:w-[280px] max-lg:shadow-pop max-lg:transition-[transform,visibility] max-lg:duration-200',
        !shown && 'max-lg:invisible max-lg:translate-x-full',
        'lg:sticky lg:top-0 lg:h-screen lg:transition-all',
        collapsed ? 'lg:w-[68px]' : 'lg:w-[244px]',
      )}
    >
      <div className={cn('flex h-16 items-center border-b border-line', collapsed ? 'justify-center' : 'justify-between px-4')}>
        <Logo compact={collapsed} />
        <button onClick={onClose} aria-label="إغلاق القائمة" className="rounded-lg p-2 text-ink-3 hover:bg-canvas lg:hidden">
          <X className="h-5 w-5" />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 text-sm">
        {navFor(role).map(g => {
          const Icon = g.icon;
          const isActive = activeGroup === g.key,
            // A closed group shows the most pressing count of its pages, an open one shows each beside its page
            count = g.items?.map(i => waits[i.to]).find(w => w?.n);
          if (!g.items)
            return (
              <NavLink
                key={g.key}
                to={g.to!}
                end={g.to === '/'}
                title={g.label}
                className={({ isActive: a }) =>
                  cn(
                    'mb-0.5 flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors',
                    a ? 'bg-plum-800 text-white shadow-sm' : 'text-ink-2 hover:bg-canvas',
                    collapsed && 'justify-center',
                  )
                }
              >
                <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
                {!collapsed && <span className="flex-1 truncate">{g.label}</span>}
                {!collapsed && g.key === 'ai' && pending > 0 && (
                  <span className="rounded-full bg-ai px-1.5 text-2xs text-white">{pending}</span>
                )}
              </NavLink>
            );
          return (
            <div key={g.key} className="mb-0.5">
              <button
                onClick={() => setOpen(o => ({ ...o, [g.key]: !o[g.key] }))}
                title={g.label}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors',
                  isActive ? 'text-plum-800 font-semibold' : 'text-ink-2 hover:bg-canvas',
                  collapsed && 'justify-center',
                )}
              >
                <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.8} />
                {!collapsed && (
                  <>
                    <span className="flex-1 truncate text-right">{g.label}</span>
                    {!open[g.key] && <Count of={count} />}
                    <ChevronDown className={cn('h-3.5 w-3.5 text-ink-4 transition-transform', open[g.key] && 'rotate-180')} />
                  </>
                )}
              </button>
              {!collapsed && open[g.key] && (
                <div className="mb-1 me-0 ms-[18px] border-s border-line ps-2.5">
                  {g.items.map(i => (
                    <NavLink
                      key={i.to}
                      to={i.to}
                      end
                      className={cn(
                        'my-0.5 flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors',
                        i.to === here ? 'bg-plum-50 font-semibold text-plum-800' : 'text-ink-3 hover:bg-canvas hover:text-ink',
                      )}
                    >
                      {i.label}
                      <Count of={waits[i.to]} />
                    </NavLink>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      {!collapsed && (
        <div className="border-t border-line p-3">
          <div className="mb-2.5 rounded-xl bg-canvas p-2.5 text-2xs">
            <div className="mb-1.5 font-semibold text-ink-2">حالة الربط</div>
            {[
              ['زاتكا - فاتورة', db.mode === 'demo'],
              ['تتبع الشاحنات GPS', db.mode === 'demo'],
              ['فسح والغذاء والدواء', false],
              ['حماية الأجور', false],
            ].map(([n, sim]) => (
              <div key={String(n)} className="flex items-center justify-between py-0.5 text-ink-3">
                <span>{n}</span>
                <span className="flex items-center gap-1.5">
                  {sim ? 'محاكاة' : 'مخطط'}
                  <span className={cn('h-1.5 w-1.5 rounded-full', sim ? 'bg-info' : 'bg-ink-4')} />
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Avatar text={db.me.avatar} color="#3F1337" size={32} />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-semibold">{db.me.name}</div>
              <div className="text-2xs text-ink-3">{db.me.title}</div>
            </div>
            {SERVER && (
              <>
                <NavLink
                  to="/account"
                  aria-label="حسابي: كلمة السر والأجهزة"
                  title="حسابي: كلمة السر والأجهزة"
                  className="rounded-lg p-2 text-ink-3 hover:bg-canvas hover:text-ink"
                >
                  <KeyRound className="h-4 w-4" />
                </NavLink>
                <button
                  onClick={leave}
                  aria-label="خروج"
                  title="خروج"
                  className="rounded-lg p-2 text-ink-3 hover:bg-canvas hover:text-bad"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

const DOT = { bad: 'bg-bad', warn: 'bg-warn', ai: 'bg-ai', info: 'bg-info' } as const;
function Notifications({ onClose }: { onClose: () => void }) {
  const items = alerts(useDB()),
    nav = useNavigate();
  return (
    <div className="z-30 rounded-2xl border border-line bg-white p-2 shadow-pop animate-fadeUp max-sm:fixed max-sm:inset-x-3 max-sm:top-[68px] sm:absolute sm:end-0 sm:top-11 sm:w-[360px]">
      <div className="px-2 py-1.5 text-sm font-semibold">التنبيهات</div>
      {!items.length && <div className="px-2 py-6 text-center text-xs text-ink-3">لا يوجد ما يحتاج انتباهك الآن</div>}
      {items.map(it => (
        <button
          key={it.key}
          onClick={() => {
            nav(it.to);
            onClose();
          }}
          className="flex w-full items-start gap-2.5 rounded-xl px-2 py-2 text-right hover:bg-canvas"
        >
          <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[it.tone])} />
          <span className="min-w-0">
            <span className="block text-sm text-ink">{it.text}</span>
            <span className="block text-2xs text-ink-3">{it.sub}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDB(),
    role = roleOf(db);
  const nav = useNavigate();
  const [q, setQ] = useState('');
  useEffect(() => {
    if (open) setQ('');
  }, [open]);
  const results = useMemo(() => {
    const s = q.trim();
    const pages = ALL_PAGES.filter(p => mayOpen(role, p.to) && (!s || p.label.includes(s) || p.group.includes(s)))
      .slice(0, 6)
      .map(p => ({ label: p.label, sub: p.group || 'صفحة', to: p.to }));
    if (!s) return pages;
    const cust = db.customers
      .filter(c => c.name.includes(s) || c.id.includes(s.toUpperCase()))
      .slice(0, 5)
      .map(c => ({ label: c.name, sub: `عميل ${c.id}`, to: `/customers/${c.id}` }));
    const prod = db.products
      .filter(p => p.name.includes(s) || p.id.includes(s.toUpperCase()))
      .slice(0, 5)
      .map(p => ({ label: p.name, sub: `صنف ${p.id}`, to: `/inventory/products/${p.id}` }));
    const inv = db.invoices
      .filter(i => i.id.includes(s.toUpperCase()))
      .slice(-4)
      .map(i => ({ label: i.id, sub: 'فاتورة', to: `/sales/invoices/${i.id}` }));
    const orders = db.orders
      .filter(o => o.id.includes(s.toUpperCase()))
      .slice(0, 4)
      .map(o => ({
        label: o.id,
        sub: `طلب ${customerMap(db).get(o.customerId)?.name ?? ''}`,
        // The warehouse has its own page of the order, without its prices
        to: mayOpen(role, '/sales/orders') ? `/sales/orders/${o.id}` : `/inventory/picking/${o.id}`,
      }));
    const quotes = db.quotes
      .filter(x => x.id.includes(s.toUpperCase()))
      .slice(0, 4)
      .map(x => ({ label: x.id, sub: `عرض سعر ${partyOf(db, x)?.name ?? ''}`, to: `/sales/quotes/${x.id}` }));
    const sh = db.shipments
      .filter(x => x.id.includes(s.toUpperCase()))
      .map(x => ({ label: x.id, sub: 'شحنة', to: `/shipments/${x.id}` }));
    const lots = db.batches
      .filter(b => b.lot.includes(s.toUpperCase()))
      .slice(0, 4)
      .map(b => ({ label: b.lot, sub: 'دفعة', to: `/inventory/batches?lot=${b.lot}` }));
    return [...pages, ...sh, ...cust, ...prod, ...orders, ...quotes, ...inv, ...lots]
      .filter(r => mayOpen(role, r.to))
      .slice(0, 14);
  }, [q, db, role]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[12vh]">
      <div className="absolute inset-0 bg-plum-900/25 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-[560px] overflow-hidden rounded-2xl bg-white shadow-pop animate-fadeUp">
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="h-4 w-4 text-ink-4" />
          <input
            autoFocus
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && results[0]) {
                nav(results[0].to);
                onClose();
              }
              if (e.key === 'Escape') onClose();
            }}
            placeholder="ابحث عن عميل، صنف، طلب، فاتورة، شحنة، دفعة أو صفحة..."
            className="h-12 flex-1 bg-transparent text-sm outline-none"
          />
        </div>
        <div className="max-h-[50vh] overflow-auto p-2">
          {results.map((r, i) => (
            <button
              key={i}
              onClick={() => {
                nav(r.to);
                onClose();
              }}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-right hover:bg-canvas"
            >
              <span className="text-sm">{r.label}</span>
              <span className="text-2xs text-ink-3">{r.sub}</span>
            </button>
          ))}
          {!results.length && <div className="p-6 text-center text-sm text-ink-3">لا توجد نتائج</div>}
        </div>
      </div>
    </div>
  );
}

function Toasts() {
  const toasts = useStore(s => s.toasts);
  return (
    <div className="toasts no-print pointer-events-none fixed inset-x-4 bottom-5 z-[60] flex flex-col items-center gap-2">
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

const Strip = ({ children, button, onClick }: { children: ReactNode; button?: string; onClick?: () => void }) => (
  <div className="no-print flex flex-wrap items-center justify-center gap-3 bg-warn-bg px-3 py-2 text-xs font-medium text-warn">
    {children}
    {button && (
      <button className="rounded-full bg-warn px-3 py-1 text-white" onClick={onClick}>
        {button}
      </button>
    )}
  </div>
);
/** Entries carry the day the page was opened, so a page left open overnight asks to be refreshed. */
function NewDay() {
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
function Cut() {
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
function Saving() {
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

const DEMO = 'نسخة عرض · بيانات تجريبية',
  OWN = 'بيانات الشركة · على هذا الجهاز فقط',
  COPY = 'بيانات الشركة · خذ نسخة احتياطية',
  LINKED = 'متصل بسيرفر الشركة',
  AWAY = 'خذ نسخة احتياطية على جهازك',
  NEWER = 'نسخة جديدة من النظام جاهزة',
  UNLINKED = 'لا يوجد اتصال بالسيرفر';
/** What can be started from anywhere, with the operation it leads to. */
const CREATE: [label: string, to: string, op: string][] = [
  ['سند قبض', '/finance/vouchers/new?kind=receipt', 'voucher'],
  ['سند صرف', '/finance/vouchers/new?kind=payment', 'voucher'],
  ['طلب عميل', '/sales/orders?new=order', 'orderSave'],
  ['عرض سعر', '/sales/orders?new=quote', 'quoteSave'],
  ['فاتورة مبيعات', '/sales/invoices?new=1', 'sales.create'],
  ['بيع سريع (نقطة البيع)', '/sales/pos', 'pos.create'],
  ['شحنة من المصنع', '/shipments/new', 'shipmentSave'],
  ['استلام بضاعة', '/inventory/receive', 'stockOpening'],
  ['زيارة أو متابعة', '/distribution/visits?new=1', 'visitAdd'],
  ['عميل جديد', '/customers?new=1', 'customerAdd'],
  ['أمر شراء', '/purchasing/orders?new=1', 'poAdd'],
  ['قيد يومية', '/finance/journal?new=1', 'journal'],
];

/** The page, or word that it belongs to someone else's work. Whoever has no dashboard starts on the first page he has. */
function Guard({ path, children }: { path: string; children: ReactNode }) {
  const role = roleOf(useDB());
  if (mayOpen(role, path)) return children;
  const [first] = navFor(role);
  if (path === '/' && first) return <Navigate to={first.to ?? first.items![0].to} replace />;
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
export function Shell({ children }: { children: ReactNode }) {
  const [cmd, setCmd] = useState(false);
  const [bell, setBell] = useState(false);
  const [create, setCreate] = useState(false);
  const [column, setColumn] = useState(() => read(MENU)); // what this person chose here before
  const [menu, setMenu] = useState(false);
  const large = useMedia(LARGE),
    small = useMedia(SMALL),
    collapsed = large && (column ? column === 'folded' : small);
  const fold = () => {
    const next = collapsed ? 'open' : 'folded';
    write(MENU, next);
    setColumn(next);
  };
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmd(true);
      }
      if (e.key === 'Escape') setMenu(false);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  useEffect(() => {
    setBell(false);
    setCreate(false);
    setMenu(false);
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  const db = useDB(),
    pending = db.suggestions.filter(s => s.status === 'pending').length,
    own = db.mode === 'company',
    { linked, copyDue, newer } = useSession(),
    may = useMay(),
    role = roleOf(db),
    start = CREATE.filter(([, to, op]) => may(op) && mayOpen(role, to)),
    alone = useStore(backupDue),
    due = SERVER ? !linked || !!copyDue : alone,
    state = SERVER ? (!linked ? UNLINKED : copyDue ? AWAY : newer ? NEWER : LINKED) : due ? COPY : own ? OWN : DEMO,
    toData = () => mayOpen(role, '/settings') && nav(`/settings?tab=${state === NEWER ? 'security' : 'data'}`),
    urgent = alerts(db).some(a => a.tone === 'bad' || a.tone === 'warn');
  useEffect(() => {
    document.documentElement.dataset.mode = db.mode; // printed papers say which data they come from
  }, [db.mode]);
  return (
    <div className="flex min-h-screen bg-canvas print:block print:bg-white">
      <Sidebar collapsed={collapsed} open={menu} onClose={() => setMenu(false)} />
      {menu && <div className="fixed inset-0 z-40 bg-plum-900/30 backdrop-blur-[2px] lg:hidden" onClick={() => setMenu(false)} />}
      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="no-print sticky top-0 z-20 flex h-16 items-center gap-1.5 border-b border-line bg-white/85 px-3 backdrop-blur sm:gap-3 sm:px-5">
          <button
            onClick={() => setMenu(true)}
            className="rounded-lg p-2 text-ink-2 hover:bg-canvas lg:hidden"
            aria-label="فتح القائمة"
            aria-expanded={menu}
          >
            <Menu className="h-5 w-5" />
          </button>
          <button onClick={() => nav('/')} className="lg:hidden" aria-label="لوحة التحكم">
            <LogoMark size={30} />
          </button>
          <button
            onClick={fold}
            className="rounded-lg p-1.5 text-ink-3 hover:bg-canvas max-lg:hidden"
            aria-label={collapsed ? 'فتح القائمة' : 'طي القائمة'}
            title={collapsed ? 'فتح القائمة' : 'طي القائمة'}
          >
            {collapsed ? <PanelRightOpen className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
          </button>
          <button
            onClick={() => setCmd(true)}
            className="flex h-9 w-[340px] items-center gap-2 rounded-full border border-line-2 bg-canvas/60 px-3 text-sm text-ink-4 hover:border-plum-200 max-md:hidden"
          >
            <Search className="h-4 w-4" />
            <span className="flex-1 text-right">بحث شامل في النظام...</span>
            <span className="flex items-center gap-0.5 rounded-md border border-line bg-white px-1.5 text-2xs text-ink-3">
              <Command className="h-3 w-3" />K
            </span>
          </button>
          <div className="flex-1" />
          <button onClick={() => setCmd(true)} className="rounded-full p-2 text-ink-2 hover:bg-canvas md:hidden" aria-label="بحث">
            <Search className="h-[18px] w-[18px]" />
          </button>
          <div className="hidden text-left leading-tight xl:block">
            <div className="text-xs font-medium text-ink-2">
              {dayName(TODAY)} {fmtDate(TODAY)}
            </div>
            <div className="text-2xs text-ink-3">{fmtHijri(TODAY)}</div>
          </div>
          <button className="hidden lg:block" onClick={toData} title="البيانات المفتوحة الآن">
            <Badge tone={due ? 'warn' : own ? 'ok' : 'info'} dot>
              {state}
            </Badge>
          </button>
          {mayOpen(role, '/assistant') && (
            <button
              onClick={() => nav('/assistant')}
              className="flex h-9 items-center gap-1.5 rounded-full bg-ai-bg px-3 text-sm font-medium text-ai hover:bg-ai/15"
            >
              <Sparkles className="h-4 w-4" />
              <span className="max-sm:sr-only">اسأل المساعد</span>
              {pending > 0 && <span className="rounded-full bg-ai px-1.5 text-2xs text-white">{pending}</span>}
            </button>
          )}
          <div className="relative">
            <button
              onClick={() => setBell(b => !b)}
              className="relative rounded-full p-2 text-ink-2 hover:bg-canvas"
              aria-label="التنبيهات"
            >
              <Bell className="h-[18px] w-[18px]" />
              {urgent && <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-bad ring-2 ring-white" />}
            </button>
            {bell && <Notifications onClose={() => setBell(false)} />}
          </div>
          <div className={cn('relative', !start.length && 'hidden')}>
            <button
              onClick={() => setCreate(c => !c)}
              className="flex h-9 items-center gap-1.5 rounded-full bg-plum-800 px-3.5 text-sm font-medium text-white hover:bg-plum-700"
            >
              <Plus className="h-4 w-4" />
              <span className="max-sm:sr-only">إنشاء</span>
            </button>
            {create && (
              <div className="absolute end-0 top-11 z-30 w-56 rounded-2xl border border-line bg-white p-1.5 shadow-pop animate-fadeUp">
                {start.map(([l, to]) => (
                  <button
                    key={to}
                    onClick={() => {
                      nav(to);
                      setCreate(false);
                    }}
                    className="block w-full rounded-xl px-3 py-2 text-right text-sm hover:bg-canvas"
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
          </div>
        </header>
        <button
          onClick={toData}
          className={cn(
            'no-print px-3 py-1 text-center text-2xs font-medium lg:hidden',
            due ? 'bg-warn-bg text-warn' : own ? 'bg-ok-bg text-ok' : 'bg-info-bg text-info',
            SERVER && !copyDue && !newer && 'hidden',
          )}
        >
          {state}
        </button>
        <NewDay />
        <Cut />
        <main className="min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-5">
          <ErrorBoundary key={`${db.mode}${loc.pathname}`}>
            <Guard path={loc.pathname}>{children}</Guard>
          </ErrorBoundary>
        </main>
      </div>
      <CommandPalette open={cmd} onClose={() => setCmd(false)} />
      <Saving />
      <Toasts />
    </div>
  );
}
