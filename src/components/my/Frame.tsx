import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import {
  CalendarCheck2,
  ChevronRight,
  ClipboardList,
  FileText,
  Gift,
  HandCoins,
  KeyRound,
  LayoutGrid,
  LogOut,
  MapPin,
  Monitor,
  Plus,
  Receipt,
  ShoppingCart,
  Smartphone,
  Store,
  Target,
  UserPlus,
  X,
  type LucideIcon,
} from 'lucide-react';
import { LogoMark } from '../brand';
import { QR } from '../common';
import { ErrorBoundary } from '../layout/ErrorBoundary';
import { inApp } from '../layout/nav';
import { Cut, Guard, NewDay, Seat, Toasts, leave } from '../layout/notices';
import { Avatar, cn } from '../ui';
import type { Rep } from '../../data/types';
import { SERVER, useSession } from '../../data/remote';
import { useDB, useMay, useOpens } from '../../data/store';
import { appLink } from '../../lib/platform';
import { Install } from './Install';
import { NewsToast, useNews } from './useNews';

interface Around {
  /** Where sheets open: inside the frame, so that on a computer they stay in the phone. */
  host: HTMLElement | null;
  more: () => void;
}
const Frame = createContext<Around>({ host: null, more: () => {} });
export const useFrame = () => useContext(Frame);
/** Whose phone is shown, when somebody else looks at it. */
export const Whose = createContext<Rep | undefined>(undefined);
/** The card of the rep at this screen. The frame opens the pages of the app only for an account that has one. */
export const useRep = () => {
  const db = useDB(),
    whose = useContext(Whose);
  return whose ?? db.reps.find(r => r.id === db.me.rep)!;
};

// ---------- moving about ----------
/** Back to where he came from. A page that was opened by its address has only the page above it. */
export function useBack() {
  const nav = useNavigate();
  return (parent: string) => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(parent, { replace: true }));
}

/** A sheet that is on its way out. If the next one opens at the same moment, it takes over its place in the history. */
let closing: ReturnType<typeof setTimeout> | undefined;
/** The sheet whose place in the history is being left. The browser takes a moment for that, and it must be asked only once. */
let leaving: string | undefined;
const leavePlace = (id: string) => {
  if (leaving === id) return;
  leaving = id;
  window.history.back();
};
/** Closes the open sheet and waits until its place in the history is gone, so that a new page can take the place of this one. */
export const sheetGone = () =>
  new Promise<void>(done => {
    const id: string | undefined = window.history.state?.sheet;
    if (!id) return done();
    clearTimeout(closing);
    closing = undefined;
    const gone = () => {
      if (window.history.state?.sheet === id) return;
      window.removeEventListener('popstate', gone);
      done();
    };
    window.addEventListener('popstate', gone);
    leavePlace(id);
  });
/** The phone's own back button closes a sheet and does not leave the page. */
function useBackCloses(onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const id = Math.random().toString(36).slice(2),
      mine = () => window.history.state?.sheet === id,
      state = { ...window.history.state, sheet: id };
    if (closing) {
      clearTimeout(closing);
      closing = undefined;
      window.history.replaceState(state, '');
    } else window.history.pushState(state, '');
    const back = () => !mine() && close.current(),
      key = (e: KeyboardEvent) => e.key === 'Escape' && mine() && close.current();
    window.addEventListener('popstate', back);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('popstate', back);
      window.removeEventListener('keydown', key);
      if (mine())
        closing = setTimeout(() => {
          closing = undefined;
          // A page that was opened from the sheet meanwhile stands in its place
          if (mine()) leavePlace(id);
        });
    };
  }, []);
}

/** A window that comes up from the foot of the phone, where the thumb is. */
export function Sheet({
  title,
  sub,
  children,
  footer,
  onClose,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}) {
  const { host } = useFrame();
  useBackCloses(onClose);
  if (!host) return null;
  return createPortal(
    <div className="no-print absolute inset-0 z-40 flex flex-col justify-end">
      <div className="absolute inset-0 animate-fade bg-plum-900/45" onClick={onClose} />
      <div
        role="dialog"
        aria-modal
        aria-label={typeof title === 'string' ? title : undefined}
        className="relative mx-auto flex max-h-[92%] w-full max-w-[640px] animate-sheet flex-col rounded-t-[26px] bg-white shadow-pop"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-2" />
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-2">
          <div className="min-w-0 pt-1.5">
            <div className="text-[17px] font-semibold leading-6">{title}</div>
            {sub && <div className="mt-0.5 text-[13px] leading-5 text-ink-3">{sub}</div>}
          </div>
          <button
            aria-label="إغلاق"
            onClick={onClose}
            className="-me-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 active:bg-canvas"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5', footer ? 'pb-4' : 'safe-b')}>{children}</div>
        {footer && <div className="safe-b shrink-0 border-t border-line px-5 pt-3">{footer}</div>}
      </div>
    </div>,
    host,
  );
}

// ---------- the frame ----------
const TABS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/my', label: 'يومي', icon: CalendarCheck2 },
  { to: '/my/customers', label: 'عملائي', icon: Store },
  { to: '/my/orders', label: 'الطلبات', icon: ClipboardList },
  { to: '/my/numbers', label: 'أرقامي', icon: Target },
];
const isApp = (path: string) => /^\/my(\/|$)/.test(path);

export function TabBar({ path, onAdd }: { path: string; onAdd?: () => void }) {
  const nav = useNavigate(),
    { unread } = useNews();
  const tab = ({ to, label, icon: Icon }: (typeof TABS)[number]) => {
    const on = path === to;
    return (
      <button
        key={to}
        aria-current={on ? 'page' : undefined}
        onClick={() => !on && nav(to)}
        className={cn(
          'flex h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
          on ? 'text-plum-800' : 'text-ink-3 active:text-ink',
        )}
      >
        <span
          className={cn('relative flex h-7 w-12 items-center justify-center rounded-full transition-colors', on && 'bg-plum-100')}
        >
          <Icon className="h-[21px] w-[21px]" strokeWidth={on ? 2.2 : 1.8} />
          {/* The bell stands on the first page; from the others a dot leads back to it */}
          {to === '/my' && !on && unread > 0 && (
            <span className="absolute end-2.5 top-0 h-2.5 w-2.5 rounded-full bg-gold-400 ring-2 ring-white" />
          )}
        </span>
        {label}
      </button>
    );
  };
  return (
    <nav className="no-print relative z-30 shrink-0 border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-[640px] items-center px-1">
        {TABS.slice(0, 2).map(tab)}
        {onAdd && (
          <div className="flex w-[72px] shrink-0 justify-center">
            <button
              aria-label="إضافة"
              onClick={onAdd}
              className="-mt-6 flex h-[58px] w-[58px] items-center justify-center rounded-full bg-gradient-to-b from-plum-600 to-plum-800 text-white shadow-pop ring-4 ring-white transition-transform active:scale-95"
            >
              <Plus className="h-7 w-7" />
            </button>
          </div>
        )}
        {TABS.slice(2).map(tab)}
      </div>
    </nav>
  );
}

/** How far each page was scrolled, for the way back to it. */
const scrolled = new Map<string, number>();
function Scroller({ children }: { children: ReactNode }) {
  const box = useRef<HTMLElement>(null),
    { key, pathname } = useLocation(),
    how = useNavigationType(),
    last = useRef(pathname);
  useLayoutEffect(() => {
    const el = box.current!,
      same = last.current === pathname;
    last.current = pathname;
    // Another tab or filter of the same page leaves it where it is
    if (same && how !== 'POP') return;
    const to = how === 'POP' ? (scrolled.get(key) ?? 0) : 0;
    let id = 0,
      tries = 40;
    // A page that is still being fetched is not long enough yet
    const move = () => {
      el.scrollTop = to;
      if (el.scrollTop < to - 1 && tries--) id = requestAnimationFrame(move);
    };
    move();
    return () => cancelAnimationFrame(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <main
      ref={box}
      onScroll={e => scrolled.set(key, e.currentTarget.scrollTop)}
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain print:overflow-visible"
    >
      {children}
    </main>
  );
}

/** What can be started from anywhere, with the operation it leads to. */
const ADD: { label: string; hint: string; to: string; op: string; icon: LucideIcon; look: string }[] = [
  { label: 'طلب', hint: 'بضاعة لعميل', to: '/my/order', op: 'orderSave', icon: ShoppingCart, look: 'bg-plum-100 text-plum-800' },
  { label: 'تحصيل', hint: 'سند قبض', to: '/my/collect', op: 'repCollect', icon: HandCoins, look: 'bg-ok-bg text-ok' },
  {
    label: 'زيارة الآن',
    hint: 'وصلت لعميل',
    to: '/my/visits/new',
    op: 'visitArrive',
    icon: MapPin,
    look: 'bg-gold-50 text-gold-700',
  },
  { label: 'عميل جديد', hint: 'محل أو محتمل', to: '/my/new', op: 'leadSave', icon: UserPlus, look: 'bg-info-bg text-info' },
  { label: 'عرض سعر', hint: 'قبل الطلب', to: '/my/order?kind=quote', op: 'quoteSave', icon: FileText, look: 'bg-ai-bg text-ai' },
];
const MORE: { label: string; to: string; icon: LucideIcon }[] = [
  { label: 'العروض والأسعار', to: '/sales/promotions', icon: Gift },
  { label: 'الفواتير', to: '/sales/invoices', icon: Receipt },
  { label: 'معارض العملاء وفروعهم', to: '/customers/branches', icon: Store },
];

export function MyShell({ large, children }: { large: boolean; children: ReactNode }) {
  const db = useDB(),
    may = useMay(),
    opens = useOpens(),
    nav = useNavigate(),
    { pathname, search } = useLocation(),
    to = large ? undefined : inApp(pathname, search),
    [host, setHost] = useState<HTMLElement | null>(null),
    [sheet, setSheet] = useState<'add' | 'more'>(),
    rep = db.reps.find(r => r.id === db.me.rep),
    app = isApp(pathname),
    root = !app || TABS.some(t => t.to === pathname),
    around = useMemo(() => ({ host, more: () => setSheet('more') }), [host]),
    // The sheet's own place in the history becomes the page that is chosen in it
    go = (to: string) => {
      setSheet(undefined);
      nav(to, { replace: true });
    };
  // The strip of the phone above the page takes the colour of the page's head
  const dark = TABS.some(t => t.to === pathname);
  useEffect(() => {
    const strip = document.querySelector('meta[name="theme-color"]'),
      was = strip?.getAttribute('content');
    if (large || !strip || !was) return;
    strip.setAttribute('content', dark ? '#4A1A43' : '#F5F4F7');
    return () => strip.setAttribute('content', was);
  }, [large, dark]);
  const phone = (
    <div
      ref={setHost}
      className={cn(
        'my-app relative flex w-full flex-col overflow-hidden bg-canvas print:block print:h-auto print:overflow-visible',
        large ? 'h-full rounded-[34px]' : 'h-dvh',
      )}
    >
      <Seat />
      <NewDay />
      <Cut />
      <Frame.Provider value={around}>
        {app && !rep ? (
          <Unlinked />
        ) : (
          <Scroller>
            {!app && <PlainBar />}
            <div className={app ? 'mx-auto grid min-h-full max-w-[640px] grid-cols-[minmax(0,1fr)]' : 'px-4 pb-8 pt-1'}>
              <ErrorBoundary key={pathname}>
                {to ? <Navigate to={to} replace /> : <Guard path={pathname}>{children}</Guard>}
              </ErrorBoundary>
            </div>
          </Scroller>
        )}
        {root && <TabBar path={pathname} onAdd={rep && ADD.some(x => may(x.op)) ? () => setSheet('add') : undefined} />}
        {sheet === 'add' && (
          <Sheet title="ماذا تسجل؟" onClose={() => setSheet(undefined)}>
            <div className="grid grid-cols-2 gap-3">
              {ADD.filter(x => may(x.op)).map(({ label, hint, to, icon: Icon, look }) => (
                <button
                  key={to}
                  onClick={() => go(to)}
                  className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3.5 text-right shadow-card active:bg-canvas"
                >
                  <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', look)}>
                    <Icon className="h-[22px] w-[22px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{label}</span>
                    <span className="block text-xs text-ink-3">{hint}</span>
                  </span>
                </button>
              ))}
            </div>
          </Sheet>
        )}
        {sheet === 'more' && (
          <Sheet
            title={
              <span className="flex items-center gap-3">
                <Avatar text={rep?.avatar || db.me.avatar} color={rep?.color} size={42} />
                <span className="min-w-0">
                  <span className="block truncate">{db.me.name}</span>
                  <span className="block truncate text-[13px] font-normal text-ink-3">
                    {[db.me.title, rep?.territory].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </span>
            }
            onClose={() => setSheet(undefined)}
          >
            <Install className="mb-2" />
            <div className="divide-y divide-line">
              {MORE.filter(x => opens(x.to)).map(x => (
                <MenuRow key={x.to} {...x} onClick={() => go(x.to)} />
              ))}
              {SERVER && <MenuRow label="حسابي: كلمة السر والأجهزة" icon={KeyRound} onClick={() => go('/account')} />}
              {SERVER && <MenuRow label="خروج" icon={LogOut} bad onClick={leave} />}
            </div>
          </Sheet>
        )}
      </Frame.Provider>
    </div>
  );
  return (
    <>
      {large ? <Desk>{phone}</Desk> : phone}
      <NewsToast />
      <Toasts top={!large} />
    </>
  );
}
const MenuRow = ({
  label,
  icon: Icon,
  bad,
  onClick,
}: {
  label: string;
  icon: LucideIcon;
  bad?: boolean;
  onClick: () => void;
}) => (
  <button
    onClick={onClick}
    className={cn('flex h-[52px] w-full items-center gap-3 text-[15px] active:bg-canvas', bad ? 'text-bad' : 'text-ink')}
  >
    <Icon className={cn('h-5 w-5', !bad && 'text-ink-3')} strokeWidth={1.8} />
    {label}
  </button>
);

/** Above a page of the big system, which has a heading of its own. */
function PlainBar() {
  const back = useBack(),
    { more } = useFrame();
  return (
    <div className="no-print sticky top-0 z-20 flex h-12 items-center justify-between bg-canvas/95 px-2 backdrop-blur">
      <button
        onClick={() => back('/my')}
        className="flex h-11 items-center gap-1 rounded-full pe-4 ps-1.5 text-[15px] font-medium text-plum-800 active:bg-plum-50"
      >
        <ChevronRight className="h-6 w-6" />
        رجوع
      </button>
      <button
        aria-label="المزيد"
        onClick={more}
        className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 active:bg-plum-50"
      >
        <LayoutGrid className="h-[21px] w-[21px]" strokeWidth={1.8} />
      </button>
    </div>
  );
}

/** An account of a rep that nobody has tied to his card yet: there is nothing that he could see. */
const Unlinked = () => (
  <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center">
    <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-plum-700 shadow-card">
      <Smartphone className="h-7 w-7" />
    </span>
    <div className="mt-4 text-[17px] font-semibold">حسابك غير مربوط ببطاقة مندوب</div>
    <p className="mt-1.5 text-sm leading-6 text-ink-3">
      اطلب من مدير النظام أن يفتح «المستخدمون» في الإعدادات، ويختار بطاقتك في حسابك. بعدها يظهر هنا عملاؤك وزياراتك.
    </p>
    {SERVER && (
      <button onClick={leave} className="mt-5 h-11 rounded-full border border-line-2 bg-white px-6 text-[15px] font-medium">
        خروج
      </button>
    )}
  </div>
);

/** Where a phone opens the app: on the company's server each rep signs in, in the demo it is the app of this one. */
export const useAppLink = (repId = '') =>
  appLink(
    SERVER ? '/my' : `/distribution/app?open=${repId}`,
    useSession(s => s.at),
  );
/** On a computer the app stands in the middle as it looks on the phone, with the way to put it there. */
function Desk({ children }: { children: ReactNode }) {
  const nav = useNavigate(),
    opens = useOpens(),
    link = useAppLink(useDB().me.rep);
  return (
    <div className="flex h-dvh items-center justify-center gap-12 overflow-hidden bg-gradient-to-br from-lilac-100 via-canvas to-plum-100 p-6 print:block print:h-auto print:bg-none print:p-0">
      <div className="h-full max-h-[880px] w-[430px] shrink-0 rounded-[44px] bg-ink p-2.5 shadow-pop print:h-auto print:w-full print:bg-transparent print:p-0">
        {children}
      </div>
      <div className="no-print w-[300px]">
        <LogoMark size={46} />
        <div className="mt-4 text-xl font-semibold">تطبيق المندوب</div>
        <p className="mt-1.5 text-sm leading-6 text-ink-2">هكذا يظهر على الجوال. كل ما يُسجل فيه يصل النظام في لحظته.</p>
        {link && (
          <div className="mt-5 flex items-center gap-4 rounded-2xl border border-line bg-white p-4 shadow-card">
            <QR text={link} size={92} />
            <div className="text-sm leading-6 text-ink-2">وجّه كاميرا الجوال إلى الرمز ليفتح التطبيق عليه.</div>
          </div>
        )}
        {opens('/customers') && (
          <button
            onClick={() => nav('/customers')}
            className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-plum-700 hover:underline"
          >
            <Monitor className="h-4 w-4" />
            الشاشات الكاملة على الكمبيوتر
          </button>
        )}
      </div>
    </div>
  );
}
