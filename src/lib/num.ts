export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const sum = (a: number[]) => r2(a.reduce((s, x) => s + x, 0));
export const sumBy = <T>(a: readonly T[], f: (x: T) => number) => r2(a.reduce((s, x) => s + f(x), 0));
export const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
export const groupBy = <T, K extends string | number>(a: readonly T[], f: (x: T) => K) => {
  const m = {} as Record<K, T[]>;
  for (const x of a) (m[f(x)] ||= []).push(x);
  return m;
};
export const pad = (n: number, w: number) => String(n).padStart(w, '0');
/** Converts Arabic-Indic and Persian digits and the Arabic decimal separator to a JS number string. */
export const normalizeDigits = (s: string) =>
  s
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[٫]/g, '.')
    .replace(/[٬,]/g, '');
/** What is typed in a number box: a number, '' while it is empty, or undefined when it cannot be read as one, such as 15o0. */
export function readNumber(
  typed: string,
  { whole, signed, most = whole ? 1e6 : 1e9 }: { whole?: boolean; signed?: boolean; most?: number } = {},
): number | '' | undefined {
  const t = normalizeDigits(typed).replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  if (!t) return '';
  const n = (signed ? /^-?(\d+\.?\d*|\.\d+)$/ : /^(\d+\.?\d*|\.\d+)$/).test(t) ? Number(t) : NaN;
  return Math.abs(n) <= most && (!whole || Number.isInteger(n)) ? n : undefined;
}
