import { crc32, deflateRawSync } from 'node:zlib';

export interface Packed {
  name: string;
  /** Such as 2027-01-14T10:30:00. */
  at: string;
  body: Buffer;
}
const short = (...n: number[]) => {
    const b = Buffer.alloc(n.length * 2);
    n.forEach((x, i) => b.writeUInt16LE(x, i * 2));
    return b;
  },
  long = (...n: number[]) => {
    const b = Buffer.alloc(n.length * 4);
    n.forEach((x, i) => b.writeUInt32LE(x, i * 4));
    return b;
  };
/** Time and date in the two halves of MS-DOS, which a ZIP still has. */
const stamp = (at: string) => {
  const [y, m, d, h, min, s] = at.split(/[-T:]/).map(Number);
  return short((h << 11) | (min << 5) | (s >> 1), ((y - 1980) << 9) | (m << 5) | d);
};
const UTF8 = 0x0800,
  DEFLATED = 8,
  VERSION = 20;

/** A ZIP that every computer opens, piece by piece, so that a year of files does not have to be in memory at once. */
export function* zip(files: Iterable<Packed>): Generator<Buffer> {
  const index: Buffer[] = [];
  let at = 0;
  for (const { name, at: day, body } of files) {
    const title = Buffer.from(name),
      data = deflateRawSync(body),
      facts = Buffer.concat([
        short(VERSION, UTF8, DEFLATED),
        stamp(day),
        long(crc32(body), data.length, body.length),
        short(title.length, 0),
      ]);
    yield Buffer.concat([long(0x04034b50), facts, title, data]);
    index.push(Buffer.concat([long(0x02014b50), short(VERSION), facts, short(0, 0, 0), long(0, at), title]));
    at += 4 + facts.length + title.length + data.length;
  }
  const list = Buffer.concat(index);
  yield Buffer.concat([list, long(0x06054b50), short(0, 0, index.length, index.length), long(list.length, at), short(0)]);
}
