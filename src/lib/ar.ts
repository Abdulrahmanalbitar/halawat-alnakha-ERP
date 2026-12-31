/** Arabic counted nouns: 1 يوم، 2 يومان، 3-10 أيام، 11+ يوماً. */
export function arCount(n: number, [one, two, few, many]: [string, string, string, string]) {
  const a = Math.abs(Math.round(n)),
    r = a % 100,
    s = a.toLocaleString('en-US');
  if (a === 1) return one;
  if (a === 2) return two;
  if (r >= 3 && r <= 10) return `${s} ${few}`;
  return `${s} ${r >= 11 ? many : one.replace(/ واحدة?(?= |$)/, '')}`;
}
/** `of`: the count comes after a preposition or another noun, which changes the dual: صنفان، في صنفين. */
const noun = (one: string, two: string, few: string, many: string) => (n: number, of?: 'of') =>
  arCount(n, [one, of ? two.replace(/ان$/, 'ين') : two, few, many]);
export const arDays = noun('يوم', 'يومين', 'أيام', 'يوماً');
export const arMinutes = noun('دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
export const arHours = noun('ساعة', 'ساعتين', 'ساعات', 'ساعة');
export const arInvoices = noun('فاتورة', 'فاتورتين', 'فواتير', 'فاتورة');
export const arCustomers = noun('عميل', 'عميلان', 'عملاء', 'عميلاً');
/** «3 عملاء عليهم», with the amount after it. */
export const arOwing = (n: number) => arCount(n, ['عميل واحد عليه', 'عميلان عليهما', 'عملاء عليهم', 'عميلاً عليهم']);
export const arVisits = noun('زيارة', 'زيارتان', 'زيارات', 'زيارة');
export const arCartons = noun('كرتونة', 'كرتونتين', 'كراتين', 'كرتونة');
export const arItems = noun('صنف', 'صنفان', 'أصناف', 'صنفاً');
/** The same count where it stands alone and no words follow it. */
export const arItemsAlone = noun('صنف واحد', 'صنفان', 'أصناف', 'صنفاً');
export const arReps = noun('مندوب', 'مندوبان', 'مناديب', 'مندوباً');
export const arEmployees = noun('موظف', 'موظفان', 'موظفين', 'موظفاً');
export const arBatches = noun('دفعة', 'دفعتان', 'دفعات', 'دفعة');
export const arOrders = noun('طلب', 'طلبان', 'طلبات', 'طلباً');
export const arQuotes = noun('عرض سعر', 'عرضا سعر', 'عروض أسعار', 'عرض سعر');
/** The word beside a count in large print: 1 دفعة، 5 دفعات، 12 دفعة. */
const word = (one: string, few: string) => (n: number) => (n % 100 >= 3 && n % 100 <= 10 ? few : one);
export const batchWord = word('دفعة', 'دفعات');
export const itemWord = word('صنف', 'أصناف');
export const truckWord = word('شاحنة', 'شاحنات');
export const cartonWord = word('كرتونة', 'كراتين');
