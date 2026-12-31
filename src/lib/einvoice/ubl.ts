import { tag, type Tag } from './xml';

/** The Saudi national address, piece by piece. */
export interface Address {
  street: string;
  /** Four digits. */
  building: string;
  /** The additional number, four digits. */
  plot: string;
  district: string;
  city: string;
  /** Five digits. */
  postal: string;
}
/** The seller or the buyer, as the document names him. */
export interface Party {
  name: string;
  vatNo?: string;
  /** Another number that says who he is: `CRN` is the commercial registration. */
  id?: { scheme: string; no: string };
  address?: Address;
}
export interface ELine {
  name: string;
  qty: number;
  price: number;
  /** What was taken off the whole line. */
  off: number;
  net: number;
  vat: number;
}
/** A tax document with all that the authority asks for, before it is sealed. */
export interface EInvoice {
  kind: 'standard' | 'simplified';
  type: 'invoice' | 'credit' | 'debit';
  no: string;
  uuid: string;
  /** Day and time of issue in Riyadh, such as 2027-01-14 and 10:30:00. */
  date: string;
  time: string;
  /** The day on which the goods were handed over. */
  supplied: string;
  /** Its place among all documents of this unit, and the hash of the one before it. */
  icv: number;
  pih: string;
  seller: Party;
  buyer?: Party;
  pay: keyof typeof PAY;
  /** For a note: the invoice that it corrects, and why. */
  of?: string;
  reason?: string;
  lines: ELine[];
  net: number;
  vat: number;
  total: number;
}

/** UNTDID 4461: in cash, on credit, by card. */
export const PAY = { cash: '10', credit: '30', mada: '48' } as const;
const TYPE = { invoice: '388', credit: '381', debit: '383' } as const,
  KIND = { standard: '0100000', simplified: '0200000' } as const,
  RATE = '15.00',
  /** Cartons, in the UN/ECE list of units. */
  UNIT = 'XCT',
  UBL = 'urn:oasis:names:specification:ubl:schema:xsd:';

const money = (name: string, n: number) => tag(name, n.toFixed(2), { currencyID: 'SAR' }),
  VAT = tag('cac:TaxScheme', [tag('cbc:ID', 'VAT')]),
  rate = (name: string) => tag(name, [tag('cbc:ID', 'S'), tag('cbc:Percent', RATE), VAT]),
  /** Something that belongs to the document: its counter, the hash before it, the code on the paper. */
  attached = (id: string, text: string) =>
    tag('cac:AdditionalDocumentReference', [
      tag('cbc:ID', id),
      tag('cac:Attachment', [tag('cbc:EmbeddedDocumentBinaryObject', text, { mimeCode: 'text/plain' })]),
    ]);

const party = ({ name, vatNo, id, address: a }: Party) =>
  tag('cac:Party', [
    id && tag('cac:PartyIdentification', [tag('cbc:ID', id.no, { schemeID: id.scheme })]),
    a &&
      tag('cac:PostalAddress', [
        tag('cbc:StreetName', a.street),
        tag('cbc:BuildingNumber', a.building),
        !!a.plot && tag('cbc:PlotIdentification', a.plot),
        tag('cbc:CitySubdivisionName', a.district),
        tag('cbc:CityName', a.city),
        tag('cbc:PostalZone', a.postal),
        tag('cac:Country', [tag('cbc:IdentificationCode', 'SA')]),
      ]),
    !!vatNo && tag('cac:PartyTaxScheme', [tag('cbc:CompanyID', vatNo), VAT]),
    tag('cac:PartyLegalEntity', [tag('cbc:RegistrationName', name)]),
  ]);
const line = (l: ELine, i: number) =>
  tag('cac:InvoiceLine', [
    tag('cbc:ID', String(i + 1)),
    tag('cbc:InvoicedQuantity', String(l.qty), { unitCode: UNIT }),
    money('cbc:LineExtensionAmount', l.net),
    l.off > 0 &&
      tag('cac:AllowanceCharge', [
        tag('cbc:ChargeIndicator', 'false'),
        tag('cbc:AllowanceChargeReason', 'خصم'),
        money('cbc:Amount', l.off),
      ]),
    tag('cac:TaxTotal', [money('cbc:TaxAmount', l.vat), money('cbc:RoundingAmount', l.net + l.vat)]),
    tag('cac:Item', [tag('cbc:Name', l.name), rate('cac:ClassifiedTaxCategory')]),
    tag('cac:Price', [money('cbc:PriceAmount', l.price)]),
  ]);

/** What is added once the document is sealed. */
export interface Sealed {
  /** The block that carries the signature. */
  signature: Tag;
  /** The code on the paper. */
  qr: string;
}
/**
 * The document in UBL 2.1, in the order and with the names of the authority's XML implementation standard. The parts that carry the
 * seal are there from the start, because the seal covers the lines on which they stand.
 */
export function ubl(x: EInvoice, sealed?: Sealed): Tag {
  const note = x.type !== 'invoice',
    net = money('cbc:TaxableAmount', x.net),
    apart = (t: Tag): Tag => ({ ...t, apart: true });
  return tag(
    'Invoice',
    [
      apart(sealed?.signature ?? tag('ext:UBLExtensions')),
      tag('cbc:ProfileID', 'reporting:1.0'),
      tag('cbc:ID', x.no),
      tag('cbc:UUID', x.uuid),
      tag('cbc:IssueDate', x.date),
      tag('cbc:IssueTime', x.time),
      tag('cbc:InvoiceTypeCode', TYPE[x.type], { name: KIND[x.kind] }),
      tag('cbc:DocumentCurrencyCode', 'SAR'),
      tag('cbc:TaxCurrencyCode', 'SAR'),
      note && tag('cac:BillingReference', [tag('cac:InvoiceDocumentReference', [tag('cbc:ID', x.of)])]),
      tag('cac:AdditionalDocumentReference', [tag('cbc:ID', 'ICV'), tag('cbc:UUID', String(x.icv))]),
      attached('PIH', x.pih),
      apart(attached('QR', sealed?.qr ?? '')),
      apart(
        tag('cac:Signature', [
          tag('cbc:ID', 'urn:oasis:names:specification:ubl:signature:Invoice'),
          tag('cbc:SignatureMethod', 'urn:oasis:names:specification:ubl:dsig:enveloped:xades'),
        ]),
      ),
      tag('cac:AccountingSupplierParty', [party(x.seller)]),
      tag('cac:AccountingCustomerParty', x.buyer ? [party(x.buyer)] : ''),
      tag('cac:Delivery', [tag('cbc:ActualDeliveryDate', x.supplied)]),
      tag('cac:PaymentMeans', [tag('cbc:PaymentMeansCode', PAY[x.pay]), note && tag('cbc:InstructionNote', x.reason)]),
      tag('cac:TaxTotal', [money('cbc:TaxAmount', x.vat)]),
      tag('cac:TaxTotal', [
        money('cbc:TaxAmount', x.vat),
        tag('cac:TaxSubtotal', [net, money('cbc:TaxAmount', x.vat), rate('cac:TaxCategory')]),
      ]),
      tag('cac:LegalMonetaryTotal', [
        money('cbc:LineExtensionAmount', x.net),
        money('cbc:TaxExclusiveAmount', x.net),
        money('cbc:TaxInclusiveAmount', x.total),
        money('cbc:PayableAmount', x.total),
      ]),
      ...x.lines.map(line),
    ],
    {
      xmlns: `${UBL}Invoice-2`,
      'xmlns:cac': `${UBL}CommonAggregateComponents-2`,
      'xmlns:cbc': `${UBL}CommonBasicComponents-2`,
      'xmlns:ext': `${UBL}CommonExtensionComponents-2`,
    },
  );
}
