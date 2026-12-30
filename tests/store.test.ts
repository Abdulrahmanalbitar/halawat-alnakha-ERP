import { beforeEach, describe, expect, it, vi } from 'vitest';
// The store reads the browser's storage when it loads, so a small one stands in for it.
const disk = vi.hoisted(() => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (m.get('full')) throw new Error('quota');
      m.set(k, v);
    },
  });
  return m;
});
import { stockOf } from '../src/data/engine';
import { backupDue, useStore } from '../src/data/store';
import { TODAY, addDays } from '../src/lib/dates';
import { customer, expectHealthy, product, rep, supplier } from './helpers';

const s = () => useStore.getState(),
  start = {
    products: [product('P-1')],
    reps: [rep('R-01')],
    customers: [customer('C-0002')],
    opening: [{ productId: 'P-1', qty: 20, unitCost: 50, expiryDate: addDays(TODAY, 200) }],
  },
  invoice = (qty: number) => ({
    date: TODAY,
    time: '10:00',
    customerId: 'C-0002',
    repId: 'R-01',
    channel: 'warehouse',
    payment: 'credit',
    items: [{ productId: 'P-1', qty, price: 90 }],
  });
beforeEach(() => {
  disk.clear();
  s().open('demo');
});

describe('two sets of books', () => {
  it('keeps the company apart from the demo', async () => {
    const before = s().db.invoices.length;
    expect((await s().startCompany(start)).ok).toBe(true);
    expect([s().db.mode, s().hasCompany, s().db.invoices.length]).toEqual(['company', true, 0]);
    s().act('invoice', invoice(5));
    s().open('demo');
    expect([s().db.mode, s().db.invoices.length, s().hasCompany]).toEqual(['demo', before, true]);
    s().open('company');
    expect(stockOf(s().db, 'P-1')).toBe(15);
    expectHealthy(s().db);
  });
  it('replaces nothing when an import cannot be applied', async () => {
    await s().startCompany(start);
    const bad = { ...start, opening: [{ productId: 'P-9', qty: 1, unitCost: 1, expiryDate: addDays(TODAY, 9) }] };
    expect((await s().startCompany(bad)).ok).toBe(false);
    expect(stockOf(s().db, 'P-1')).toBe(20);
  });
});

describe('an import on one device', () => {
  it('goes through the same checks as every other entry', async () => {
    const none = { ...start, opening: [{ productId: 'P-1', qty: 5, unitCost: 1, expiryDate: undefined }] },
      early = { ...start, opening: [{ productId: 'P-1', qty: -5, unitCost: 1, expiryDate: addDays(TODAY, 9) }] };
    for (const x of [none, early]) expect((await s().startCompany(x)).ok, JSON.stringify(x.opening)).toBe(false);
    expect(s().hasCompany).toBe(false);
  });
});

describe('operations', () => {
  it('leaves no trace of one that failed', async () => {
    await s().startCompany(start);
    const journal = s().db.journal.length;
    expect(await s().act('invoice', invoice(21))).toMatchObject({ ok: false });
    expect([s().db.journal.length, stockOf(s().db, 'P-1'), s().ops.length]).toEqual([journal, 20, 1]);
  });
  it('says so when the browser has no room to save', async () => {
    await s().startCompany(start);
    disk.set('full', '1');
    s().act('invoice', invoice(1));
    expect(s().toasts.at(-1)!.text).toMatch(/نسخة احتياطية/);
    // and the backup it asks for holds the entry that the browser could not keep
    expect(
      s()
        .backup()
        .ops.map(o => o.t),
    ).toEqual(['companyStart', 'invoice']);
  });
});

describe('a new visit to the page', () => {
  it('shows the same books, also where someone emptied a field', async () => {
    await s().startCompany({ ...start, suppliers: [supplier] });
    const van = {
      id: '',
      model: 'هايلوكس',
      plate: 'أ ب ج 1',
      plateEn: '',
      type: 'فان',
      year: 2024,
      istimaraExpiry: '',
      insuranceExpiry: '',
      inspectionExpiry: '',
      opCardExpiry: '',
      odometer: 0,
      nextServiceKm: 0,
      fuelPct: 1,
      reefer: false,
      status: 'active',
      maintenance: [],
      fuelLog: [],
      assignedTo: 'R-01',
    };
    s().act('customerSave', { id: 'C-0002', patch: { note: 'ينقصه ختم العقد', crNo: '1010000000' } });
    s().act('customerSave', { id: 'C-0002', patch: { note: undefined, crNo: undefined } });
    s().act('vehicleSave', { vehicle: van });
    s().act('vehicleSave', { vehicle: { ...van, id: 'V-01', assignedTo: undefined } });
    s().act('invoice', invoice(3));
    const now = s().db,
      c = () => s().db.customers.find(x => x.id === 'C-0002')!;
    expect([c().note, c().crNo, now.vehicles[0].assignedTo]).toEqual([undefined, undefined, undefined]);
    s().open('company');
    expect(s().db).not.toBe(now);
    expect([c().note, c().crNo, s().db.vehicles[0].assignedTo]).toEqual([undefined, undefined, undefined]);
    expect(JSON.stringify(s().db)).toBe(JSON.stringify(now));
  });
});

describe('backup', () => {
  it('brings the books back on another device', async () => {
    await s().startCompany(start);
    s().act('invoice', invoice(5));
    const file = JSON.parse(JSON.stringify(s().backup()));
    s().dropCompany();
    expect([s().db.mode, s().hasCompany]).toEqual(['demo', false]);
    expect(await s().restore({ ops: [] })).toBe(false);
    expect(await s().restore(file)).toBe(true);
    expect([s().db.mode, stockOf(s().db, 'P-1')]).toEqual(['company', 15]);
  });
  it('is asked for when the work of an earlier day is in no backup file', async () => {
    await s().startCompany(start);
    s().act('invoice', invoice(1));
    expect(backupDue(s())).toBe(false); // today's work: there is time until the evening
    const [first, ...rest] = s().ops;
    await s().restore({ ...s().backup(), ops: [{ ...first, at: `${addDays(TODAY, -1)}T09:00` }, ...rest] });
    expect(backupDue(s())).toBe(false);
    useStore.setState({ copied: { ops: 0, at: '' } });
    expect(backupDue(s())).toBe(true);
    s().copiedTo(s().backup());
    expect(backupDue(s())).toBe(false);
    s().open('demo');
    expect(backupDue(s())).toBe(false);
  });
});
