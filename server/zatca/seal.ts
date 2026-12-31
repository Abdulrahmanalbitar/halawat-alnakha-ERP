import { createHash, sign, type KeyObject } from 'node:crypto';
import type { Certificate } from './certificate';
import { ubl, type EInvoice } from '../../src/lib/einvoice/ubl';
import { file, tag, write } from '../../src/lib/einvoice/xml';
import { zatcaQr } from '../../src/lib/zatca';

const DS = 'http://www.w3.org/2000/09/xmldsig#',
  XADES = 'http://uri.etsi.org/01903/v1.3.2#',
  SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256',
  C14N = 'http://www.w3.org/2006/12/xml-c14n11',
  UBL = 'urn:oasis:names:specification:ubl:',
  /** How deep the signed properties stand in the document. Their hash covers the spaces before them. */
  DEEP = 9;
/** What the first document of a unit writes down as the one before it: the hash of a zero. */
export const FIRST_HASH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';
const sha = (s: string) => createHash('sha256').update(s).digest();

/** Who sealed the document, with which certificate and when. The hash of it is taken with the names of its spaces written out. */
function properties(c: Certificate, at: string, spaces: boolean) {
  const ds = spaces ? { 'xmlns:ds': DS } : undefined,
    method = { ...ds, Algorithm: SHA256 };
  return tag(
    'xades:SignedProperties',
    [
      tag('xades:SignedSignatureProperties', [
        tag('xades:SigningTime', at),
        tag('xades:SigningCertificate', [
          tag('xades:Cert', [
            tag('xades:CertDigest', [tag('ds:DigestMethod', '', method), tag('ds:DigestValue', c.hash, ds)]),
            tag('xades:IssuerSerial', [tag('ds:X509IssuerName', c.issuer, ds), tag('ds:X509SerialNumber', c.serial, ds)]),
          ]),
        ]),
      ]),
    ],
    { ...(spaces ? { 'xmlns:xades': XADES } : {}), Id: 'xadesSignedProperties' },
  );
}
function signature(c: Certificate, hash: string, value: string, at: string) {
  const without = (what: string) =>
      tag('ds:Transform', [tag('ds:XPath', `not(//ancestor-or-self::${what})`)], {
        Algorithm: 'http://www.w3.org/TR/1999/REC-xpath-19991116',
      }),
    method = tag('ds:DigestMethod', '', { Algorithm: SHA256 }),
    signed = Buffer.from(sha(write(properties(c, at, true), { deep: DEEP, short: true })).toString('hex')).toString('base64');
  return tag('ext:UBLExtensions', [
    tag('ext:UBLExtension', [
      tag('ext:ExtensionURI', `${UBL}dsig:enveloped:xades`),
      tag('ext:ExtensionContent', [
        tag(
          'sig:UBLDocumentSignatures',
          [
            tag('sac:SignatureInformation', [
              tag('cbc:ID', `${UBL}signature:1`),
              tag('sbc:ReferencedSignatureID', `${UBL}signature:Invoice`),
              tag(
                'ds:Signature',
                [
                  tag('ds:SignedInfo', [
                    tag('ds:CanonicalizationMethod', '', { Algorithm: C14N }),
                    tag('ds:SignatureMethod', '', { Algorithm: 'http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256' }),
                    tag(
                      'ds:Reference',
                      [
                        tag('ds:Transforms', [
                          without('ext:UBLExtensions'),
                          without('cac:Signature'),
                          without("cac:AdditionalDocumentReference[cbc:ID='QR']"),
                          tag('ds:Transform', '', { Algorithm: C14N }),
                        ]),
                        method,
                        tag('ds:DigestValue', hash),
                      ],
                      { Id: 'invoiceSignedData', URI: '' },
                    ),
                    tag('ds:Reference', [method, tag('ds:DigestValue', signed)], {
                      Type: 'http://www.w3.org/2000/09/xmldsig#SignatureProperties',
                      URI: '#xadesSignedProperties',
                    }),
                  ]),
                  tag('ds:SignatureValue', value),
                  tag('ds:KeyInfo', [tag('ds:X509Data', [tag('ds:X509Certificate', c.text)])]),
                  tag('ds:Object', [
                    tag('xades:QualifyingProperties', [properties(c, at, false)], { 'xmlns:xades': XADES, Target: 'signature' }),
                  ]),
                ],
                { 'xmlns:ds': DS, Id: 'signature' },
              ),
            ]),
          ],
          {
            'xmlns:sig': `${UBL}schema:xsd:CommonSignatureComponents-2`,
            'xmlns:sac': `${UBL}schema:xsd:SignatureAggregateComponents-2`,
            'xmlns:sbc': `${UBL}schema:xsd:SignatureBasicComponents-2`,
          },
        ),
      ]),
    ]),
  ]);
}

export interface Sealed {
  xml: string;
  /** What the next document writes down as the one before it. */
  hash: string;
  /** The code on the paper of a simplified invoice. A standard one gets its own back from the authority. */
  qr: string;
}
/** Seals a document with the key of this unit, so that nobody can change it unnoticed. The time of the seal is UTC, written without its Z. */
export function seal(x: EInvoice, key: KeyObject, c: Certificate, at = new Date()): Sealed {
  const bytes = sha(write(ubl(x), { sealed: true })),
    hash = bytes.toString('base64'),
    value = sign('sha256', bytes, key).toString('base64'),
    // The authority's own seal over the key belongs on a simplified invoice only: it is checked by whoever scans the paper
    proof = [hash, value, c.key, ...(x.kind === 'simplified' ? [c.seal] : [])],
    qr = zatcaQr(x.seller.name, x.seller.vatNo!, `${x.date}T${x.time}`, x.total, x.vat, proof);
  return {
    xml: file(ubl(x, { signature: signature(c, hash, value, at.toISOString().slice(0, 19)), qr })),
    hash,
    qr,
  };
}
