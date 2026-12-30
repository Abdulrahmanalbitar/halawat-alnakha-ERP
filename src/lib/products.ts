import type { DB, Product, ProductIcon, Supplier } from '../data/types';

/** Picture and colours of each candy family, and the words in a name that point to it. */
export const LOOKS: Record<ProductIcon, { label: string; color: string; color2: string; words?: RegExp }> = {
  lollipop: { label: 'مصاصة', color: '#E5487A', color2: '#FBD5E2', words: /مصاص|لوليبوب/ },
  gum: { label: 'علكة', color: '#3FA7D6', color2: '#FFD166', words: /علك|لبان|بالون/ },
  marshmallow: { label: 'مارشميلو', color: '#F4A6C0', color2: '#FFFFFF', words: /مارشم|سوفل/ },
  wafer: { label: 'ويفر', color: '#C98B4B', color2: '#5A3217', words: /ويفر|وافر/ },
  biscuit: { label: 'بسكويت', color: '#D9A05B', color2: '#8A5A2B', words: /بسكو|كوكيز|معمول/ },
  gummy: { label: 'جيلي', color: '#5DB85B', color2: '#D9F2C4', words: /جيل|جلي|هلام/ },
  toffee: { label: 'توفي وكراميل', color: '#B5651D', color2: '#F6D7A7', words: /توف|كرام|كرم[يل]/ },
  chocolate: { label: 'شوكولا', color: '#5C3421', color2: '#D8A878', words: /شوكو|كاكاو/ },
  mint: { label: 'نعناع', color: '#2FA58B', color2: '#D7F3EC', words: /نعن|منت/ },
  delight: { label: 'راحة', color: '#D9738B', color2: '#FCE8EC', words: /راحة|حلقوم/ },
  dragee: { label: 'ملبس', color: '#8E6BC1', color2: '#F3E9FF', words: /ملبس|دراج/ },
  cotton: { label: 'غزل البنات', color: '#F28CB8', color2: '#CDE7FB', words: /غزل/ },
  halawa: { label: 'حلاوة طحينية', color: '#D8BE8A', color2: '#8C6D3B', words: /حلاوة طحين|طحين/ },
  candy: { label: 'سكاكر', color: '#E08A2E', color2: '#FDE3BE' },
};
export function guessIcon(name: string, category = ''): ProductIcon {
  const keys = Object.keys(LOOKS) as ProductIcon[];
  return keys.find(k => LOOKS[k].words?.test(name)) ?? keys.find(k => LOOKS[k].words?.test(category)) ?? 'candy';
}

/** The fields of a product card that can stay empty until someone fills them in. */
export const blankProduct = (): Product => ({
  id: '',
  name: '',
  nameEn: '',
  category: '',
  brand: '',
  supplierId: '',
  pack: '',
  unitsPerCarton: 1,
  cartonKg: 0,
  cartonCbm: 0,
  barcode: '',
  shelfLifeMonths: 12,
  priceWholesale: 0,
  priceRetail: 0,
  priceKey: 0,
  costUsd: 0,
  minStock: 10,
  icon: 'candy',
  color: LOOKS.candy.color,
  color2: LOOKS.candy.color2,
  sfdaReg: '',
  halalCert: '',
  storage: 'جاف، أقل من 25 درجة',
  hsCode: '',
  dutyRate: 0.05,
  active: true,
});
/** The next code after the highest one in use, in the same style. */
export function nextProductId(db: DB) {
  const last = db.products
    .map(p => /^(\D*)(\d+)$/.exec(p.id))
    .filter(m => !!m)
    .sort((a, b) => Number(b[2]) - Number(a[2]))[0];
  return last ? `${last[1]}${String(Number(last[2]) + 1).padStart(last[2].length, '0')}` : 'P-001';
}
/** Factories are in Syria and bill in dollars; the ones who carry, clear or insure the goods bill in riyals. */
export const blankSupplier = (kind: Supplier['kind'] = 'goods'): Supplier => ({
  id: '',
  name: '',
  kind,
  city: '',
  country: kind === 'goods' ? 'سوريا' : 'السعودية',
  currency: kind === 'goods' ? 'USD' : 'SAR',
  contact: '',
  phone: '',
  email: '',
  paymentTerms: '',
  leadDays: kind === 'goods' ? 30 : 0,
  rating: 0,
  onTimePct: 0,
  qualityPct: 0,
  since: '',
});
