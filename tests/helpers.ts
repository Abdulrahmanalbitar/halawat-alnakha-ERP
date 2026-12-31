import { deflateRawSync } from 'node:zlib';
import { expect } from 'vitest';
import type { Customer, DB, Product, Rep, Supplier } from '../src/data/types';
import { ledgerTotals } from '../src/data/engine';
import { figures, unsound } from '../src/data/health';
import { applyOp } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import { blankCustomer } from '../src/lib/customers';
import { blankProduct, blankSupplier } from '../src/lib/products';
import { blankRep } from '../src/lib/reps';

export const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
export const bal = (db: DB, code: string) => {
  const t = ledgerTotals(db).get(code);
  return t ? t.debit - t.credit : 0;
};
/** The rules every operation must keep: balanced books, stock equal to the ledger, sub-ledgers equal to their control accounts. */
export const expectHealthy = (db: DB) => expect(unsound(db)).toBeUndefined();
export { figures };

// ---------- a made-up company ----------
export const product = (id: string, x: Partial<Product> = {}): Product => ({
  ...blankProduct(),
  id,
  name: `حلوى تجريبية ${id}`,
  category: 'سكاكر',
  pack: '20 كيس × 250 غ',
  unitsPerCarton: 20,
  cartonKg: 5,
  priceWholesale: 90,
  priceKey: 90,
  priceRetail: 100,
  cost: 50,
  shelfLifeMonths: 12,
  ...x,
});
export const rep = (id: string, x: Partial<Rep> = {}): Rep => ({
  ...blankRep(1),
  id,
  name: `مندوب ${id}`,
  target: 30000,
  commissionPct: 2,
  weeklyVisits: 50,
  newAccounts: 5,
  ...x,
});
export const customer = (id: string, x: Partial<Customer> = {}): Customer => ({
  ...blankCustomer('سوبرماركت'),
  id,
  name: `عميل ${id}`,
  lat: 24.7,
  lon: 46.7,
  repId: 'R-01',
  since: '2025-03-01',
  visitDays: [],
  status: 'active',
  creditLimit: 20000,
  termsDays: 30,
  ...x,
});
export const supplier: Supplier = { ...blankSupplier(), id: 'S-0001', name: 'مورد تجريبي', currency: 'SAR' };

/** Runs one operation as the screens do, on a given day. */
export const run = (db: DB, t: string, p: unknown, day = '2027-01-14', time = '10:00') =>
  applyOp(db, { t, at: `${day}T${time}`, p });
/** One dated item, one item that waits for its expiry date, two reps, a customer who owes an old invoice, and one who refuses short dates. */
export const START = {
  plan: { goal: 60000, workDays: 24 },
  products: [product('P-1'), product('P-2', { cost: 30, priceWholesale: 60, priceKey: 60, priceRetail: 70 })],
  opening: [
    { productId: 'P-1', qty: 40, unitCost: 50, expiryDate: '2027-06-30' },
    { productId: 'P-1', qty: 60, unitCost: 50, expiryDate: '2027-12-31' },
  ],
  pending: [{ productId: 'P-2', qty: 25, unitCost: 30 }],
  reps: [rep('R-01'), rep('R-02', { target: 15000, commissionPct: 3 })],
  suppliers: [supplier],
  customers: [
    customer('C-0002', { vatNo: '300000000000003' }),
    customer('C-0003', { repId: 'R-02', type: 'هايبر ماركت', minShelfPct: 66 }),
  ],
  dues: [{ id: 'OLD-7', customerId: 'C-0002', date: '2026-12-01', dueDate: '2026-12-31', amount: 1150 }],
};
/** A company that started on 2 January 2027. */
export function company() {
  const db = companyDB();
  run(db, 'companyStart', structuredClone(START), '2027-01-02');
  return db;
}
export const sell = (db: DB, qty: number, x: Record<string, unknown> = {}, day = '2027-01-14') => {
  const { ref } = run(
    db,
    'invoice',
    {
      date: day,
      time: '10:00',
      customerId: 'C-0002',
      repId: 'R-01',
      channel: 'warehouse',
      payment: 'credit',
      items: [{ productId: 'P-1', qty, price: 90 }],
      ...x,
    },
    day,
  );
  return db.invoices.find(i => i.id === ref)!;
};

/** The company after two weeks of work on 14 January: a few sales, and quotes and orders in every state that they can have. */
export function working(): DB {
  const db = company(),
    line = (qty: number, price = 90) => [{ productId: 'P-1', qty, price }],
    batches = db.batches.filter(b => b.productId === 'P-1'),
    quote = (x: object, send = true, day = '2027-01-14') =>
      run(db, 'quoteSave', { quote: { id: '', customerId: 'C-0002', repId: 'R-01', validTo: '2027-01-28', ...x }, send }, day)
        .ref!,
    order = (x: object) =>
      run(db, 'orderSave', { order: { id: '', customerId: 'C-0002', repId: 'R-01', deliveryDate: '2027-01-14', ...x } }).ref!,
    pick = (id: string, batch: number, qty: number) =>
      run(db, 'orderPick', { id, picks: [{ productId: 'P-1', batchId: batches[batch].id, qty }] });
  sell(db, 10);
  sell(db, 4, { customerId: 'C-0003', repId: 'R-02', payment: 'cash' });
  // Five quotes: taken, waiting for an answer, waiting for someone who may give this price, turned down, and one that ran out
  const taken = quote({ lines: line(12, 88) });
  quote({ customerId: 'C-0003', repId: 'R-02', lines: line(20) });
  quote({ lines: line(30, 80) }, false);
  run(db, 'quoteClose', { id: quote({ lines: line(8) }), reason: 'السعر أعلى' });
  quote({ lines: line(5), validTo: '2027-01-10' }, true, '2027-01-05');
  // Five orders: gone, ready, being prepared, short of goods, and one that was called off
  const gone = order({ lines: line(12, 88), quoteId: taken });
  pick(gone, 0, 12);
  run(db, 'orderPost', { id: gone, payment: 'credit', channel: 'warehouse' });
  pick(order({ lines: line(10) }), 0, 10);
  run(db, 'orderStart', { id: order({ customerId: 'C-0003', repId: 'R-02', lines: line(30) }) });
  order({ lines: line(60), deliveryDate: '2027-01-20' });
  run(db, 'orderCancel', { id: order({ lines: line(5) }), reason: 'اكتفى العميل' });
  return { ...db };
}

// ---------- an Excel file made in memory ----------
/** A plain value, a date as {d}, or a formula as {f} with the result that Excel stored next to it. */
export type Cell = string | number | boolean | null | { d: string } | { f: string; v?: string | number };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const name = (r: number, c: number) => `${String.fromCharCode(65 + c)}${r + 1}`;
const serial = (d: string) => (Date.parse(d) - Date.UTC(1899, 11, 30)) / 86400000;

/** A zip archive with the parts given. The reader does not look at the checksums, so they stay zero. */
export function zip(parts: Record<string, string>, packed = true) {
  const files: Buffer[] = [],
    index: Buffer[] = [];
  let at = 0;
  for (const [path, text] of Object.entries(parts)) {
    const raw = Buffer.from(text),
      body = packed ? deflateRawSync(raw) : raw,
      file = Buffer.from(path),
      head = Buffer.alloc(30),
      entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0);
    entry.writeUInt32LE(0x02014b50, 0);
    // the entry of the index repeats the header of the file from its method on, two bytes further
    for (const [b, o] of [
      [head, 8],
      [entry, 10],
    ] as const) {
      b.writeUInt16LE(packed ? 8 : 0, o);
      b.writeUInt32LE(body.length, o + 10);
      b.writeUInt32LE(raw.length, o + 14);
      b.writeUInt16LE(file.length, o + 18);
    }
    entry.writeUInt32LE(at, 42);
    files.push(head, file, body);
    index.push(entry, file);
    at += 30 + file.length + body.length;
  }
  const end = Buffer.alloc(22),
    count = Object.keys(parts).length,
    list = Buffer.concat(index);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...files, list, end]));
}
export function sheetXml(rows: Cell[][], text: (s: string) => string) {
  const cell = (x: Cell, r: number, c: number) => {
    if (x === null) return '';
    const ref = `r="${name(r, c)}"`;
    if (typeof x === 'number') return `<c ${ref}><v>${x}</v></c>`;
    if (typeof x === 'boolean') return `<c ${ref} t="b"><v>${Number(x)}</v></c>`;
    if (typeof x === 'string') return text(x).replace('<c', `<c ${ref}`);
    if ('d' in x) return `<c ${ref} s="1"><v>${serial(x.d)}</v></c>`;
    return typeof x.v === 'string'
      ? `<c ${ref} t="str"><f>${esc(x.f)}</f><v>${esc(x.v)}</v></c>`
      : `<c ${ref}><f>${esc(x.f)}</f>${x.v === undefined ? '' : `<v>${x.v}</v>`}</c>`;
  };
  return `<worksheet><sheetData>${rows
    .map((row, r) => `<row r="${r + 1}">${row.map((x, c) => cell(x, r, c)).join('')}</row>`)
    .join('')}</sheetData></worksheet>`;
}
export const STYLES =
  '<styleSheet><cellStyleXfs><xf numFmtId="0"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>';
/** The sheets of a workbook by name, saved the way Excel does it: texts in one shared list, everything compressed. */
export function workbook(sheets: Record<string, Cell[][]>, hidden: string[] = []) {
  const shared: string[] = [],
    text = (s: string) => {
      let n = shared.indexOf(s);
      if (n < 0) n = shared.push(s) - 1;
      return `<c t="s"><v>${n}</v></c>`;
    },
    names = Object.keys(sheets),
    pages = names.map(k => sheetXml(sheets[k], text));
  return zip({
    'xl/workbook.xml': `<workbook><sheets>${names
      .map(
        (k, i) => `<sheet name="${esc(k)}" sheetId="${i + 1}"${hidden.includes(k) ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`,
      )
      .join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${names
      .map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('')}</Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/sharedStrings.xml': `<sst>${shared.map(s => `<si><t>${esc(s)}</t></si>`).join('')}</sst>`,
    ...Object.fromEntries(pages.map((xml, i) => [`xl/worksheets/sheet${i + 1}.xml`, xml])),
  });
}
