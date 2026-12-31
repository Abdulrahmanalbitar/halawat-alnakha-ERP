import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, openSync, readSync, renameSync, rmSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

/**
 * A copy that leaves the server is packed and closed with a key, because the company's file holds its books and what people enter
 * with. In it: the mark, the salt, the nonce, the packed file closed with AES-256-GCM, and the seal of 16 bytes at the end.
 */
const MARK = Buffer.from('HNCOPY1\n'),
  HEAD = MARK.length + 16 + 12,
  SEAL = 16;
/** The key is read from paper, so capitals and spaces do not count. */
const stretch = (key: string, salt: Buffer) =>
  scryptSync(key.toLowerCase().replace(/[^a-z0-9]/g, ''), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 2 ** 20 });

/** The file appears under its name only when all of it is on the disk, so half a copy never looks like a copy. */
async function whole(to: string, write: (draft: string) => Promise<void>) {
  const draft = `${to}.part`;
  try {
    await write(draft);
    renameSync(draft, to);
  } catch (e) {
    rmSync(draft, { force: true });
    throw e;
  }
}
export const closeParcel = (file: string, to: string, key: string) =>
  whole(to, draft => {
    const salt = randomBytes(16),
      nonce = randomBytes(12),
      lock = createCipheriv('aes-256-gcm', stretch(key, salt), nonce);
    return pipeline(
      createReadStream(file),
      createGzip(),
      lock,
      async function* (closed: AsyncIterable<Buffer>) {
        yield Buffer.concat([MARK, salt, nonce]);
        yield* closed;
        yield lock.getAuthTag();
      },
      createWriteStream(draft, { flush: true }),
    );
  });
/** Throws when the key is not the one it was closed with, or when anything in the parcel changed. */
export const openParcel = (file: string, to: string, key: string) =>
  whole(to, draft => {
    const { size } = statSync(file),
      head = Buffer.alloc(HEAD),
      seal = Buffer.alloc(SEAL),
      fd = openSync(file, 'r');
    readSync(fd, head, 0, HEAD, 0);
    readSync(fd, seal, 0, SEAL, Math.max(0, size - SEAL));
    closeSync(fd);
    if (size <= HEAD + SEAL || !head.subarray(0, MARK.length).equals(MARK)) throw new Error('This is not a copy of the system.');
    const salt = head.subarray(MARK.length, MARK.length + 16),
      lock = createDecipheriv('aes-256-gcm', stretch(key, salt), head.subarray(MARK.length + 16)).setAuthTag(seal);
    return pipeline(
      createReadStream(file, { start: HEAD, end: size - SEAL - 1 }),
      lock,
      createGunzip(),
      createWriteStream(draft, { flush: true }),
    );
  });
