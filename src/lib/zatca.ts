// ZATCA (FATOORA) helpers: tax numbers, the code on the paper, and a demo invoice hash chain.
// The real seal and the real chain are made on the company's server (server/zatca); the demo values below only show the flow.
export const isValidVatNo = (v: string) => /^3\d{13}3$/.test(v);
/**
 * Whether a tax number of the right form was probably mistyped: its tenth digit follows from the nine before it. The authority does
 * not publish how, and the numbers that companies print on their papers show it, so this is a hint and never a reason to refuse one.
 */
export function maybeMistyped(vatNo: string) {
  if (!isValidVatNo(vatNo) || vatNo.startsWith('39999999')) return false; // the authority's own examples
  const total = [3, 5, 7, 13, 17, 19, 23, 29, 31].reduce((s, weight, i) => s + weight * Number(vatNo[i]), 0);
  return Number(vatNo[9]) !== ((11 - (total % 11)) % 11) % 10;
}
export const MISTYPED = 'راجع الرقم، فقد يكون فيه خطأ في الكتابة';
/** Whether the law gives this customer a full tax invoice: one that the authority approves before he gets it. */
export const kindFor = (c: { vatNo?: string; fullInvoice?: boolean }) =>
  c.vatNo || c.fullInvoice ? ('standard' as const) : ('simplified' as const);

/**
 * The code on the paper: each value with its number and its length in one byte, all of it in base64. The first five say who sold, when
 * and for how much. `seal` holds the four that follow them in phase 2.
 */
export function zatcaQr(
  seller: string,
  vatNo: string,
  isoTime: string,
  total: number,
  vat: number,
  seal: (string | Uint8Array)[] = [],
) {
  let bin = '';
  for (const [i, x] of [seller, vatNo, isoTime, total.toFixed(2), vat.toFixed(2), ...seal].entries()) {
    let bytes = typeof x === 'string' ? new TextEncoder().encode(x) : x;
    // Longer than the length can say: a very long name loses its end, and no letter of it is cut in two
    for (let s = String(x); bytes.length > 255; s = s.slice(0, -1)) bytes = new TextEncoder().encode(s.slice(0, -1));
    bin += String.fromCharCode(i + 1, bytes.length, ...bytes);
  }
  return btoa(bin);
}
/** Small deterministic 256-bit style hash for the demo PIH chain (NOT cryptographic). */
export function demoHash(input: string) {
  let h1 = 0x811c9dc5,
    h2 = 0x1b873593,
    h3 = 0xcc9e2d51,
    h4 = 0x85ebca6b;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822507);
    h3 = Math.imul(h3 ^ c, 3266489909);
    h4 = Math.imul(h4 ^ c, 668265263);
  }
  const words = [h1, h2, h3, h4, h1 ^ h3, h2 ^ h4, h1 ^ h2, h3 ^ h4];
  const bytes = words.flatMap(w => [w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255]);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
export function demoUuid(seed: string) {
  const h = Array.from(demoHash(seed + 'uuid'))
    .map(c => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .replace(/[^0-9a-f]/g, '');
  const s = (h + '0'.repeat(32)).slice(0, 32);
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
}
