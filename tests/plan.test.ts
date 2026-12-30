import { beforeEach, describe, expect, it, vi } from 'vitest';
// Thursday 14 January 2027: twelve working days after the made-up company opened its books.
vi.hoisted(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 14, 10) }));
import type { DB, PlanTask, Visit } from '../src/data/types';
import { ACC } from '../src/data/engine';
import {
  commissionBase,
  computePerf,
  monthCurve,
  monthPlan,
  rate,
  targetMonths,
  taskState,
  visitState,
  weekRows,
  weekStart,
  weeksOf,
  workdays,
} from '../src/lib/plan';
import { company, run, sell } from './helpers';

const DAY = '2027-01-14',
  MONTH = '2027-01';
let db: DB;
/** What the store does after every operation: a new snapshot, so nothing worked out before is reused. */
const fresh = () => (db = { ...db });
beforeEach(() => {
  db = company();
});

describe('the working calendar', () => {
  it('works from Saturday to Thursday', () => {
    expect(weekStart('2027-01-08')).toBe('2027-01-02'); // a Friday belongs to the week before it
    expect(weekStart('2027-01-09')).toBe('2027-01-09');
    expect(workdays('2027-01-01', '2027-01-31')).toBe(26);
  });
  it('cuts the weeks at the ends of the month and loses no day', () => {
    expect(weeksOf(MONTH).map(w => [w.n, w.from, w.days])).toEqual([
      [1, '2027-01-02', 6],
      [2, '2027-01-09', 6],
      [3, '2027-01-16', 6],
      [4, '2027-01-23', 6],
      [5, '2027-01-30', 2],
    ]);
    for (let m = 1; m <= 12; m++) {
      const key = `2028-${String(m).padStart(2, '0')}`,
        w = weeksOf(key);
      expect(w.reduce((s, x) => s + x.days, 0)).toBe(workdays(`${key}-01`, w.at(-1)!.to));
    }
  });
});

describe('targets', () => {
  it('rates a rep as the owner does: 100% excellent, 75% good', () => {
    expect([rate(0, 100), rate(74, 100), rate(75, 100), rate(100, 100), rate(5, 0)]).toEqual([
      'none',
      'weak',
      'good',
      'great',
      'none',
    ]);
  });
  it('adds up the month of each rep, returns deducted', () => {
    const inv = sell(db, 10); // 900 net
    run(db, 'creditNote', {
      date: DAY,
      invoiceId: inv.id,
      lines: [{ batchId: inv.lines[0].batchId, qty: 2 }],
      reason: 'تالف',
      restock: false,
    });
    sell(db, 5, { customerId: 'C-0003', repId: 'R-02', payment: 'cash' });
    fresh();
    const m = monthPlan(db, MONTH),
      [a, b] = m.rows;
    expect([a.sales, a.commission, a.left]).toEqual([720, 14.4, 29280]);
    expect([b.sales, b.commission, b.collected]).toEqual([450, 13.5, 517.5]);
    expect([m.target, m.sales, m.gone, m.left, m.days]).toEqual([45000, 1170, 12, 14, 26]);
    expect(m.forecast).toBe(2535); // 1170 in 12 days, over 26 days
    expect(monthCurve(db, MONTH).at(-1)!.actual).toBe(1170);
  });
  it('expects nothing from before the first day on the system', () => {
    db.started = '2027-01-10';
    fresh();
    const m = monthPlan(db, MONTH);
    expect([m.begin, m.gone]).toEqual(['2027-01-10', 5]);
    expect(m.pace).toBeCloseTo(5 / 26, 6);
    expect(targetMonths(db, '2026-01-01', '2026-12-31')).toBe(0);
    expect(targetMonths(db, '2027-01-01', '2027-01-31')).toBeCloseTo(19 / 26, 6);
    // a period that runs past this month counts to its end only
    expect(targetMonths(db, '2027-01-01', '2027-12-31')).toBeCloseTo(19 / 26, 6);
  });
  it('compares a running week with the days that have passed', () => {
    sell(db, 100);
    fresh();
    const [w1, w2] = weeksOf(MONTH).map(w => weekRows(db, w)[0]);
    expect(w2).toMatchObject({ target: 7500, sales: 9000, diff: 1500, rating: 'great', running: true });
    expect(w1).toMatchObject({ sales: 0, rating: 'none', running: false });
  });
  it('counts collected money without VAT when the commission goes by collection', () => {
    sell(db, 10, { payment: 'cash' });
    run(db, 'voucher', {
      kind: 'receipt',
      date: DAY,
      partyType: 'customer',
      partyId: 'C-0002',
      partyName: 'عميل',
      method: 'cash',
      cashAccount: ACC.cash,
      amount: 1150,
      memo: '',
      allocations: [{ docId: 'OLD-7', amount: 1150 }],
    });
    const p = computePerf(db, '2027-01-01', '2027-01-31').get('R-01')!;
    expect(p.collected).toBe(2185);
    expect(commissionBase(db, p, 'collected')).toBe(1900);
    expect(commissionBase(db, p, 'sales')).toBe(900);
  });
});

describe('visits and tasks', () => {
  const add = (x: Partial<Visit>, day = DAY) => {
    const { ref } = run(
      db,
      'visitAdd',
      {
        visit: {
          repId: 'R-01',
          customerId: 'C-0002',
          date: day,
          plannedTime: '10:00',
          status: 'planned',
          kind: 'visit',
          goal: 'order',
          ...x,
        },
      },
      day,
    );
    return db.visits.find(v => v.id === ref)!;
  };
  it('keeps a follow-up open until the customer is contacted again', () => {
    const v = add({ status: 'done', result: 'مهتم', nextDate: '2027-01-12' }, '2027-01-10');
    expect(visitState(fresh(), v)).toBe('followLate');
    add({ status: 'done', kind: 'call' });
    expect(visitState(fresh(), v)).toBe('done');
  });
  it('marks a planned visit late only after its day', () => {
    expect(visitState(db, add({}))).toBe('planned');
    expect(visitState(db, add({ date: '2027-01-13' }))).toBe('late');
  });
  it('counts contacts, orders and samples', () => {
    const v = add({ goal: 'order' });
    sell(db, 3, { visitId: v.id });
    add({ status: 'done', samples: true });
    expect(v).toMatchObject({ status: 'done', amount: 310.5 });
    expect(computePerf(db, DAY, DAY).get('R-01')).toMatchObject({ contacts: 2, orders: 1, samples: 1 });
  });
  it('shows a task as late once its last day has passed', () => {
    const t = { id: 'T-01', title: 'مهمة', from: '2027-01-02', to: '2027-01-13', status: 'todo' } as PlanTask;
    expect(taskState(t)).toBe('late');
    expect(taskState({ ...t, to: DAY })).toBe('todo');
    expect(taskState({ ...t, status: 'done' })).toBe('done');
  });
});
