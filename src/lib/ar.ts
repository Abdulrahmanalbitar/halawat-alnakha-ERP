/** Arabic counted nouns: 1 يوم، 2 يومان، 3-10 أيام، 11+ يوماً. */
export function arCount(n: number, [one, two, few, many]: [string, string, string, string]) {
  const a = Math.abs(Math.round(n)),
    r = a % 100,
    s = a.toLocaleString('en-US');
  if (a === 1) return one;
  if (a === 2) return two;
  if (r >= 3 && r <= 10) return `${s} ${few}`;
  return `${s} ${r >= 11 ? many : one.replace(/ واحدة?$/, '')}`;
}
export const arDays = (n: number) => arCount(n, ['يوم', 'يومين', 'أيام', 'يوماً']);
export const arInvoices = (n: number) => arCount(n, ['فاتورة', 'فاتورتين', 'فواتير', 'فاتورة']);
export const arCustomers = (n: number) => arCount(n, ['عميل', 'عميلان', 'عملاء', 'عميلاً']);
export const arVisits = (n: number) => arCount(n, ['زيارة', 'زيارتان', 'زيارات', 'زيارة']);
