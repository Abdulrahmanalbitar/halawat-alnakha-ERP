import { afterAll, expect, it, vi } from 'vitest';

// The demo is built around the day it is opened, so it has to hold on every kind of day.
afterAll(() => void vi.useRealTimers());

it.each([
  ['a Friday that starts a month and a year', '2027-01-01'],
  ['the first working day of the year', '2027-01-02'],
  ['the last day of a quarter', '2027-06-30'],
  ['the last day of a year', '2027-12-31'],
  ['a leap day', '2028-02-29'],
])('the demo opens healthy on %s', async (_, date) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${date}T11:00`) });
  vi.resetModules();
  const { ACC } = await import('../src/data/engine'),
    { buildDB } = await import('../src/data/seed/build'),
    { TODAY, addDays, monthKey } = await import('../src/lib/dates'),
    { monthPlan } = await import('../src/lib/plan'),
    { REPORTS } = await import('../src/lib/reports'),
    { ask, quickQuestions } = await import('../src/lib/assistant'),
    { bal, expectHealthy } = await import('./helpers'),
    db = buildDB(),
    holes = /undefined|NaN|Infinity|\[object/;
  expect(TODAY).toBe(date);
  expectHealthy(db);
  for (const c of [ACC.cash, ACC.bankNcb, ACC.bankRajhi]) expect(bal(db, c)).toBeGreaterThan(0);
  for (const r of REPORTS) expect(JSON.stringify(r.run(db, addDays(TODAY, -29), TODAY)), r.id).not.toMatch(holes);
  for (const q of quickQuestions(db)) expect(ask(db, q).unknown, q).toBeFalsy();
  const m = monthPlan(db, monthKey(TODAY));
  expect(m.pct).toBeLessThan(m.pace + 0.35);
  expect(Math.max(...db.invoices.map(i => Date.parse(i.date)))).toBeLessThanOrEqual(Date.parse(date));
});
