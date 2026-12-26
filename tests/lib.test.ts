import { describe, expect, it } from 'vitest';
import { tafqit } from '../src/lib/tafqit';
import { arDays, arInvoices } from '../src/lib/ar';
import { isValidVatNo, zatcaQr } from '../src/lib/zatca';
import { bestOrder, routeKm } from '../src/lib/route';
import { ask, isOpenEnded } from '../src/lib/assistant';
import { aiBrief } from '../src/lib/aiBrief';
import { forecast } from '../src/lib/forecast';
import { toCSV } from '../src/lib/export';
import { buildDB } from '../src/data/seed/build';

describe('tafqit', () => {
  it.each([
    [1, 'ريال'],
    [15182.3, 'خمسة عشر ألفاً ومائة واثنان وثمانون'],
    [12500, 'اثنا عشر ألفاً وخمسمائة'],
    [0.5, 'خمسون هللة'],
    [1000000, 'مليون'],
  ])('%s', (n, part) => expect(tafqit(n)).toContain(part));
  it('names dollars', () => expect(tafqit(100, 'USD')).toContain('دولار'));
});
describe('Arabic counting', () => {
  it.each([
    [1, 'يوم'],
    [2, 'يومين'],
    [3, '3 أيام'],
    [10, '10 أيام'],
    [11, '11 يوماً'],
    [99, '99 يوماً'],
    [100, '100 يوم'],
    [103, '103 أيام'],
    [402, '402 يوم'],
  ])('%i', (n, t) => expect(arDays(n)).toBe(t));
  it('counts invoices', () => expect(arInvoices(3)).toBe('3 فواتير'));
});
describe('ZATCA helpers', () => {
  it('checks the VAT number shape', () => {
    expect(isValidVatNo('300000000000003')).toBe(true);
    expect(isValidVatNo('123')).toBe(false);
  });
  it('encodes the five QR fields as TLV', () => {
    const b = Uint8Array.from(atob(zatcaQr('شركة', '300000000000003', '2026-01-01T10:00:00', 115, 15)), c => c.charCodeAt(0));
    const tags: number[] = [];
    for (let i = 0; i < b.length; i += 2 + b[i + 1]) tags.push(b[i]);
    expect(tags.slice(0, 5)).toEqual([1, 2, 3, 4, 5]);
  });
});
describe('route', () => {
  it('never returns a longer route', () => {
    const s = { lat: 0, lon: 0 },
      p = [
        [3, 0],
        [1, 0],
        [2, 0],
      ].map(([lat, lon]) => ({ lat, lon }));
    expect(bestOrder(s, p).map(x => x.lat)).toEqual([1, 2, 3]);
    expect(routeKm(s, bestOrder(s, p))).toBeLessThan(routeKm(s, p));
  });
});
describe('assistant', () => {
  const db = buildDB();
  it('prefills a receipt voucher', () => {
    const c = db.customers.find(x => x.name === 'تموينات الواحة')!;
    expect(ask(db, 'سند قبض من تموينات الواحة ٥٠٠٠').links![0].to).toBe(
      `/finance/vouchers/new?kind=receipt&party=${c.id}&amt=5000`,
    );
  });
  it('answers expiry questions from the batches', () =>
    expect(ask(db, 'شو رح تنتهي صلاحيته؟').links![0].to).toBe('/inventory/expiry'));
  it('says so when it does not understand', () => expect(ask(db, 'بدي طير').table).toBeUndefined());
});
describe('open questions', () => {
  it.each(['كيف أحسّن الهامش؟', 'ليش نزلت المبيعات؟', 'شو رأيك بالمخزون؟', 'شو أهم 3 أشياء أركز عليها؟'])('%s', q =>
    expect(isOpenEnded(q)).toBe(true),
  );
  it.each(['كم بعنا اليوم؟', 'كيف وضع السيولة؟', 'سند قبض من تموينات الواحة 5000'])('%s is a plain lookup', q =>
    expect(isOpenEnded(q)).toBe(false),
  );
});
describe('brief for Claude', () => {
  const text = aiBrief(buildDB());
  it('has no holes and stays small', () => {
    expect(text).not.toMatch(/undefined|NaN|\[object/);
    expect(text.length).toBeLessThan(14_000);
  });
});
describe('forecast', () => {
  const rows = forecast(buildDB());
  it('keeps the trend within limits and orders in tens', () => {
    for (const r of rows) {
      expect(Math.abs(r.trend)).toBeLessThanOrEqual(0.25);
      expect(r.suggested % 10).toBe(0);
      expect(r.next30).toBeGreaterThanOrEqual(0);
    }
  });
});
describe('CSV', () => {
  it('quotes separators and defuses formulas', () => {
    expect(
      toCSV(
        ['أ', 'ب'],
        [
          ['x,y', '=1+1'],
          ['قال "نعم"', -5],
        ],
      ),
    ).toBe('\uFEFFأ,ب\r\n"x,y",\'=1+1\r\n"قال ""نعم""",-5');
  });
});
