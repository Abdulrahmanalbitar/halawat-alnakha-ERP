import type { CreditPaper, Customer, CustomerType, DB, Product } from '../data/types';
import { CITIES } from '../data/geo/cities';
import { CREDIT_PAPERS } from './plan';
import { TODAY } from './dates';
import { pad } from './num';
import { phoneKey, plain } from './words';

export const CUSTOMER_TYPES: CustomerType[] = [
  'بقالة',
  'تموينات',
  'سوبرماركت',
  'هايبر ماركت',
  'معرض حلويات',
  'جملة',
  'متجر إلكتروني',
  'محطة وقود',
  'مقصف مدرسي',
  'صيدلية',
  'شركة',
  'مؤسسة',
];
export const CUSTOMER_STATUS: Record<Customer['status'], { label: string; tone: 'ok' | 'bad' | 'info' | 'gold' }> = {
  active: { label: 'نشط', tone: 'ok' },
  new: { label: 'جديد', tone: 'info' },
  review: { label: 'قيد المراجعة', tone: 'gold' },
  hold: { label: 'موقوف آجل', tone: 'bad' },
};
/** The price of an item on a customer's list. */
export const priceFor = (p: Product | undefined, c?: Pick<Customer, 'priceList'>) =>
  !p ? 0 : c?.priceList === 'key' ? p.priceKey : c?.priceList === 'retail' ? p.priceRetail : p.priceWholesale;
/** How much of its shelf life an item must still have when it reaches the customer. */
export const SHELF_RULES = [
  [0, 'لا يشترط'],
  [33, 'ثلث عمر المنتج'],
  [50, 'نصف عمر المنتج'],
  [66, 'ثلثا عمر المنتج'],
] as const;
export const shelfRule = (pct: number) => (pct ? `${pct}% من العمر على الأقل` : 'لا يشترط');
export const PRICE_LIST: Record<Customer['priceList'], string> = { key: 'هايبر وجملة', wholesale: 'جملة', retail: 'تجزئة' };
export const defaultPriceList = (t: CustomerType): Customer['priceList'] =>
  t === 'هايبر ماركت' || t === 'جملة' ? 'key' : t === 'بقالة' || t === 'محطة وقود' ? 'retail' : 'wholesale';

export const blankCustomer = (type: CustomerType = 'بقالة'): Omit<Customer, 'id' | 'lat' | 'lon'> => ({
  name: '',
  type,
  city: 'الرياض',
  district: '',
  repId: '',
  creditLimit: 0,
  termsDays: 0,
  phone: '',
  contact: '',
  priceList: defaultPriceList(type),
  minShelfPct: type === 'هايبر ماركت' ? 66 : 0,
  status: 'active',
  since: TODAY,
  visitDays: [0, 3],
  papers: [],
});

/** A customer in a list: two shops can share a name, so the place comes with it. */
export const customerLabel = (c: Pick<Customer, 'name' | 'district' | 'city'>) =>
  [c.name, c.district || c.city].filter(Boolean).join(' · ');

/** Walk-in cash sales are booked on this customer, so it is not listed among the real ones. */
export const WALK_IN = 'C-0001';
/** A rep has the names of some who are not his any more. They stand on his old papers and in no list. */
export const realCustomers = (db: DB) => db.customers.filter(c => c.id !== WALK_IN && !c.guest);
/** The next code after the highest one in use (and the ones in `also`), as wide as the codes the company already writes. */
export function nextCustomerId(db: DB, also: string[] = []) {
  const used = [...realCustomers(db).map(c => c.id), ...also].flatMap(id => /^C-(\d+)$/.exec(id)?.[1] ?? []),
    wide = Math.max(...used.map(x => x.length), used.length ? 0 : 4);
  return `C-${pad(Math.max(used.length ? 0 : 1, ...used.map(Number)) + 1, wide)}`;
}

/** Where to draw a customer: near a neighbour in the same district, else in the middle of the city. */
export function placeOf(db: DB, city: string, district: string) {
  const near = db.customers.find(c => c.city === city && c.district === district && c.id !== WALK_IN);
  if (near) return { lat: near.lat + 0.002, lon: near.lon + 0.002 };
  const [lat, lon] = CITIES[city] ?? CITIES['الرياض'];
  return { lat, lon };
}
export const missingPapers = (c: Pick<Customer, 'papers'>) =>
  (Object.keys(CREDIT_PAPERS) as CreditPaper[]).filter(k => !c.papers?.includes(k));

/** A WhatsApp address for a Saudi mobile number, or nothing when the number is not complete. */
export function whatsapp(phone: string, text: string) {
  const d = phone.replace(/\D/g, ''),
    n = d.startsWith('966') ? d : d.startsWith('0') ? `966${d.slice(1)}` : `966${d}`;
  return /^9665\d{8}$/.test(n) ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : undefined;
}
/** Accounts that may be the same shop entered twice: the same name, phone, tax number or registration. */
export function twinsOf(
  list: Customer[],
  c: Pick<Customer, 'name'> & Partial<Pick<Customer, 'id' | 'phone' | 'vatNo' | 'crNo'>>,
) {
  const name = plain(c.name),
    phone = phoneKey(c.phone);
  return list.filter(
    x =>
      x.id !== c.id &&
      ((name && plain(x.name) === name) ||
        (phone && phoneKey(x.phone) === phone) ||
        (c.vatNo && x.vatNo === c.vatNo) ||
        (c.crNo && x.crNo === c.crNo)),
  );
}
