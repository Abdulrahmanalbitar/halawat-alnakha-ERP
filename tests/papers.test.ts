import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-14T10:00') }));
import type { CreditNote, DB, Invoice } from '../src/data/types';
import { prepare } from '../src/data/entry';
import { applyOp, fromLog, toLog } from '../src/data/ops';
import { buildDB } from '../src/data/seed/build';
import { alerts } from '../src/lib/alerts';
import { addressLine, figures, toEInvoice, voided } from '../src/lib/einvoice/paper';
import { salesPdf, type SalesPdf } from '../src/lib/pdf/salesPdf';
import { drawn } from '../src/lib/pdf/sheet';
import { salesPaper } from '../src/lib/salesPaper';
import { quarter, vatReturn } from '../src/lib/vat';
import { kindFor, maybeMistyped } from '../src/lib/zatca';
import { company, expectHealthy } from './helpers';

const DAY = '2027-01-14',
  ADDRESS = { street: 'شارع تجريبي', building: '1234', district: 'حي تجريبي', city: 'الرياض', postal: '12345' },
  OURS = { name: 'شركة تجريبية', vatNo: '399999999900003', crNo: '1010000000', ...ADDRESS };
let db: DB;
/** An entry as the server takes it from a person. */
function send(t: string, p: unknown, at = `${DAY}T10:00`) {
  const entry = prepare(
    db,
    db.roles.find(r => r.id === 'admin'),
    t,
    fromLog(toLog(p)),
    at,
  );
  const { ref } = applyOp(db, { t, at, p: toLog(entry) });
  db = { ...db };
  return ref!;
}
/** What the server writes down by itself. */
function own(t: string, p: unknown, at = `${DAY}T10:00`) {
  applyOp(db, { t, at, p });
  db = { ...db };
}
const sale = (x: object = {}) => ({
    date: DAY,
    time: '10:00',
    customerId: 'C-0002',
    repId: 'R-01',
    channel: 'warehouse',
    payment: 'credit',
    items: [{ productId: 'P-1', qty: 4, price: 90 }],
    ...x,
  }),
  invoice = (id: string) => db.invoices.find(i => i.id === id)!,
  sell = (x?: object) => invoice(send('invoice', sale(x))),
  back = (i: Invoice, qty: number, x: object = {}) => {
    const id = send('creditNote', {
      ...{ date: DAY, invoiceId: i.id, reason: 'كرتون تالف', restock: true, ...x },
      lines: [{ batchId: i.lines[0].batchId, qty }],
    });
    return db.creditNotes.find(n => n.id === id)!;
  },
  placed = (id: string, x: object = {}) => send('customerSave', { id, patch: { ...ADDRESS, ...x } }),
  linked = () => own('zatcaStart', { stage: 'linked' });
beforeEach(() => {
  db = company();
});

describe('a company that issues its own tax invoices', () => {
  it('has its number and its address written down first', () => {
    expect(() => send('zatcaStart', { stage: 'phase1' })).toThrow(/السجل التجاري، الشارع، رقم المبنى، الحي، الرمز البريدي/);
    send('companySave', { company: OURS });
    expect(() => send('zatcaStop', {})).toThrow();
    send('zatcaStart', { stage: 'phase1' });
    expect(() => send('zatcaStart', { stage: 'phase1' })).toThrow(/ضريبية من قبل/);
    // What its papers need cannot go away any more. Its number can still be corrected, until there is a certificate for it
    expect(() => send('companySave', { company: { street: ' ' } })).toThrow('الفواتير الضريبية تحتاج: الشارع');
    expect(() => send('companySave', { company: { building: '12' } })).toThrow('رقم المبنى 4 أرقام');
    send('companySave', { company: { vatNo: '300000000000003' } });
    send('zatcaStop', {});
    linked();
    expect(() => send('companySave', { company: { vatNo: '399999999900003' } })).toThrow(/لا يتغير/);
    expect(() => send('zatcaStop', {})).toThrow(/لا يُوقف/);
  });
  it('knows its business customers before the goods leave', () => {
    expect(sell().zatca.status).toBe('off');
    send('companySave', { company: OURS });
    linked();
    expect(() => sell()).toThrow(
      'عميل C-0002 يحتاج فاتورة ضريبية كاملة. أكمل في بطاقته: الشارع، رقم المبنى، الحي، الرمز البريدي',
    );
    expect(() => placed('C-0002', { postal: '123' })).toThrow('الرمز البريدي 5 أرقام');
    placed('C-0002');
    expect(sell()).toMatchObject({ kind: 'standard', zatca: { status: 'pending', issued: `${DAY}T10:00` } });
    // A shop needs nothing of it, unless it is a company without a tax number
    expect(sell({ customerId: 'C-0003' }).kind).toBe('simplified');
    send('customerSave', { id: 'C-0003', patch: { fullInvoice: true, ...ADDRESS } });
    expect(() => sell({ customerId: 'C-0003' })).toThrow(/أكمل في بطاقته: الرقم الضريبي أو السجل التجاري$/);
    send('customerSave', { id: 'C-0003', patch: { crNo: '4030000003' } });
    expect(sell({ customerId: 'C-0003' }).kind).toBe('standard');
    // No price between two halalas
    expect(() => sell({ items: [{ productId: 'P-1', qty: 1, price: 90.125 }] })).toThrow(/أكثر من خانتين/);
    // The same for an order that leaves the warehouse
    send('customerSave', { id: 'C-0002', patch: { street: '' } });
    const id = send('orderSave', {
      order: { id: '', customerId: 'C-0002', repId: 'R-01', deliveryDate: DAY, lines: [{ productId: 'P-1', qty: 2, price: 90 }] },
    });
    send('orderPick', { id, picks: [{ productId: 'P-1', batchId: invoice('INV-2027-00001').lines[0].batchId, qty: 2 }] });
    expect(() => send('orderPost', { id, payment: 'credit', channel: 'warehouse' })).toThrow(/أكمل في بطاقته: الشارع/);
  });
  it('gives a return the standing of its invoice', () => {
    send('companySave', { company: OURS });
    placed('C-0002');
    const before = sell();
    send('zatcaStart', { stage: 'phase1' });
    const first = sell();
    expect([before.zatca.status, first.zatca.status]).toEqual(['off', 'issued']);
    // What another program issued is named by the number that the customer knows
    expect(() => back(before, 1)).toThrow(/رقم الفاتورة الرسمية/);
    expect(back(before, 1, { of: 'A-77' })).toMatchObject({ of: 'A-77', zatca: { status: 'issued' } });
    expect(() => back(first, 1, { of: 'A-77' })).toThrow();
    // Back to copies for the office: what went out as a tax invoice still gets its tax note
    send('zatcaStop', {});
    expect(back(first, 1).zatca).toMatchObject({ status: 'issued', issued: `${DAY}T10:00` });
    expect(back(sell(), 1).zatca.status).toBe('off');
    linked();
    expect(back(first, 1).zatca.status).toBe('pending');
    // The approval comes first, and one that was refused comes back as a whole
    const next = sell();
    expect(() => back(next, 1)).toThrow(/بانتظار اعتماد زاتكا/);
    own('zatcaAnswer', { id: next.id, status: 'rejected', error: 'BR-KSA-44' });
    expect(() => back(next, 3)).toThrow(/أرجع كل كراتينها/);
    const gone = back(next, 4);
    expect([invoice(next.id).zatca.status, gone.zatca.status]).toEqual(['off', 'off']);
    expect([invoice(next.id), gone, first, before].map(d => voided(db, d))).toEqual([true, true, false, false]);
    expect(() => send('zatcaAgain', { id: next.id })).toThrow();
    expectHealthy(db);
  });
  it('leaves an invoice that nobody got out of its tax return', () => {
    send('companySave', { company: OURS });
    placed('C-0002');
    linked();
    const kept = sell();
    own('zatcaAnswer', { id: kept.id, status: 'cleared' });
    const figure = () => vatReturn(db, quarter(DAY)),
      before = figure(),
      lost = sell();
    expect(figure()).not.toEqual(before);
    own('zatcaAnswer', { id: lost.id, status: 'rejected', error: 'BR-KSA-44' });
    back(lost, 4);
    expect(figure()).toEqual(before);
  });
  it('hears of papers that were refused, and of those that do not get through', () => {
    send('companySave', { company: OURS });
    placed('C-0002');
    linked();
    const one = sell(),
      two = sell(),
      said = (key: string) => alerts({ ...db }).find(a => a.key === key)?.text;
    own('zatcaAnswer', { id: one.id, status: 'cleared' });
    const note = back(one, 1);
    expect([said('zatca'), said('zatca-wait')]).toEqual([undefined, undefined]);
    vi.setSystemTime(new Date(`${DAY}T13:05`));
    expect(said('zatca-wait')).toBe('مستندان لم تصل إلى زاتكا منذ 3 ساعات');
    own('zatcaAnswer', { id: two.id, status: 'rejected', error: 'x' });
    expect(said('zatca')).toBe('فاتورة واحدة بحاجة تصحيح مع زاتكا');
    own('zatcaAnswer', { id: note.id, status: 'rejected', error: 'x' });
    expect(said('zatca')).toBe('مستندان بحاجة تصحيح مع زاتكا');
    vi.setSystemTime(new Date(`${DAY}T10:00`));
  });
});

describe('a sales paper', () => {
  const issue = () => {
    send('companySave', { company: { ...OURS, plot: '7714' } });
    placed('C-0002', { crNo: '4030000002' });
    linked();
  };
  it('has the amounts of the electronic invoice, row by row', () => {
    issue();
    const i = sell({
        items: [{ productId: 'P-1', qty: 7, price: 33.33, discPct: 7 }],
      }),
      paper = salesPaper(db, i),
      x = toEInvoice(db, i, { uuid: '', icv: 1, pih: '' });
    expect(paper.rows.map(r => [r.qty, r.price, r.off, r.net, r.vat])).toEqual(
      x.lines.map(l => [l.qty, l.price, l.off, l.net, l.vat]),
    );
    expect(paper.rows[0]).toMatchObject({ off: 16.33, offPct: 7, net: 216.98, vat: 32.55, total: 249.53 });
    expect([paper.totals.net, paper.totals.vat, paper.totals.total]).toEqual([x.net, x.vat, x.total]);
    // The books round the sum and the paper its rows, so that they may be a halala apart for each row and never more
    for (const d of buildDB().invoices.slice(0, 400)) {
      const rows = d.lines.map(figures),
        off = (k: 'net' | 'vat') => Math.abs(rows.reduce((n, r) => n + r[k], 0) - d[k]);
      expect(Math.max(off('net'), off('vat')), d.id).toBeLessThan(0.0051 * rows.length + 0.0051);
    }
  });
  it('says what the law asks for', () => {
    issue();
    const i = sell(),
      full = salesPaper(db, i),
      facts = (p: typeof full) => Object.fromEntries(p.facts.map(f => [f.name, f.value]));
    expect(full).toMatchObject({
      ...{ title: 'فاتورة ضريبية', official: true, words: expect.stringContaining('أربعة عشر') },
      seller: { vatNo: OURS.vatNo, crNo: OURS.crNo },
      buyer: { vatNo: '300000000000003', crNo: '4030000002', place: addressLine({ ...ADDRESS }) },
    });
    // The postal code and the number after it keep their order inside Arabic text
    expect(full.seller.place).toBe('1234 شارع تجريبي، حي تجريبي، الرياض \u200E12345-7714');
    expect(facts(full)).toMatchObject({ 'رقم الفاتورة': i.id, التاريخ: '14 يناير 2027 10:00', الدفع: 'آجل' });
    expect(facts(full).التوريد).toBeUndefined();
    // Corrected two days later: that is its date, and the goods were there before
    own('zatcaAnswer', { id: i.id, status: 'rejected', error: 'x' });
    send('zatcaAgain', { id: i.id }, '2027-01-16T09:30');
    expect(facts(salesPaper(db, i))).toMatchObject({ التاريخ: '16 يناير 2027 09:30', التوريد: '14 يناير 2027' });
    // A shop gets the short one, without his registration
    send('customerSave', { id: 'C-0003', patch: { crNo: '4030000003' } });
    const small = salesPaper(db, sell({ customerId: 'C-0003' }));
    expect([small.title, small.buyer.crNo]).toEqual(['فاتورة ضريبية مبسطة', undefined]);
    own('zatcaAnswer', { id: i.id, status: 'cleared' });
    const note = salesPaper(db, back(i, 1));
    expect([note.title, facts(note)['عن الفاتورة'], facts(note).السبب]).toEqual([
      'إشعار دائن لفاتورة ضريبية',
      i.id,
      'كرتون تالف',
    ]);
  });
  it('is a full tax invoice for a business and hints at a number that was mistyped', () => {
    expect([kindFor({ vatNo: 'x' }), kindFor({ fullInvoice: true }), kindFor({})]).toEqual([
      'standard',
      'standard',
      'simplified',
    ]);
    // Numbers that large companies print on their papers
    expect(['300000157210003', '300055184400003'].map(maybeMistyped)).toEqual([false, false]);
    expect(maybeMistyped('300000157310003')).toBe(true);
    expect(maybeMistyped('12')).toBe(false); // not a number of this kind at all, which is said elsewhere
  });
});

describe('the file for the customer', () => {
  const at = (name: string) => new Uint8Array(readFileSync(new URL(`../src/assets/pdf/${name}`, import.meta.url))),
    materials = {
      regular: at('IBMPlexSansArabic-Regular.woff'),
      bold: at('IBMPlexSansArabic-SemiBold.woff'),
      colours: at('sRGB2014.icc'),
    },
    draw = async (x: Partial<SalesPdf> & Pick<SalesPdf, 'paper'>) =>
      Buffer.from(await salesPdf({ seal: { code: 'x'.repeat(400) }, made: new Date(), ...x }, materials)),
    pages = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b/g)!.length;
  let i: Invoice, n: CreditNote;
  beforeEach(() => {
    send('companySave', { company: { ...OURS, invoiceNote: 'البضاعة المباعة ترد خلال 7 أيام.' } });
    placed('C-0002');
    send('zatcaStart', { stage: 'phase1' });
    i = sell();
    n = back(i, 1);
  });
  it('puts each line in the order in which it is drawn, from the left to the right', () => {
    expect(drawn('حلاوة النكهة')).toEqual(['حلاوة النكهة']);
    expect(drawn('الرقم الضريبي 399999999900003')).toEqual(['399999999900003', 'الرقم الضريبي ']);
    expect(drawn('7,526.38 ر.س')).toEqual([' ر.س', '7,526.38']);
    expect(drawn('حي تجريبي، الرياض \u200E12345-7714')).toEqual(['12345-7714', 'حي تجريبي، الرياض ']);
    expect(drawn('Tax Invoice', true)).toEqual(['Tax Invoice']);
    // The typeface turns an Arabic piece round, so a bracket in it is given as its own mirror image
    expect(drawn('كرتون (تالف)')).toEqual(['كرتون )تالف(']);
    expect(drawn('(103.32)')).toEqual(['(', '103.32', ')']);
  });
  it('is made for keeping, and holds the electronic invoice as it is', async () => {
    const body = Buffer.from(`<Invoice>${'فاتورة '.repeat(300)}</Invoice>`),
      pdf = await draw({ paper: salesPaper(db, i), xml: { name: 'x_1.xml', body } }),
      text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.7')).toBe(true);
    expect(text).toMatch(/<pdfaid:part>3<\/pdfaid:part>[\s\S]*<pdfaid:conformance>A</);
    expect(text).toContain('/AFRelationship /Alternative');
    const from = text.indexOf('stream\n', text.indexOf('/Type /EmbeddedFile')) + 7;
    expect(inflateSync(pdf.subarray(from, text.indexOf('\nendstream', from))).equals(body)).toBe(true);
    expect((await draw({ paper: salesPaper(db, i) })).toString('latin1')).not.toContain('EmbeddedFile');
  });
  it('goes on over as many pages as it needs, and takes names of any length', async () => {
    const paper = salesPaper(db, i),
      long = 'شركة ذات اسم طويل جداً للاستيراد والتوزيع '.repeat(6);
    expect(pages(await draw({ paper }))).toBe(1);
    expect(pages(await draw({ paper: salesPaper(db, n), seal: { text: 'نسخة داخلية' }, notes: ['ملاحظة'] }))).toBe(1);
    const many = {
      ...paper,
      rows: Array.from({ length: 60 }, () => ({ ...paper.rows[0], name: `${long}`, nameEn: 'W'.repeat(90) })),
    };
    many.seller = { ...paper.seller, name: long };
    many.buyer = { ...paper.buyer, name: long, place: long };
    expect(pages(await draw({ paper: many, notes: [long.repeat(30)] }))).toBeGreaterThan(5);
  });
});
