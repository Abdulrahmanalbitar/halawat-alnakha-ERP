import { X509Certificate, createHash, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { bits, der, each, latin, octets, oid, open, sequence, set, utf8, zero } from './der';

export type Env = 'simulation' | 'production';
/** The kind of certificate that is asked for, by the name it has at the authority. */
const TEMPLATE: Record<Env, string> = { simulation: 'PREZATCA-Code-Signing', production: 'ZATCA-Code-Signing' };
const VAT_NO = oid('0.9.2342.19200300.100.1.1');

/** Who asks for a certificate. The authority takes at most 64 bytes for each of these, and an Arabic letter has two. */
export interface Asking {
  env: Env;
  /** Name of the unit, and its number: `1-maker|2-model|3-number`. */
  unit: string;
  serial: string;
  /** The company, its branch (a VAT group writes the tax number of the member here), its place and its trade. */
  company: string;
  branch: string;
  place: string;
  trade: string;
  vatNo: string;
}
const fitted = (s: string) => {
  let out = s.trim();
  while (Buffer.byteLength(out) > 64) out = out.slice(0, -1);
  return out.trim();
};
export const newKey = () => generateKeyPairSync('ec', { namedCurve: 'secp256k1' }).privateKey;
/** The request that the authority turns into a certificate for this key, as its service takes it. */
export function request(x: Asking, key: KeyObject) {
  const name = (id: string, value: Buffer) => set(sequence(oid(id), value)),
    text = (id: string, s: string) => name(id, utf8(fitted(s))),
    unit = sequence(
      text('2.5.4.4', x.serial),
      set(sequence(VAT_NO, utf8(x.vatNo))),
      // This unit issues both kinds of invoices, for companies and for consumers
      text('2.5.4.12', '1100'),
      text('2.5.4.26', x.place),
      text('2.5.4.15', x.trade),
    ),
    extra = sequence(
      sequence(oid('1.3.6.1.4.1.311.20.2'), octets(latin(TEMPLATE[x.env]))),
      sequence(oid('2.5.29.17'), octets(sequence(der(0xa4, unit)))),
    ),
    info = sequence(
      zero,
      sequence(name('2.5.4.6', latin('SA')), text('2.5.4.11', x.branch), text('2.5.4.10', x.company), text('2.5.4.3', x.unit)),
      createPublicKey(key).export({ type: 'spki', format: 'der' }),
      der(0xa0, sequence(oid('1.2.840.113549.1.9.14'), set(extra))),
    ),
    whole = sequence(info, sequence(oid('1.2.840.10045.4.3.2')), bits(sign('sha256', info, key)));
  return Buffer.from(pem('CERTIFICATE REQUEST', whole)).toString('base64');
}
const pem = (what: string, b: Buffer) =>
  `-----BEGIN ${what}-----\n${b.toString('base64').replace(/.{64}(?=.)/g, '$&\n')}\n-----END ${what}-----\n`;

export interface Certificate {
  /** As it goes into each document. */
  text: string;
  /** The hash of that text, the way the authority writes it. */
  hash: string;
  issuer: string;
  serial: string;
  /** What the code on a simplified invoice carries: the public key, and the authority's seal over it. */
  key: Buffer;
  seal: Buffer;
  vatNo?: string;
  /** The last moment it is good for. */
  ends: Date;
}
/** Reads the certificate in the answer of the authority, which writes it in base64 twice. */
export function readCertificate(token: string): Certificate {
  const once = Buffer.from(token, 'base64'),
    whole = once[0] === 0x30 ? once : Buffer.from(once.toString('latin1'), 'base64'),
    text = whole.toString('base64'),
    x = new X509Certificate(whole),
    seal = each(open(whole).inside)[2].inside.subarray(1),
    at = whole.indexOf(VAT_NO);
  return {
    text,
    hash: Buffer.from(createHash('sha256').update(text).digest('hex')).toString('base64'),
    issuer: x.issuer.split('\n').reverse().join(', '),
    serial: BigInt(`0x${x.serialNumber}`).toString(),
    key: x.publicKey.export({ type: 'spki', format: 'der' }),
    seal,
    vatNo: at < 0 ? undefined : open(whole, at + VAT_NO.length).inside.toString(),
    ends: new Date(x.validTo),
  };
}
