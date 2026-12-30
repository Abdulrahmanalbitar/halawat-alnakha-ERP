import { readdirSync, readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 1, 8, 9) }));
import { applyOp } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import { figures } from './helpers';

/**
 * Companies keep the log that an earlier version wrote, and a new version builds their books from it. Each file here is a made-up
 * month as a released version left it, with the figures it showed. If one of them changes, a real company's figures would change too:
 * put the new rule in the screen instead of the operation, and leave the file as it is.
 */
const dir = new URL('released/', import.meta.url);
it.each(readdirSync(dir))('shows the figures that the version of %s showed', file => {
  const month = JSON.parse(readFileSync(new URL(file, dir), 'utf8')),
    db = companyDB();
  for (const op of month.log) applyOp(db, op);
  expect(figures(db)).toEqual(month.figures);
});
