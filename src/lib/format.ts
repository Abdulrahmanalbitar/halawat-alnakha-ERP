const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Inside Arabic text a sign would move to the far side of its figure. This invisible mark (LRM) keeps it in front. */
const FRONT = '\u200E';
/** A figure that this person may not see is not a number, and shows as a dash rather than as a zero. */
const seen = (f: (n: number) => string) => (n: number) => (Number.isNaN(n) ? '—' : (n < 0 ? FRONT : '') + f(n));
export const money = seen(n => nf2.format(n));
export const money0 = seen(n => nf0.format(Math.round(n) || 0));
export const num = seen(n => nf0.format(n));
export const num1 = seen(n => nf1.format(n));
export const pct = (n: number, d = 1) => seen(x => `${(Math.abs(x * 100) < 0.5 * 10 ** -d ? 0 : x * 100).toFixed(d)}%`)(n);
/** A change, with its sign also when it is a rise. */
export function signed(n: number, show: (n: number) => string = num) {
  const t = show(n);
  return n > 0 && /[1-9]/.test(t) ? `${FRONT}+${t}` : t;
}
export const SAR = 'ر.س';
/** 1,234,567 -> 1.23 م ; 45,300 -> 45.3 ألف */
export const compact = seen(n => {
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2)} م`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)} ألف`;
  return nf0.format(n);
});
