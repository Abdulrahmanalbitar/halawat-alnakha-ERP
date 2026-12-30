import { deflateRawSync } from 'node:zlib';
import { expect } from 'vitest';
import type { Customer, DB, Product, Rep, Supplier } from '../src/data/types';
import { ACC, billOutstanding, invoiceOutstanding, ledgerTotals } from '../src/data/engine';
import { applyOp } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import { blankCustomer } from '../src/lib/customers';
import { blankProduct, blankSupplier } from '../src/lib/products';
import { r2 } from '../src/lib/num';
import { blankRep } from '../src/lib/reps';

export const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
export const bal = (db: DB, code: string) => {
  const t = ledgerTotals(db).get(code);
  return t ? t.debit - t.credit : 0;
};
/** The three rules every operation must keep: balanced books, stock equal to the ledger, sub-ledgers equal to their control accounts. */
export function expectHealthy(db: DB) {
  const t = [...ledgerTotals(db).values()];
  expect(sum(t.map(x => x.debit))).toBeCloseTo(sum(t.map(x => x.credit)), 1);
  for (const j of db.journal) expect(Math.abs(sum(j.lines.map(l => l.debit - l.credit)))).toBeLessThan(0.006);
  expect(sum(db.batches.map(b => b.qty * b.unitCost))).toBeCloseTo(bal(db, ACC.inventory), 0);
  expect(sum([...invoiceOutstanding(db).values()].filter(v => v > 0))).toBeCloseTo(bal(db, ACC.ar), 0);
  expect(sum([...billOutstanding(db).values()])).toBeCloseTo(-bal(db, ACC.ap), 0);
}
/** What a company reads off its books: balances, stock, what is owed, and its shipments. */
export const figures = (db: DB) => {
  const owed = (m: Map<string, number>) => Object.fromEntries([...m].filter(([, v]) => v));
  return {
    accounts: Object.fromEntries(
      [...ledgerTotals(db)].sort(([a], [b]) => a.localeCompare(b)).map(([code, t]) => [code, [r2(t.debit), r2(t.credit)]]),
    ),
    stock: db.batches.map(b => [b.id, b.productId, b.lot, b.qty, b.unitCost, b.expiryDate, b.status].join(' ')),
    customers: owed(invoiceOutstanding(db)),
    suppliers: owed(billOutstanding(db)),
    shipments: db.shipments.map(s => [s.id, s.status, s.cartons, s.eta, s.costs.length].join(' ')),
    records: { journal: db.journal.length, invoices: db.invoices.length, vouchers: db.vouchers.length, audit: db.audit.length },
  };
};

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
