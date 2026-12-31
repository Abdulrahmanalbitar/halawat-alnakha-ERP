import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Search,
  Plus,
  ChevronDown,
  Sparkles,
  Command,
  Menu,
  PanelRightClose,
  PanelRightOpen,
  KeyRound,
  LogOut,
  MonitorDown,
  X,
} from 'lucide-react';
import { NAV, ALL_PAGES, entryOf, navFor } from './nav';
import { Logo, LogoMark } from '../brand';
import { MyShell } from '../my/Frame';
import { cn, Avatar, Badge, type Tone } from '../ui';
import { SERVER, useSession } from '../../data/remote';
import { backupDue, useMay, useStore, useDB } from '../../data/store';
import { mayOpen, roleOf } from '../../lib/access';
import { TODAY, fmtDate, fmtHijri, dayName } from '../../lib/dates';
import { install, useWay } from '../../lib/install';
import { read, write } from '../../lib/local';
import { partyOf, waiting } from '../../lib/salesOrders';
import { TRIAL } from '../../lib/salesPaper';
import { customerMap, expiryRows } from '../../lib/selectors';
import { OWN_ONLY } from '../../lib/own';
import { alerts } from '../../lib/alerts';
import { ErrorBoundary } from './ErrorBoundary';
import { Cut, Guard, NewDay, Saving, Seat, Toasts, leave, useMedia } from './notices';

/** From this width up the menu is a column beside the page, and below it a drawer. A small screen needs the room of an open column. */
const LARGE = '(min-width: 1024px)',
  SMALL = '(max-width: 1279px)',
  MENU = 'hn-erp-menu';
/** How far the system is joined to a service outside. */
const JOINED = {
  sim: ['محاكاة', 'bg-info'],
  linked: ['مربوط', 'bg-ok'],
  phase1: ['بدون إرسال', 'bg-info'],
  plan: ['مخطط', 'bg-ink-4'],
} as const;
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
    role = roleOf(db),
    installs = useWay() === 'offer';
  const pending = db.suggestions.filter(s => s.status === 'pending').length,
    waits: Record<string, Waits | undefined> = {
      '/inventory/expiry': { n: expiryRows(db).filter(r => r.days <= 30).length, look: 'bg-bad text-white' },
      '/inventory/picking': { n: waiting(db).length, look: 'bg-plum-100 text-plum-800' },
    };
  return (
    <aside
      className={cn(
        'no-print flex shrink-0 flex-col border-l border-line bg-white pb-[env(safe-area-inset-bottom)]',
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
            {(
              [
                ['زاتكا - فاتورة', db.mode === 'demo' ? 'sim' : (db.zatca?.stage ?? 'plan')],
                ['تتبع الشاحنات GPS', db.mode === 'demo' ? 'sim' : 'plan'],
                ['فسح والغذاء والدواء', 'plan'],
                ['حماية الأجور', 'plan'],
              ] as const
            ).map(([n, how]) => (
              <div key={n} className="flex items-center justify-between py-0.5 text-ink-3">
                <span>{n}</span>
                <span className="flex items-center gap-1.5">
                  {JOINED[how][0]}
                  <span className={cn('h-1.5 w-1.5 rounded-full', JOINED[how][1])} />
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
            {installs && (
              <button
                onClick={install}
                aria-label="ثبّت النظام على هذا الجهاز"
                title="ثبّت النظام على هذا الجهاز مثل أي برنامج"
                className="rounded-lg p-2 text-ink-3 hover:bg-canvas hover:text-ink"
              >
                <MonitorDown className="h-4 w-4" />
              </button>
            )}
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
      .filter(c => !c.guest && (c.name.includes(s) || c.id.includes(s.toUpperCase())))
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
    const back = db.creditNotes
      .filter(n => n.id.includes(s.toUpperCase()))
      .slice(-3)
      .map(n => ({ label: n.id, sub: 'إشعار دائن', to: `/sales/returns/${n.id}` }));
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
    return [...pages, ...sh, ...cust, ...prod, ...orders, ...quotes, ...inv, ...back, ...lots]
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

const DEMO = 'نسخة عرض · بيانات تجريبية',
  OWN = 'بيانات الشركة · على هذا الجهاز فقط',
  COPY = 'بيانات الشركة · خذ نسخة احتياطية',
  LINKED = 'متصل بسيرفر الشركة',
  AWAY = 'خذ نسخة احتياطية على جهازك',
  NEWER = 'نسخة جديدة من النظام جاهزة',
  NO_ZATCA = 'الربط مع زاتكا متوقف',
  ZATCA_ENDS = 'شهادة زاتكا تنتهي قريباً',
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

/** A rep on the road has his phone in one hand, so he gets a frame that is made for it. The others get the menu and the wide pages. */
export function Shell({ children }: { children: ReactNode }) {
  const db = useDB(),
    large = useMedia(LARGE),
    { pathname } = useLocation(),
    onRoad = roleOf(db)?.id === OWN_ONLY && (!large || /^\/my(\/|$)/.test(pathname));
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.mode = db.mode;
    // Printed papers say which data they come from. The ones of the company's own server are what they say they are
    root.style.setProperty('--paper-note', SERVER ? 'none' : `"${TRIAL[db.mode]}"`);
  }, [db.mode]);
  return (
    <>
      {onRoad ? <MyShell large={large}>{children}</MyShell> : <Office>{children}</Office>}
      <Saving />
    </>
  );
}
function Office({ children }: { children: ReactNode }) {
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
    { linked, copyDue, newer, zatca } = useSession(),
    may = useMay(),
    role = roleOf(db),
    start = CREATE.filter(([, to, op]) => may(op) && mayOpen(role, to)),
    alone = useStore(backupDue),
    // What the chip in the header says, and where it leads. What cannot wait comes first
    [state, tone, tab]: [string, Tone, string] = SERVER
      ? !linked
        ? [UNLINKED, 'warn', 'data']
        : zatca === 'link'
          ? [NO_ZATCA, 'bad', 'zatca']
          : copyDue
            ? [AWAY, 'warn', 'data']
            : zatca
              ? [ZATCA_ENDS, 'warn', 'zatca']
              : newer
                ? [NEWER, 'ok', 'security']
                : [LINKED, 'ok', 'data']
      : alone
        ? [COPY, 'warn', 'data']
        : own
          ? [OWN, 'ok', 'data']
          : [DEMO, 'info', 'data'],
    toData = () => mayOpen(role, '/settings') && nav(`/settings?tab=${tab}`),
    urgent = alerts(db).some(a => a.tone === 'bad' || a.tone === 'warn');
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
            <Badge tone={tone} dot>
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
            { bad: 'bg-bad-bg text-bad', warn: 'bg-warn-bg text-warn', ok: 'bg-ok-bg text-ok' }[tone as string] ??
              'bg-info-bg text-info',
            // The lost connection has its own line, and a good one needs none
            (state === LINKED || state === UNLINKED) && 'hidden',
          )}
        >
          {state}
        </button>
        <Seat />
        <NewDay />
        <Cut />
        <main className="min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-5">
          <ErrorBoundary key={`${db.mode}${loc.pathname}`}>
            <Guard path={loc.pathname}>{children}</Guard>
          </ErrorBoundary>
        </main>
      </div>
      <CommandPalette open={cmd} onClose={() => setCmd(false)} />
      <Toasts />
    </div>
  );
}
