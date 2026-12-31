import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

export const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const signed = (key: string, s: string) => createHmac('sha256', key).update(s).digest('base64url');

// ---------- passwords ----------
/** Slow on purpose: 32 MB of memory and three rounds for each guess, as OWASP advises for scrypt. */
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 2 ** 20 };
const stretch = (password: string, salt: Buffer) =>
  new Promise<Buffer>((done, fail) => scrypt(password.normalize('NFKC'), salt, 32, COST, (e, key) => (e ? fail(e) : done(key))));
const b64 = (b: Buffer) => b.toString('base64url');
export async function lockAway(password: string) {
  const salt = randomBytes(16);
  return ['scrypt', b64(salt), b64(await stretch(password, salt))].join('.');
}
/** Checked for a name that does not exist, so that the time an answer takes says nothing. */
const NOBODY = ['scrypt', b64(randomBytes(16)), b64(randomBytes(32))].join('.');
export async function fits(password: string, stored = NOBODY) {
  const [, salt, key] = stored.split('.');
  return timingSafeEqual(await stretch(password, Buffer.from(salt, 'base64url')), Buffer.from(key, 'base64url'));
}
const COMMON = [
  'password',
  'qwerty',
  '123456',
  '111111',
  'abc123',
  'iloveyou',
  'halawa',
  'alnakha',
  'admin',
  'riyadh',
  'welcome',
];
/** Why a password is too easy to guess, or nothing. Length counts for more than odd characters. */
export function weak(password: string, ...own: string[]) {
  const p = password.normalize('NFKC').toLowerCase(),
    names = own.flatMap(x => x.toLowerCase().split(/[\s@._-]+/)).filter(x => x.length > 3),
    rest = [...COMMON, ...names].reduce((s, x) => s.replaceAll(x, ''), p);
  if ([...p].length < 10) return 'كلمة السر 10 أحرف على الأقل';
  if (p.length > 200) return 'كلمة السر طويلة جداً';
  if (rest.length < 7 || new Set(p).size < 5) return 'كلمة السر سهلة التخمين. اكتب ثلاث كلمات لا علاقة بينها مثلاً';
}
/** A first password that is easy to read out on the phone and hard to guess: about 59 bits. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const four = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
export const readable = () => [four(), four(), four()].join('-');

// ---------- the code on the phone (RFC 6238) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const newKey = () => Array.from(randomBytes(32), b => B32[b & 31]).join('');
const bytesOf = (key: string) => {
  const bits = [...key].map(c => B32.indexOf(c).toString(2).padStart(5, '0')).join(''),
    count = Math.floor(bits.length / 8);
  return Buffer.from(Array.from({ length: count }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
};
export function codeAt(key: string, step: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', bytesOf(key)).update(msg).digest(),
    n = h.readUInt32BE(h[19] % 16) % 2 ** 31;
  return String(n % 1e6).padStart(6, '0');
}
export const stepAt = (ms: number) => Math.floor(ms / 30000);
/** The step of a code that fits now, or half a minute early or late, and was not used yet. */
export const stepOf = (key: string, code: string, used = 0, ms = Date.now()) =>
  [0, -1, 1].map(d => stepAt(ms) + d).find(s => s > used && same(codeAt(key, s), code));
