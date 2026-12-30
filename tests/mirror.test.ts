import { describe, expect, it } from 'vitest';
import { apply, fromServer, Mirror, type Change } from '../src/data/mirror';
import { applyOp, type Op } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import month from './released/2026-12-30.json';

const travel = (changes: string[]) => JSON.parse(`[${changes.join()}]`) as Change[],
  plain = (x: object) => {
    const { me: _, accountIndex: __, ...rest } = JSON.parse(JSON.stringify(x));
    return rest;
  };

describe('what the server sends after an operation', () => {
  it('leaves a screen with the same books, for every kind of operation', () => {
    const db = companyDB(),
      server = new Mirror(db);
    let screen = JSON.parse(server.json);
    for (const op of month.log as Op[]) {
      applyOp(db, op);
      screen = apply(screen, travel(server.changes(db)));
      expect(screen, op.t).toEqual(plain(db));
    }
    expect(JSON.parse(server.json)).toEqual(plain(db));
  });
  it('is only what changed', () => {
    const list = Array.from({ length: 500 }, (_, i) => ({ id: i, qty: 5 })),
      books = { list, name: 'أ', other: [{ id: 1 }] },
      m = new Mirror(books);
    expect(m.changes(books)).toEqual([]);
    list[3].qty = 4;
    list[4].qty = 4;
    list[90].qty = 1;
    list.push({ id: 500, qty: 5 });
    expect(travel(m.changes(books))).toEqual([
      ['list', 3, 2, [list[3], list[4]]],
      ['list', 90, 1, [list[90]]],
      ['list', 500, 0, [list[500]]],
    ]);
    list.unshift({ id: -1, qty: 9 });
    expect(travel(m.changes(books))).toEqual([['list', 0, 0, [{ id: -1, qty: 9 }]]]);
    list.splice(10, 2);
    books.name = 'ب';
    expect(travel(m.changes(books))).toEqual([
      ['list', 10, 2, []],
      ['name', 'ب'],
    ]);
  });
  it('does not touch the lists of the books it was given', () => {
    const before = { a: [1, 2], b: [3] },
      after = apply(before, [['a', 2, 0, [9]]]);
    expect([before.a, after.a, after.b === before.b]).toEqual([[1, 2], [1, 2, 9], true]);
  });
});

it('never shows a hidden figure as a zero', () => {
  const x = fromServer('{"cost":null,"qty":4}', true) as { cost: number; qty: number };
  expect([x.qty, x.cost, x.cost * x.qty]).toEqual([4, NaN, NaN]);
});
