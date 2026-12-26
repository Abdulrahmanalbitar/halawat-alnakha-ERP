// Arabic "tafqit": writes an amount in words the way Saudi accounting documents do.
const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
const teens = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];
const onesF = ['', 'واحدة', 'اثنتان', 'ثلاث', 'أربع', 'خمس', 'ست', 'سبع', 'ثماني', 'تسع'];
const teensF = [
  'عشر',
  'إحدى عشرة',
  'اثنتا عشرة',
  'ثلاث عشرة',
  'أربع عشرة',
  'خمس عشرة',
  'ست عشرة',
  'سبع عشرة',
  'ثماني عشرة',
  'تسع عشرة',
];
const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const hund = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

function lt1000(n: number, fem = false) {
  const O = fem ? onesF : ones,
    T = fem ? teensF : teens;
  const h = Math.floor(n / 100),
    r = n % 100,
    p: string[] = [];
  if (h) p.push(hund[h]);
  if (r) {
    if (r < 10) p.push(O[r]);
    else if (r < 20) p.push(T[r - 10]);
    else {
      const o = r % 10,
        t = Math.floor(r / 10);
      p.push(o ? `${O[o]} و${tens[t]}` : tens[t]);
    }
  }
  return p.join(' و');
}
function scale(n: number, one: string, two: string, plural: string, acc: string) {
  if (n === 1) return one;
  if (n === 2) return two;
  const r = n % 100;
  if (n <= 10) return `${lt1000(n)} ${plural}`;
  if (r >= 11) return `${lt1000(n)} ${acc}`;
  if (r >= 3 && r <= 10) return `${lt1000(n)} ${plural}`;
  return `${lt1000(n)} ${one}`;
}
export function numberWords(n: number): string {
  if (!n) return 'صفر';
  const b = Math.floor(n / 1e9),
    m = Math.floor((n % 1e9) / 1e6),
    th = Math.floor((n % 1e6) / 1000),
    r = n % 1000,
    p: string[] = [];
  if (b) p.push(scale(b, 'مليار', 'ملياران', 'مليارات', m || th || r ? 'ملياراً' : 'مليار'));
  if (m) p.push(scale(m, 'مليون', 'مليونان', 'ملايين', th || r ? 'مليوناً' : 'مليون'));
  if (th) p.push(scale(th, 'ألف', 'ألفان', 'آلاف', r ? 'ألفاً' : 'ألف'));
  if (r) p.push(lt1000(r));
  return p.join(' و');
}
const noun = (n: number, one: string, plural: string, acc: string) => {
  const r = n % 100;
  if (r >= 3 && r <= 10) return plural;
  if (r >= 11) return acc;
  return one;
};

const CUR = {
  SAR: {
    one: 'ريال سعودي',
    two: 'ريالان سعوديان',
    pl: 'ريالات سعودية',
    acc: 'ريالاً سعودياً',
    sOne: 'هللة واحدة',
    sTwo: 'هللتان',
    sPl: 'هللات',
    sAcc: 'هللة',
    sFem: true,
  },
  USD: {
    one: 'دولار أمريكي',
    two: 'دولاران أمريكيان',
    pl: 'دولارات أمريكية',
    acc: 'دولاراً أمريكياً',
    sOne: 'سنت واحد',
    sTwo: 'سنتان',
    sPl: 'سنتات',
    sAcc: 'سنتاً',
    sFem: false,
  },
} as const;
export type CurrencyCode = keyof typeof CUR;

export function tafqit(amount: number, currency: CurrencyCode = 'SAR'): string {
  const c = CUR[currency];
  const a = Math.round(Math.abs(amount) * 100);
  const intP = Math.floor(a / 100),
    sub = a % 100;
  let w = '';
  if (intP === 1) w = `${c.one} واحد`;
  else if (intP === 2) w = c.two;
  else if (intP > 0) w = `${numberWords(intP)} ${noun(intP, c.one, c.pl, c.acc)}`;
  if (sub) {
    const sw = sub === 1 ? c.sOne : sub === 2 ? c.sTwo : `${lt1000(sub, c.sFem)} ${noun(sub, c.sAcc, c.sPl, c.sAcc)}`;
    w = w ? `${w} و${sw}` : sw;
  }
  if (!w) w = `صفر ${c.one}`;
  return `فقط ${w} لا غير`;
}
