import type { KeyObject } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import type { Certificate } from './certificate';
import type { Paper } from './gate';
import { FIRST_HASH, seal } from './seal';
import type { EInvoice, Party } from '../../src/lib/einvoice/ubl';

const KINDS = { standard: 'لشركة', simplified: 'لمستهلك' } as const,
  TYPES = { invoice: 'فاتورة', credit: 'إشعار دائن', debit: 'إشعار مدين' } as const,
  keys = <T extends object>(x: T) => Object.keys(x) as (keyof T)[];
/** How many documents the authority wants to see before it gives the certificate for the real work. */
export const SAMPLES = keys(KINDS).length * keys(TYPES).length;
/** The customer in the authority's own examples. */
const BUYER: Party = {
  name: 'شركة نماذج فاتورة المحدودة',
  vatNo: '399999999800003',
  address: { street: 'صلاح الدين', building: '1111', plot: '', district: 'المروج', city: 'الرياض', postal: '12222' },
};

/** One document of every kind, in the company's name and with nothing real in it. */
export function* samples(
  seller: Party,
  key: KeyObject,
  certificate: Certificate,
  at: string,
): Generator<Paper & { what: string }> {
  const [date, time] = at.split('T'),
    line = { name: 'مستند فحص', qty: 2, price: 50, off: 0, net: 100, vat: 15 };
  let pih = FIRST_HASH,
    icv = 0;
  for (const kind of keys(KINDS))
    for (const type of keys(TYPES)) {
      icv++;
      const x: EInvoice = {
        ...{ kind, type, icv, pih, seller, date, supplied: date },
        no: `CHECK-${icv}`,
        uuid: randomUUID(),
        time: `${time}:00`,
        buyer: kind === 'standard' ? BUYER : undefined,
        pay: 'cash',
        ...(type === 'invoice' ? {} : { of: 'CHECK-1', reason: 'فحص الربط' }),
        lines: [line],
        net: 100,
        vat: 15,
        total: 115,
      };
      const { hash, xml } = seal(x, key, certificate);
      pih = hash;
      yield { hash, xml, uuid: x.uuid, what: `${TYPES[type]} ${KINDS[kind]}` };
    }
}
