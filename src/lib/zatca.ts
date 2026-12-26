// ZATCA (FATOORA) helpers: TLV QR payload, VAT number validation, and a demo invoice hash chain.
// Phase 2 needs the real cryptographic stamp from the taxpayer's CSID; the demo values below only show the flow.
export const isValidVatNo = (v: string) => /^3\d{13}3$/.test(v);

function tlv(tag: number, value: string) {
  const bytes = new TextEncoder().encode(value);
  return [tag, bytes.length, ...bytes];
}
/** Simplified-invoice QR (tags 1-5) encoded as base64 TLV, as the FATOORA spec requires. */
export function zatcaQr(seller: string, vatNo: string, isoTime: string, total: number, vat: number) {
  const arr = [...tlv(1, seller), ...tlv(2, vatNo), ...tlv(3, isoTime), ...tlv(4, total.toFixed(2)), ...tlv(5, vat.toFixed(2))];
  let bin = '';
  for (const b of arr) bin += String.fromCharCode(b);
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
