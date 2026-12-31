import {
  X509Certificate,
  createHash,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { bits, der, each, latin, octets, oid, open, sequence, set, utf8 } from '../server/zatca/der';

/**
 * A stand-in for the tax authority's service on this machine, with a small certificate authority of its own. It answers the way
 * the developer manual says, and looks at the documents with its own eyes: what it checks is written here once more, and not taken
 * from the server. It cannot say whether the real one would be content; the documents were held against its published rules.
 */
type Env = 'simulation' | 'core';
interface Unit {
  env: Env;
  real: boolean;
  key: KeyObject;
  token: string;
  secret: string;
  request: string;
  vat: string;
  serial: string;
  passed: Set<string>;
}
/** One document as it came in. */
export interface Came {
  env: Env;
  way: 'check' | 'clearance' | 'reporting';
  no: string;
  uuid: string;
  hash: string;
  icv: number;
  pih: string;
  type: string;
  simplified: boolean;
  serial: string;
  xml: string;
  status: number;
  odd: string[];
}
const EC = 'secp256k1',
  UID = oid('0.9.2342.19200300.100.1.1'),
  NAMES = { ds: 'http://www.w3.org/2000/09/xmldsig#', xades: 'http://uri.etsi.org/01903/v1.3.2#' };
export const FIRST = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';
const sha = (x: string | Buffer) => createHash('sha256').update(x).digest();
/** The value that stands behind the number of a kind of name. */
const behind = (b: Buffer, id: Buffer) => {
  const at = b.indexOf(id);
  return at < 0 ? '' : open(b, at + id.length).inside.toString();
};
const inside = (xml: string, name: string) =>
  new RegExp(`<${name}(?: [^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml)?.[1]?.trim() ?? '';
const all = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}(?: [^>]*)?>([\\s\\S]*?)</${name}>`, 'g'))].map(m => m[1].trim());
const amount = (xml: string, name: string) => Number(inside(xml, name));
const near = (a: number, b: number) => Math.abs(a - b) < 0.011;
export const tlv = (qr: string) => {
  const b = Buffer.from(qr, 'base64'),
    out: Buffer[] = [];
  for (let at = 0; at < b.length; at += 2 + b[at + 1]) {
    if (b[at] !== out.length + 1) throw new Error('The code has its values in another order.');
    out.push(b.subarray(at + 2, at + 2 + b[at + 1]));
  }
  return out;
};

export async function authority() {
  const ca = generateKeyPairSync('ec', { namedCurve: EC }).privateKey,
    units: Unit[] = [],
    came: Came[] = [],
    /** How it behaves: nothing at all when it is down, a status instead of any answer, a complaint about a document, a warning. */
    mood: {
      code: string;
      down?: boolean;
      status?: number;
      refuse?: (x: Came) => string | undefined;
      warn?: string;
      /** Whom it lets in no more. */
      revoked: Set<string>;
      /** Its answer is lost on the way back. */
      lost?: boolean;
    } = { code: '123456', revoked: new Set() };

  function certify(csr: string, env: Env): Unit {
    const pem = Buffer.from(csr, 'base64').toString(),
      whole = Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64'),
      body = open(whole).inside,
      [info, , value] = each(body),
      raw = body.subarray(0, info.next),
      parts = each(info.inside),
      spki = info.inside.subarray(parts[1].next, parts[2].next),
      subject = info.inside.subarray(parts[0].next, parts[1].next),
      key = createPublicKey({ key: spki, format: 'der', type: 'spki' }),
      serial = behind(whole, oid('2.5.4.4')),
      vat = behind(whole, UID);
    if (!verify('sha256', raw, key, value.inside.subarray(1))) throw new Error('Invalid-CSR');
    if (!/^1-[^|]+\|2-[^|]+\|3-[^|]+$/.test(serial) || !/^3\d{13}3$/.test(vat)) throw new Error('Invalid-CSR');
    if (behind(whole, oid('2.5.4.12')) !== '1100' || !behind(whole, oid('2.5.4.26')) || !behind(whole, oid('2.5.4.15')))
      throw new Error('Invalid-CSR');
    if (!whole.includes(env === 'core' ? 'ZATCA-Code-Signing' : 'PREZATCA-Code-Signing')) throw new Error('Invalid-CSR');
    if (env === 'core' && whole.includes('PREZATCA')) throw new Error('Invalid-CSR');
    const day = (years: number) => {
        const d = new Date();
        d.setUTCFullYear(d.getUTCFullYear() + years);
        return der(0x18, Buffer.from(`${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`));
      },
      how = sequence(oid('1.2.840.10045.4.3.2')),
      name = (id: string, s: string, dc = false) => set(sequence(oid(id), dc ? der(0x16, Buffer.from(s)) : utf8(s))),
      facts = sequence(
        der(0xa0, der(0x02, Buffer.from([2]))),
        der(0x02, Buffer.concat([Buffer.from([0x11]), randomBytes(18)])),
        how,
        sequence(
          name('0.9.2342.19200300.100.1.25', 'local', true),
          name('0.9.2342.19200300.100.1.25', 'gov', true),
          name('2.5.4.3', 'PZEINVOICESCA9-CA'),
        ),
        sequence(day(0), day(5)),
        subject,
        spki,
        der(
          0xa3,
          sequence(
            sequence(
              oid('2.5.29.17'),
              octets(sequence(der(0xa4, sequence(set(sequence(oid('2.5.4.4'), utf8(serial))), set(sequence(UID, utf8(vat))))))),
            ),
            sequence(oid('1.3.6.1.4.1.311.20.2'), octets(latin('test'))),
          ),
        ),
      ),
      cert = sequence(facts, how, bits(sign('sha256', facts, ca))),
      unit: Unit = {
        ...{ env, key, vat, serial, real: false },
        token: Buffer.from(cert.toString('base64')).toString('base64'),
        secret: randomBytes(32).toString('base64'),
        // Too long for a number, as the real ones are
        request: `9${String(units.length).padStart(3, '0')}${Date.now()}0`,
        passed: new Set(),
      };
    units.push(unit);
    return unit;
  }
  const handed = (u: Unit) =>
    `{"requestID":${u.request},"tokenType":null,"dispositionMessage":"ISSUED","binarySecurityToken":"${u.token}","secret":"${u.secret}","errors":null}`;

  /** What is wrong with a document, in the codes of the authority where it has one. */
  function look(x: Came, unit: Unit) {
    const { xml, odd } = x,
      wrong = (when: boolean, what: string) => when && odd.push(what),
      // The seal covers the document without the parts that carry the seal; the lines they stood on stay
      bare = xml
        .replace(/^<\?xml[^>]*\?>\n/, '')
        .replace(/\n$/, '')
        .replace(/<ext:UBLExtensions>[\s\S]*<\/ext:UBLExtensions>/, '')
        .replace(/<cac:AdditionalDocumentReference>\s*<cbc:ID>QR<\/cbc:ID>[\s\S]*?<\/cac:AdditionalDocumentReference>/, '')
        .replace(/<cac:Signature>[\s\S]*?<\/cac:Signature>/, ''),
      hash = sha(bare).toString('base64'),
      seal = inside(xml, 'ds:SignatureValue'),
      cert = Buffer.from(unit.token, 'base64').toString(),
      made = Buffer.from(cert, 'base64'),
      facts = new X509Certificate(made),
      props = /<xades:SignedProperties[\s\S]*<\/xades:SignedProperties>/
        .exec(xml)![0]
        .replace('<xades:SignedProperties', `<xades:SignedProperties xmlns:xades="${NAMES.xades}"`)
        .replace(/<ds:(\w+)/g, `<ds:$1 xmlns:ds="${NAMES.ds}"`),
      digests = all(xml, 'ds:DigestValue'),
      seller = inside(xml, 'cac:AccountingSupplierParty'),
      buyer = inside(xml, 'cac:AccountingCustomerParty'),
      lines = all(xml, 'cac:InvoiceLine'),
      sums = inside(xml, 'cac:LegalMonetaryTotal'),
      net = amount(sums, 'cbc:TaxExclusiveAmount'),
      vat = Number(all(xml, 'cbc:TaxAmount').at(0)),
      total = amount(sums, 'cbc:TaxInclusiveAmount'),
      at = `${inside(xml, 'cbc:IssueDate')}T${inside(xml, 'cbc:IssueTime')}`,
      address = (who: string) =>
        /^\d{4}$/.test(inside(who, 'cbc:BuildingNumber')) &&
        /^\d{5}$/.test(inside(who, 'cbc:PostalZone')) &&
        ['cbc:StreetName', 'cbc:CitySubdivisionName', 'cbc:CityName'].every(k => inside(who, k));
    wrong(hash !== x.hash || hash !== digests[0], 'invalid-invoice-hash');
    wrong(!verify('sha256', sha(bare), unit.key, Buffer.from(seal, 'base64')), 'invalid-signature');
    wrong(inside(xml, 'ds:X509Certificate') !== cert, 'invalid-certificate');
    wrong(inside(xml, 'ds:X509SerialNumber') !== BigInt(`0x${facts.serialNumber}`).toString(), 'X509SerialNumber');
    wrong(inside(xml, 'ds:X509IssuerName') !== 'CN=PZEINVOICESCA9-CA, DC=gov, DC=local', 'X509IssuerName');
    wrong(digests[1] !== Buffer.from(sha(props).toString('hex')).toString('base64'), 'signed-properties-hashing');
    wrong(digests[2] !== Buffer.from(sha(cert).toString('hex')).toString('base64'), 'certificate-hashing');
    wrong(inside(seller, 'cbc:CompanyID') !== unit.vat, 'certificate-permissions');
    wrong(!address(seller) || !inside(seller, 'cac:PartyIdentification'), 'BR-KSA-09');
    wrong(!x.simplified && !address(buyer), 'BR-KSA-63');
    wrong(!x.simplified && !inside(buyer, 'cac:PartyTaxScheme') && !inside(buyer, 'cac:PartyIdentification'), 'BR-KSA-81');
    wrong(
      !lines.length ||
        !near(
          lines.reduce((s, l) => s + amount(l, 'cbc:LineExtensionAmount'), 0),
          net,
        ),
      'BR-CO-10',
    );
    wrong(!near(net * 0.15, vat) || !near(net + vat, total), 'BR-CO-15');
    for (const l of lines) {
      const off = amount(l, 'cbc:Amount') || 0,
        whole = amount(l, 'cbc:InvoicedQuantity') * amount(l, 'cbc:PriceAmount');
      wrong(!near(whole - off, amount(l, 'cbc:LineExtensionAmount')), 'BR-KSA-EN16931-11');
      wrong(!inside(l, 'cbc:Name'), 'BR-25');
    }
    wrong(x.type !== '388' && (!inside(xml, 'cac:BillingReference') || !inside(xml, 'cbc:InstructionNote')), 'BR-KSA-17');
    wrong(at > riyadh(), 'BR-KSA-04');
    const qr = tlv(all(xml, 'cbc:EmbeddedDocumentBinaryObject')[1]),
      says = [
        inside(seller, 'cbc:RegistrationName').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
        unit.vat,
        at,
        total.toFixed(2),
        vat.toFixed(2),
        hash,
        seal,
      ];
    wrong(
      says.some((s, i) => qr[i]?.toString() !== s),
      'QRCODE_INVALID',
    );
    wrong(!qr[7]?.equals(unit.key.export({ type: 'spki', format: 'der' })), 'QRCODE_INVALID');
    wrong(x.simplified ? !qr[8]?.equals(each(open(made).inside)[2].inside.subarray(1)) : qr.length !== 8, 'QRCODE_INVALID');
  }
  const results = (kind: 'error' | 'warning' | '', list: string[]) => ({
    validationResults: {
      infoMessages: [
        { type: 'INFO', code: 'XSD_ZATCA_VALID', category: 'XSD validation', message: 'Complied with UBL 2.1', status: 'PASS' },
      ],
      warningMessages:
        kind === 'warning' ? list.map(code => ({ type: 'WARNING', code, category: 'KSA', message: `${code}: تنبيه` })) : [],
      errorMessages:
        kind === 'error' ? list.map(code => ({ type: 'ERROR', code, category: 'KSA', message: `${code}: خطأ` })) : [],
      status: kind === 'error' ? 'ERROR' : kind === 'warning' ? 'WARNING' : 'PASS',
    },
  });

  function answer(req: IncomingMessage, body: Record<string, string>): [status: number, body?: object | string] {
    const [, place, ...rest] = req.url!.split('/'),
      env = place as Env,
      path = rest.join('/'),
      [, basic] = (req.headers.authorization ?? '').split(' '),
      [token, secret] = Buffer.from(basic ?? '', 'base64')
        .toString()
        .split(':'),
      unit = units.find(u => u.token === token && u.secret === secret && u.env === env && !mood.revoked.has(u.serial)),
      code = (c: string): [number, object] => [400, { errors: [{ code: c, message: `The ${c} is not right` }] }];
    if (req.method !== 'POST' || (env !== 'simulation' && env !== 'core')) return [404, ''];
    if (req.headers['accept-version'] !== 'V2') return [406, ''];
    if (path === 'compliance') {
      if (req.headers.otp !== mood.code) return code('Invalid-OTP');
      try {
        return [200, handed(certify(body.csr, env))];
      } catch {
        return code('Invalid-CSR');
      }
    }
    if (!unit) return [401, { status: 401, error: 'Unauthorized' }];
    if (path === 'production/csids') {
      if (unit.real || String(body.compliance_request_id) !== unit.request) return code('Invalid-ComplianceRequestId');
      if (unit.passed.size < 6) return code('Missing-ComplianceSteps');
      // The same key gets another certificate and another secret for the real work
      const real: Unit = { ...unit, real: true, secret: randomBytes(32).toString('base64'), token: recertify(unit) };
      units.push(real);
      return [200, handed(real)];
    }
    const way =
      path === 'compliance/invoices'
        ? 'check'
        : path === 'invoices/clearance/single'
          ? 'clearance'
          : path === 'invoices/reporting/single'
            ? 'reporting'
            : undefined;
    if (!way || unit.real === (way === 'check')) return [403, ''];
    if (way !== 'check' && req.headers['clearance-status'] !== (way === 'clearance' ? '1' : '0'))
      return [400, 'clearance-status'];
    const xml = Buffer.from(body.invoice, 'base64').toString(),
      type = /<cbc:InvoiceTypeCode name="(\d)(\d)\d{5}">(\d+)</.exec(xml)!,
      x: Came = {
        ...{ env, way, xml, uuid: body.uuid, hash: body.invoiceHash, serial: unit.serial, status: 200, odd: [] },
        no:
          inside(xml, 'cbc:ID') === 'urn:oasis:names:specification:ubl:signature:1'
            ? /<cbc:ProfileID>[^<]*<\/cbc:ProfileID>\s*<cbc:ID>([^<]*)</.exec(xml)![1]
            : inside(xml, 'cbc:ID'),
        icv: Number(/<cbc:ID>ICV<\/cbc:ID>\s*<cbc:UUID>(\d+)</.exec(xml)![1]),
        pih: all(xml, 'cbc:EmbeddedDocumentBinaryObject')[0],
        type: type[3],
        simplified: type[2] === '2',
      },
      before = came.find(c => c.hash === x.hash && c.status < 300);
    if (mood.status === 303 && way === 'clearance')
      return [303, { validationResults: null, message: 'Clearance is deactivated. Please use the /reporting endpoint' }];
    came.push(x);
    look(x, unit);
    if (!xml.includes(`<cbc:UUID>${x.uuid}</cbc:UUID>`)) x.odd.push('invoice-uuid');
    const complaint = way === 'check' ? undefined : mood.refuse?.(x);
    if (complaint) x.odd.push(complaint);
    const cleared = () =>
      Buffer.from(
        xml.replace(all(xml, 'cbc:EmbeddedDocumentBinaryObject')[1], Buffer.from(`approved ${x.uuid}`).toString('base64')),
      ).toString('base64');
    if (x.odd.length) {
      x.status = 400;
      return [
        400,
        {
          ...results('error', x.odd),
          [way === 'clearance' ? 'clearanceStatus' : 'reportingStatus']: way === 'clearance' ? 'NOT_CLEARED' : 'NOT_REPORTED',
        },
      ];
    }
    if (way === 'check') {
      unit.passed.add(`${x.type} ${x.simplified}`);
      return [
        200,
        {
          ...results('', []),
          reportingStatus: x.simplified ? 'REPORTED' : null,
          clearanceStatus: x.simplified ? null : 'CLEARED',
        },
      ];
    }
    if (before) {
      x.status = way === 'clearance' ? 208 : 409;
      return way === 'clearance'
        ? [208, { ...results('', []), clearanceStatus: 'CLEARED', clearedInvoice: cleared() }]
        : [409, { ...results('', []), reportingStatus: 'NOT_REPORTED' }];
    }
    x.status = mood.warn ? 202 : 200;
    return [
      x.status,
      {
        ...results(mood.warn ? 'warning' : '', mood.warn ? [mood.warn] : []),
        ...(way === 'clearance' ? { clearanceStatus: 'CLEARED', clearedInvoice: cleared() } : { reportingStatus: 'REPORTED' }),
      },
    ];
  }
  /** The certificate for the checks and the one for the real work differ in their number. */
  function recertify(u: Unit) {
    const made = Buffer.from(Buffer.from(u.token, 'base64').toString(), 'base64'),
      body = open(made).inside,
      [facts, how] = each(body),
      inner = Buffer.from(body.subarray(0, facts.next)),
      number = each(facts.inside)[1].inside,
      at = inner.indexOf(number);
    randomBytes(18).copy(inner, at + 1);
    const cert = sequence(inner, body.subarray(facts.next, how.next), bits(sign('sha256', inner, ca)));
    return Buffer.from(cert.toString('base64')).toString('base64');
  }

  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', x => parts.push(x));
    req.on('end', () => {
      if (mood.down) return void req.socket.destroy();
      const [status, body = ''] =
        mood.status && mood.status !== 303
          ? [mood.status, mood.status === 401 ? '' : '<html>Service unavailable</html>']
          : answer(req, JSON.parse(Buffer.concat(parts).toString() || '{}'));
      if (mood.lost) return void req.socket.destroy();
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body));
    });
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    units,
    came,
    mood,
    close: () =>
      new Promise<void>(done => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}
export type Authority = Awaited<ReturnType<typeof authority>>;
const riyadh = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 19);
