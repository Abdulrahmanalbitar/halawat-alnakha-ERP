// Barcodes a scanner can read, as a string of 1 (bar) and 0 (space).

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const invert = (s: string) => s.replace(/[01]/g, c => (c === '0' ? '1' : '0'));

/** The 13th digit of a retail barcode, from the first 12. */
export const eanCheck = (first12: string) =>
  (10 - ([...first12].reduce((s, x, i) => s + Number(x) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
export const withCheck = (first12: string) => first12 + eanCheck(first12);
export const isEan13 = (code: string) => /^\d{13}$/.test(code) && eanCheck(code.slice(0, 12)) === Number(code[12]);

function ean13(code: string) {
  const d = [...code].map(Number);
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += PARITY[d[0]][i - 1] === 'L' ? L[d[i]] : [...invert(L[d[i]])].reverse().join('');
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += invert(L[d[i]]);
  return bits + '101';
}

/** Code 128: the widths of bar, space, bar, space, bar, space for each of the 103 values, then the three starts and the stop. */
const C128 =
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(
    ' ',
  );
const START_B = 104,
  STOP = 106;
function code128(text: string) {
  const values = [START_B, ...[...text].map(c => c.charCodeAt(0) - 32)],
    check = values.reduce((s, v, i) => s + v * (i || 1), 0) % 103;
  return [...values, check, STOP].map(v => [...C128[v]].map((w, i) => (i % 2 ? '0' : '1').repeat(Number(w))).join('')).join('');
}

/** A product with a retail barcode gets that one. Any other code, such as the company's own item number, is drawn as Code 128. */
export function barcodeBits(code: string) {
  if (isEan13(code)) return ean13(code);
  return /^[\x20-\x7e]+$/.test(code) ? code128(code) : '';
}
