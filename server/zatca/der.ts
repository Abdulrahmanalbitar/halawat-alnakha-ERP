/** The binary form in which certificates and the requests for them are written: a kind, a length, and what is inside. */
const size = (n: number) => (n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff]);
export const der = (kind: number, ...inside: Uint8Array[]) => {
  const all = Buffer.concat(inside);
  return Buffer.concat([Buffer.from([kind, ...size(all.length)]), all]);
};
export const sequence = (...x: Uint8Array[]) => der(0x30, ...x),
  set = (...x: Uint8Array[]) => der(0x31, ...x),
  zero = der(0x02, Buffer.from([0])),
  utf8 = (s: string) => der(0x0c, Buffer.from(s)),
  latin = (s: string) => der(0x13, Buffer.from(s, 'latin1')),
  octets = (x: Uint8Array) => der(0x04, x),
  /** Whole bytes only, so none of the bits of the last one is left over. */
  bits = (x: Uint8Array) => der(0x03, Buffer.from([0]), x);
/** The number under which a kind of name or of algorithm is registered, such as 2.5.4.3 for a common name. */
export function oid(dotted: string) {
  const [a, b, ...rest] = dotted.split('.').map(Number),
    out = [a * 40 + b];
  for (const n of rest) {
    const seven = [n & 0x7f];
    for (let left = Math.floor(n / 128); left; left = Math.floor(left / 128)) seven.unshift((left & 0x7f) | 0x80);
    out.push(...seven);
  }
  return der(0x06, Buffer.from(out));
}

/** One element: its kind, what is inside, and where the next one begins. */
export function open(b: Buffer, at = 0) {
  const n = b[at + 1],
    more = n < 0x80 ? 0 : n & 0x7f,
    from = at + 2 + more,
    length = more ? b.readUIntBE(at + 2, more) : n;
  if (!(from + length <= b.length)) throw new RangeError('The binary data ends too early.');
  return { kind: b[at], inside: b.subarray(from, from + length), next: from + length };
}
/** The elements that follow each other inside another one. */
export function each(b: Buffer) {
  const list: ReturnType<typeof open>[] = [];
  for (let at = 0; at < b.length; at = list.at(-1)!.next) list.push(open(b, at));
  return list;
}
