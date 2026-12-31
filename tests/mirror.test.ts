import { describe, expect, it } from 'vitest';
import { Room, Shadow, type Found } from '../server/rooms';
import { apply, fromServer, type Change } from '../src/data/mirror';
import { applyOp, type Op } from '../src/data/ops';
import { companyDB } from '../src/data/seed/empty';
import type { DB, Role } from '../src/data/types';
import { viewFor } from '../src/lib/access';
import month from './released/2026-12-31.json';

const plain = (x: object) => {
  const { me: _, accountIndex: __, ...rest } = JSON.parse(JSON.stringify(x));
  return rest;
};
const role = (id: string, perms: Role['perms']): Role => ({ id, name: id, desc: '', perms });
/** Combinations that no role of the start has, but that a manager can make. */
const ODD = [
  role('only-visits', { distribution: ['view'] }),
  role('only-staff', { hr: ['view'], compliance: ['view'] }),
  role('buyer-seller', { purchasing: ['view'], pos: ['view'] }),
  role('nothing', {}),
];

describe('what the server sends after an operation', () => {
  it('leaves every role with the books it may see, for every kind of operation', () => {
    let db = companyDB();
    db.roles.push(...ODD);
    // One of each role, and two reps with their own customers
    const people = [
        ...db.roles.filter(r => r.id !== 'rep').map(r => ({ role: r.id, rep: '' })),
        ...['R-01', 'R-02', ''].map(rep => ({ role: 'rep', rep })),
      ],
      roleOf = (id: string) => db.roles.find(r => r.id === id),
      shadow = new Shadow(db),
      rooms = people.map(x => new Room(db, roleOf(x.role), x.rep)),
      screens = rooms.map(r => JSON.parse(r.state(db)) as DB),
      sent: string[] = [];
    rooms.forEach((r, i) =>
      r.screens.add(step => {
        const [, , changes] = JSON.parse(step!) as [number, string, Change[]];
        sent.push(step!);
        screens[i] = apply(screens[i], changes);
      }),
    );
    (month.log as Op[]).forEach((op, n) => {
      applyOp(db, op);
      db = { ...db };
      const found = shadow.changes(db);
      rooms.forEach((r, i) => {
        // The month changes the rights of a role once, and a rep gets new customers. Their screens fetch all the books again then
        const { role, rep } = people[i];
        if (r.fits(db, roleOf(role))) r.tell(n + 1, 'seal', db, found);
        else {
          rooms[i] = new Room(db, roleOf(role), rep);
          rooms[i].screens.add([...r.screens][0]);
          screens[i] = JSON.parse(rooms[i].state(db));
        }
        expect(screens[i], `${op.t} for ${role} ${rep}`).toEqual(plain(viewFor(db, roleOf(role), rep)));
      });
      // Nothing of an old record in the long lists changed that is not looked at after each entry
      expect(shadow.changes(db, true), op.t).toEqual([]);
    });
    expect(sent.length).toBeGreaterThan(month.log.length * 5);
  });
  it('is only what changed', () => {
    const list = Array.from({ length: 500 }, (_, i) => ({ id: i, qty: 5 })),
      books = { list, name: 'أ', other: [{ id: 1 }] },
      shadow = new Shadow(books),
      /** Without the records that were there before. */
      told = (found: Found[]) => found.map(f => ('at' in f ? [f.key, f.at, f.was.length, f.now] : [f.key, f.now]));
    expect(shadow.changes(books)).toEqual([]);
    list[3].qty = 4;
    list[4].qty = 4;
    list[90].qty = 1;
    list.push({ id: 500, qty: 5 });
    expect(told(shadow.changes(books))).toEqual([
      ['list', 3, 2, [list[3], list[4]]],
      ['list', 90, 1, [list[90]]],
      ['list', 500, 0, [list[500]]],
    ]);
    list.unshift({ id: -1, qty: 9 });
    list[7].qty = 8;
    expect(told(shadow.changes(books))).toEqual([
      ['list', 0, 0, [{ id: -1, qty: 9 }]],
      ['list', 7, 1, [list[7]]],
    ]);
    list.splice(10, 2);
    books.name = 'ب';
    expect(told(shadow.changes(books))).toEqual([
      ['list', 10, 2, []],
      ['name', 'ب'],
    ]);
  });
  it('says nothing to a role about a change that it may not see', () => {
    const db = companyDB(),
      found = (key: string, was: object, now: object) => [{ key, at: 0, was: [was], now: [now] }],
      steps: string[] = [],
      room = new Room(db, role('store', { inventory: ['view'] }));
    room.screens.add(s => steps.push(s!));
    db.batches = [{ id: 'B-1', qty: 5, unitCost: 41 }] as DB['batches'];
    room.tell(1, 'a', db, found('batches', { ...db.batches[0], unitCost: 40 }, db.batches[0]));
    room.tell(2, 'b', db, found('batches', { ...db.batches[0], qty: 6 }, db.batches[0]));
    expect(steps).toEqual(['[1,"a",[]]', '[2,"b",[["batches",0,1,[{"id":"B-1","qty":5,"unitCost":null}]]]]']);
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
