import {
  LayoutDashboard,
  Truck,
  ShoppingCart,
  Package,
  Receipt,
  Users,
  MapPinned,
  Landmark,
  UserSquare2,
  ShieldCheck,
  BarChart3,
  Sparkles,
  Settings,
  Smartphone,
  FileSpreadsheet,
  type LucideIcon,
} from 'lucide-react';
import type { Role } from '../../data/types';
import { mayOpen } from '../../lib/access';
import { OWN_ONLY } from '../../lib/own';

export interface NavItem {
  to: string;
  label: string;
}
export interface NavGroup {
  key: string;
  label: string;
  icon: LucideIcon;
  to?: string;
  items?: NavItem[];
}
export const NAV: NavGroup[] = [
  { key: 'my', label: 'تطبيقي', icon: Smartphone, to: '/my' },
  { key: 'dash', label: 'لوحة التحكم', icon: LayoutDashboard, to: '/' },
  {
    key: 'ship',
    label: 'الشحنات والتتبع',
    icon: Truck,
    items: [
      { to: '/shipments', label: 'تتبع الشحنات' },
      { to: '/shipments/list', label: 'كل الشحنات' },
    ],
  },
  {
    key: 'pur',
    label: 'المشتريات والاستيراد',
    icon: ShoppingCart,
    items: [
      { to: '/purchasing/orders', label: 'أوامر الشراء' },
      { to: '/purchasing/landed-cost', label: 'التكلفة الواصلة' },
      { to: '/purchasing/customs', label: 'الجمارك والفسح' },
      { to: '/purchasing/suppliers', label: 'الموردون' },
    ],
  },
  {
    key: 'inv',
    label: 'المخزون والمستودع',
    icon: Package,
    items: [
      { to: '/inventory/expiry', label: 'مركز الصلاحيات' },
      { to: '/inventory/picking', label: 'تجهيز الطلبات' },
      { to: '/inventory/batches', label: 'الدفعات والتتبع' },
      { to: '/inventory/products', label: 'الأصناف' },
      { to: '/inventory/warehouse', label: 'خريطة المستودع' },
      { to: '/inventory/movements', label: 'حركة المخزون' },
      { to: '/inventory/stocktake', label: 'الجرد' },
      { to: '/inventory/turnover', label: 'الدوران وحد التنبيه' },
      { to: '/inventory/receive', label: 'استلام بضاعة' },
    ],
  },
  {
    key: 'sales',
    label: 'المبيعات',
    icon: Receipt,
    items: [
      { to: '/sales/invoices', label: 'الفواتير وزاتكا' },
      { to: '/sales/pos', label: 'نقطة البيع' },
      { to: '/sales/orders', label: 'عروض الأسعار والطلبات' },
      { to: '/sales/returns', label: 'المرتجعات' },
      { to: '/sales/promotions', label: 'العروض والأسعار' },
    ],
  },
  {
    key: 'cust',
    label: 'العملاء والذمم',
    icon: Users,
    items: [
      { to: '/customers', label: 'كل العملاء' },
      { to: '/customers/leads', label: 'العملاء المحتملون' },
      { to: '/customers/branches', label: 'معارض العملاء وفروعهم' },
      { to: '/customers/collection', label: 'التحصيل والتذكير' },
    ],
  },
  {
    key: 'dist',
    label: 'التوزيع والمناديب',
    icon: MapPinned,
    items: [
      { to: '/distribution', label: 'المناديب مباشر' },
      { to: '/distribution/plan', label: 'خطة المبيعات والأهداف' },
      { to: '/distribution/visits', label: 'الزيارات والمتابعة' },
      { to: '/distribution/app', label: 'تطبيق المندوب' },
      { to: '/distribution/fleet', label: 'الأسطول' },
    ],
  },
  {
    key: 'fin',
    label: 'المالية والمحاسبة',
    icon: Landmark,
    items: [
      { to: '/finance/vouchers', label: 'سندات القبض والصرف' },
      { to: '/finance/journal', label: 'القيود اليومية' },
      { to: '/finance/accounts', label: 'دليل الحسابات' },
      { to: '/finance/trial-balance', label: 'ميزان المراجعة' },
      { to: '/finance/statements', label: 'القوائم المالية' },
      { to: '/finance/banks', label: 'البنوك والشيكات' },
      { to: '/finance/payables', label: 'ذمم الموردين' },
      { to: '/finance/vat', label: 'ضريبة القيمة المضافة' },
    ],
  },
  {
    key: 'hr',
    label: 'الموارد البشرية',
    icon: UserSquare2,
    items: [
      { to: '/hr', label: 'الموظفون' },
      { to: '/hr/payroll', label: 'الرواتب' },
      { to: '/hr/attendance', label: 'الحضور والإجازات' },
    ],
  },
  { key: 'comp', label: 'الامتثال والوثائق', icon: ShieldCheck, to: '/compliance' },
  { key: 'rep', label: 'التقارير', icon: BarChart3, to: '/reports' },
  { key: 'ai', label: 'المساعد الذكي', icon: Sparkles, to: '/assistant' },
  { key: 'imp', label: 'استيراد من إكسل', icon: FileSpreadsheet, to: '/import' },
  { key: 'set', label: 'الإعدادات والصلاحيات', icon: Settings, to: '/settings' },
];
/** The groups and pages that this role may open. A rep begins in his app, which stands in the place of the dashboard. */
export const navFor = (role: Role | undefined) =>
  NAV.map(g => ({ ...g, items: g.items?.filter(i => mayOpen(role, i.to)) })).filter(g =>
    g.items ? g.items.length : mayOpen(role, g.to!) && !(g.to === '/' && role?.id === OWN_ONLY),
  );
/** Where someone with this role begins. */
export const firstFor = (role: Role | undefined) => {
  const [g] = navFor(role);
  return g && (g.to ?? g.items![0].to);
};
export const ALL_PAGES = NAV.flatMap(g =>
  g.items ? g.items.map(i => ({ ...i, group: g.label })) : [{ to: g.to!, label: g.label, group: '' }],
);
/** The page of the reps' app that stands for this one of the big system, which is made for a wide screen. */
export function inApp(path: string, search = ''): string | undefined {
  const ask = new URLSearchParams(search),
    paper = /^\/sales\/(?:orders|quotes)\/([^/]+)$/.exec(path)?.[1],
    id = /^\/customers\/([^/]+)$/.exec(path)?.[1];
  if (paper) return `/my/orders/${paper}`;
  switch (path) {
    case '/':
    case '/distribution/visits':
      return '/my';
    case '/distribution/plan':
      return '/my/numbers';
    case '/sales/orders':
      return ask.has('new') ? `/my/order${ask.get('new') === 'quote' ? '?kind=quote' : ''}` : '/my/orders';
    case '/customers':
      return ask.has('new') ? '/my/new' : '/my/customers';
    case '/customers/leads':
      return ask.get('id') ? `/my/leads/${ask.get('id')}` : '/my/customers?show=leads';
    case '/customers/collection':
      return '/my/customers?show=late';
    case '/customers/branches':
      return;
  }
  // The statement of account and the tabs beside it are only there
  if (id && !ask.has('tab')) return `/my/customers/${id}`;
}
/** The menu entry that a page stands under: the longest address that its own begins with. A quote stands with the orders. */
export function entryOf(path: string) {
  const p = path.replace(/^\/sales\/quotes\b/, '/sales/orders');
  return ALL_PAGES.map(i => i.to)
    .filter(to => p === to || (to !== '/' && p.startsWith(`${to}/`)))
    .sort((a, b) => b.length - a.length)[0];
}
