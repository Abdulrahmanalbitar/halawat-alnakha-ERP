import { arDays } from './ar';
import { pad } from './num';

/** All business dates are plain YYYY-MM-DD strings in the company's local calendar. */
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
export const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
/** Whether a text is a day of the calendar, written the way the books write it. */
export const isDay = (x: unknown): x is string =>
  typeof x === 'string' && /^(19|20)\d\d-\d\d-\d\d$/.test(x) && iso(parse(x)) === x;
export let TODAY = iso(new Date());
export let TODAY_DATE = parse(TODAY);
/** A moment as the books write it, such as 2027-01-14T10:30, on the calendar and the clock of this device. */
export const stamp = (ms: number) => {
  const d = new Date(ms);
  return `${iso(d)}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
};
let ahead: number | undefined;
/** The screens of the company's server go by its clock and by the time in Riyadh: a phone can be wrong, or be in another country. */
export const followClock = (msAhead?: number) => {
  ahead = msAhead;
};
/** The present moment, written the same way. */
export const rightNow = () =>
  ahead === undefined ? stamp(Date.now()) : new Date(Date.now() + ahead + 3 * 3600000).toISOString().slice(0, 16);
export const dayNow = () => rightNow().slice(0, 10);
export const timeNow = () => rightNow().slice(11);
/**
 * A page is opened for a day. The server stays open for months, so it looks at the calendar before each operation, and tells the
 * screens which day it is.
 */
export function newDay(day = iso(new Date())) {
  TODAY = day;
  TODAY_DATE = parse(day);
}
export const addDays = (s: string, n: number) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};
export const D = (offset: number) => addDays(TODAY, offset);
export const diffDays = (a: string, b: string) => Math.round((parse(a).getTime() - parse(b).getTime()) / 86400000);
export const daysFromToday = (s: string) => diffDays(s, TODAY);
export const weekday = (s: string) => parse(s).getDay(); // 5 = Friday
export const monthKey = (s: string) => s.slice(0, 7);
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return iso(new Date(y, m, 0));
};
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return monthKey(iso(new Date(y, m - 1 + n, 1)));
};
export const yearOf = (s: string) => Number(s.slice(0, 4));

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const AR_DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const monthName = (m: number) => AR_MONTHS[m];
export const dayName = (s: string) => AR_DAYS[weekday(s)];
export const fmtDate = (s?: string) => {
  if (!s) return '—';
  const d = parse(s);
  return `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
export const fmtDateShort = (s?: string) => {
  if (!s) return '—';
  const d = parse(s);
  return `${d.getDate()} ${AR_MONTHS[d.getMonth()]}`;
};
export const fmtDateNum = (s?: string) => {
  if (!s) return '—';
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
};
export const fmtMonth = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return `${AR_MONTHS[m - 1]} ${y}`;
};
const hijriFmt = (() => {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return null;
  }
})();
export const fmtHijri = (s?: string) => {
  if (!s || !hijriFmt) return '';
  return hijriFmt.format(parse(s)).replace('هـ', '').trim() + ' هـ';
};
export const relDays = (n: number) => {
  if (n === 0) return 'اليوم';
  if (n === 1) return 'غداً';
  if (n === -1) return 'أمس';
  const a = Math.abs(n);
  const unit = arDays(a);
  return n > 0 ? `بعد ${unit}` : `منذ ${unit}`;
};
