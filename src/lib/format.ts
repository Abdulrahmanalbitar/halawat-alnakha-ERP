const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const money = (n: number) => nf2.format(n);
export const money0 = (n: number) => nf0.format(Math.round(n) || 0);
export const num = (n: number) => nf0.format(n);
export const num1 = (n: number) => nf1.format(n);
export const pct = (n: number, d = 1) => `${(Math.abs(n * 100) < 0.5 * 10 ** -d ? 0 : n * 100).toFixed(d)}%`;
export const SAR = 'ر.س';
/** 1,234,567 -> 1.23 م ; 45,300 -> 45.3 ألف */
export const compact = (n: number) => {
  const a = Math.abs(n),
    s = n < 0 ? '\u200E' : ''; // LRM keeps the minus sign in front inside Arabic text
  if (a >= 1e6) return `${s}${(n / 1e6).toFixed(a >= 1e7 ? 1 : 2)} م`;
  if (a >= 1e3) return `${s}${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)} ألف`;
  return s + nf0.format(n);
};
