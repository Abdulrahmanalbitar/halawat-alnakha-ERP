import { describe, expect, it, vi } from 'vitest';
import { tafqit } from '../src/lib/tafqit';
import { arCustomers, arDays, arInvoices, arItems } from '../src/lib/ar';
import { barcodeBits, isEan13, withCheck } from '../src/lib/barcode';
import { isValidVatNo, zatcaQr } from '../src/lib/zatca';
import { dayNow, followClock, rightNow, timeNow } from '../src/lib/dates';
import { compact, money, money0, num, pct, signed } from '../src/lib/format';
import { readNumber } from '../src/lib/num';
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
describe('a number box', () => {
  it.each([
    ['', ''],
    [' ', ''],
    ['1500', 1500],
    ['١٬٥٠٠٫٧٥', 1500.75],
    ['۱۲', 12],
    ['1,500.5', 1500.5],
    ['1 500', 1500],
    ['\u200e90\u200f', 90],
    ['12.', 12],
    ['.5', 0.5],
    ['15o0', undefined],
    ['12،5', undefined],
    ['1.2.3', undefined],
    ['-5', undefined],
    ['1e5', undefined],
    ['Infinity', undefined],
    ['99999999999', undefined],
  ])('reads %j', (text, n) => expect(readNumber(text)).toBe(n));
  it('takes whole numbers, a minus or an end only where asked', () => {
    expect(['2', '2.', '2.0', '2.5'].map(x => readNumber(x, { whole: true }))).toEqual([2, 2, 2, undefined]);
    expect(['-18', '-', '-.5'].map(x => readNumber(x, { signed: true }))).toEqual([-18, undefined, -0.5]);
    expect(['100', '100.1'].map(x => readNumber(x, { most: 100 }))).toEqual([100, undefined]);
  });
});
describe('signs', () => {
  const F = '\u200E'; // without it a sign moves to the far side of its figure in Arabic text
  it('stand in front of the figure', () => {
    expect([money(-5), money0(-5), num(-5), pct(-0.05), compact(-5000)]).toEqual(
      ['-5.00', '-5', '-5', '-5.0%', '-5.0 ألف'].map(x => F + x),
    );
    expect([signed(5), signed(-5), signed(0.05, pct)]).toEqual([`${F}+5`, `${F}-5`, `${F}+5.0%`]);
  });
  it('are left out where nothing changed, or where the figure is hidden', () => {
    expect([signed(0), signed(0.0001, pct), signed(0.4, money0), signed(NaN, money0)]).toEqual(['0', '0.0%', '0', '—']);
  });
});
describe('the clock', () => {
  it('is the one of the server, in Riyadh, wherever the phone is', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-14T20:50:00Z') });
    followClock(600000); // this phone is ten minutes late
    expect([rightNow(), dayNow(), timeNow()]).toEqual(['2027-01-15T00:00', '2027-01-15', '00:00']);
    followClock();
    expect(rightNow()).toMatch(/^2027-01-1[45]T\d\d:50$/);
    vi.useRealTimers();
  });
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
  it('changes the dual after a preposition', () => {
    expect([arItems(2), arItems(2, 'of')]).toEqual(['صنفان', 'صنفين']);
    expect([arCustomers(2), arCustomers(2, 'of')]).toEqual(['عميلان', 'عميلين']);
  });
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
describe('barcodes', () => {
  it('knows a valid retail number by its last digit', () => {
    expect(withCheck('400638133393')).toBe('4006381333931');
    expect([isEan13('4006381333931'), isEan13('4006381333932'), isEan13('0'), isEan13('')]).toEqual([true, false, false, false]);
  });
  it('draws EAN-13 in 95 bars and spaces between its guards', () => {
    const bits = barcodeBits('4006381333931');
    expect(bits).toHaveLength(95);
    expect([bits.slice(0, 3), bits.slice(45, 50), bits.slice(-3)]).toEqual(['101', '01010', '101']);
  });
  it('draws any other code as Code 128, with its check symbol', () => {
    // start, six signs, check and stop: eleven modules each, two more at the end
    const bits = barcodeBits('HN-042');
    expect(bits).toHaveLength(9 * 11 + 2);
    expect([bits.slice(0, 11), bits.slice(-13)]).toEqual(['11010010000', '1100011101011']);
    expect(barcodeBits('كود')).toBe(''); // a scanner cannot read Arabic letters, so nothing is drawn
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
  it('leaves a figure empty that the person may not see', () => {
    expect(toCSV(['الصنف', 'التكلفة'], [['سكاكر', NaN]])).toBe('\uFEFFالصنف,التكلفة\r\nسكاكر,');
  });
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
