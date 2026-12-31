import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DB, Lead, News, Rep, Visit } from '../src/data/types';
import { ACC } from '../src/data/engine';
import { prepare } from '../src/data/entry';
import { applyOp, fromLog, toLog } from '../src/data/ops';
import { buildDB } from '../src/data/seed/build';
import { NAV, inApp } from '../src/components/layout/nav';
import { mayOpen, viewFor } from '../src/lib/access';
import { alerts } from '../src/lib/alerts';
import { draftFor, draftsOf, dropDrafts, keepDraft, lineOf, setQty, wantOf } from '../src/lib/basket';
import { twinsOf } from '../src/lib/customers';
import { newDay } from '../src/lib/dates';
import {
  custody,
  dayFigures,
  dayLoad,
  dayOf,
  ideasFor,
  inOrder,
  missedOf,
  nudgesFor,
  offBy,
  timesFor,
  whereIs,
} from '../src/lib/day';
import { money } from '../src/lib/format';
import { newsOf } from '../src/lib/news';
import { dueMessage, receiptMessage, statementMessage } from '../src/lib/messages';
import { dueRows, monthPlan } from '../src/lib/plan';
import { ROAD, km } from '../src/lib/route';
import { bestOffer } from '../src/lib/offers';
import { cartonsIn, totalsOf } from '../src/lib/salesOrders';
import { custAdvances, custBalances, partyLedger } from '../src/lib/selectors';
import { scopeOf } from '../src/lib/own';
import { statementOf, type Period } from '../src/lib/statement';
import { unreadOf } from '../src/components/my/useNews';
import { finds, phoneKey, plain } from '../src/lib/words';
import { company, customer, expectHealthy, sum, working } from './helpers';

/** A Thursday, two weeks after the company started. */
const DAY = '2027-01-14';
let db: DB;
const rep = (id = 'R-01'): Rep => db.reps.find(r => r.id === id)!;
/** One entry of a rep, or of someone in the office, on its way into the books. */
function send(t: string, p: unknown, who: { role?: string; rep?: string } = {}, at = `${DAY}T10:00`) {
  const role = db.roles.find(r => r.id === (who.role ?? (who.rep ? 'rep' : 'admin')))!;
  newDay(at.slice(0, 10));
  const entry = toLog(prepare(db, role, t, fromLog(toLog(p)), at, who.rep)),
    ref = applyOp(db, { t, at, p: entry, by: { id: role.id, name: who.rep ? rep(who.rep).name : role.name } }).ref!;
  newDay(DAY);
  db = { ...db };
  expectHealthy(db);
  return ref;
}
const one = { rep: 'R-01' },
  stop = (time: string, x: object = {}) => ({ customerId: 'C-0002', kind: 'visit', goal: 'order', plannedTime: time, ...x }),
  plan = (visits: object[], date = DAY, at = `${date}T07:00`) => {
    const n = db.visits.length;
    send('visitPlan', { repId: '', date, visits }, one, at);
    return db.visits.slice(n).map(v => v.id);
  },
  visit = (id: string) => db.visits.find(v => v.id === id)!,
  lead = (x: Partial<Lead> = {}) =>
    send(
      'leadSave',
      {
        lead: {
          ...{ id: '', date: DAY, repId: '', name: 'محل محتمل', type: 'بقالة', city: 'الرياض', district: '', contact: '' },
          ...{ phone: '', heat: 'hot', stage: 'contact', monthly: 3000, action: '', ...x },
        },
      },
      one,
    ),
  /** The books as someone else opens them. */
  as = (role: string, rep?: string): DB => ({
    ...viewFor(
      db,
      db.roles.find(r => r.id === role)!,
      rep,
    ),
    me: { ...db.me, role },
  }),
  seen = () => as('rep', 'R-01');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${DAY}T08:02:00`));
  newDay(DAY);
  db = company();
  // Shops at known places, each a little further north
  for (const [id, lat] of [
    ['C-0010', 24.8],
    ['C-0011', 24.9],
    ['C-0012', 25],
  ] as const)
    send('customerAdd', customer(id, { lat, lon: 46.7, pinned: true, city: 'الرياض' }), {}, '2027-01-03T09:00');
});
afterEach(() => vi.useRealTimers());
afterAll(() => newDay());

describe('the day of a rep', () => {
  it('starts with the one he is with, then the others by their time', () => {
    const [a, b, c] = plan([stop('10:00', { customerId: 'C-0010' }), stop('11:00', { customerId: 'C-0011' }), stop('12:00')]),
      ids = () => {
        const d = dayOf(db, rep());
        return [d.here?.id, d.open.map(l => l.v.id), d.over.map(v => v.id), d.all];
      };
    expect(ids()).toEqual([undefined, [a, b, c], [], 3]);
    send('visitArrive', { id: c }, one, `${DAY}T10:05`);
    expect(ids()).toEqual([c, [a, b], [], 3]);
    // He left without a word and is with another one now
    send('visitArrive', { id: a }, one, `${DAY}T10:40`);
    expect(ids()).toEqual([a, [c, b], [], 3]);
    send('visitClose', { id: a, patch: { status: 'done', result: 'طلب بضاعة' } }, one, `${DAY}T11:00`);
    expect(ids()).toEqual([c, [b], [a], 3]);
    send('visitClose', { id: c, patch: { status: 'skipped', note: 'المحل مغلق' } }, one, `${DAY}T11:20`);
    expect(ids()).toEqual([undefined, [b], [a, c].sort((x, y) => (visit(x).arrived! < visit(y).arrived! ? -1 : 1)), 3]);
  });
  it('measures the way only between doors that somebody saved', () => {
    plan([
      stop('10:00', { customerId: 'C-0010' }),
      stop('11:00', { customerId: 'C-0011' }),
      stop('12:00'),
      stop('13:00', { customerId: 'C-0012' }),
    ]);
    // Nobody knows where he is before his first visit, and nobody saved the door of the third shop
    expect(dayOf(db, rep()).open.map(l => l.km && Math.round(l.km))).toEqual([undefined, 15, undefined, undefined]);
    const spot = { lat: 24.7, lon: 46.7, m: 10 };
    send('visitArrive', { id: db.visits[0].id, spot }, one, `${DAY}T10:00`);
    expect(whereIs(db, rep())).toEqual({ lat: 24.7, lon: 46.7 });
    expect(Math.round(dayOf(db, rep()).open[0].km!)).toBe(Math.round(km(spot, { lat: 24.9, lon: 46.7 })));
  });
  it('tells the office when he was not at the door', () => {
    const [a, b, c] = plan([stop('10:00', { customerId: 'C-0010' }), stop('11:00', { customerId: 'C-0011' }), stop('12:00')]),
      far = { lat: 24.82, lon: 46.7, m: 20 };
    send('visitArrive', { id: a, spot: far }, one, `${DAY}T10:00`);
    expect(offBy(db, visit(a))).toBeCloseTo(km(far, { lat: 24.8, lon: 46.7 }) / ROAD);
    expect(offBy(db, visit(a))).toBeCloseTo(2.2, 1);
    // Not what a phone may be wrong by, and not where the door is a guess
    send('visitArrive', { id: b, spot: { lat: 24.902, lon: 46.7, m: 40 } }, one, `${DAY}T11:00`);
    send('visitArrive', { id: c, spot: far }, one, `${DAY}T12:00`);
    expect([offBy(db, visit(b)), offBy(db, visit(c))]).toEqual([undefined, undefined]);
  });
  it('brings back the visits that nobody closed, for two weeks', () => {
    const [old] = plan([stop('10:00')], '2027-01-03', '2027-01-03T07:00'),
      [mon, done] = plan([stop('10:00'), stop('11:00', { customerId: 'C-0010' })], '2027-01-11', '2027-01-11T07:00');
    send('visitClose', { id: done, patch: { status: 'done', result: 'تم' } }, one, '2027-01-11T11:30');
    plan([stop('10:00')]);
    expect(missedOf(db, 'R-01').map(v => v.id)).toEqual([mon, old]);
    expect(missedOf(db, 'R-02')).toEqual([]);
    expect(nudgesFor(db, rep()).find(n => n.key === 'missed')?.text).toBe('زيارتان بلا نتيجة من أيام سابقة');
    newDay('2027-01-18');
    db = { ...db };
    expect(missedOf(db, 'R-01').map(v => v.date)).toEqual([DAY, '2027-01-11']);
  });
  it('sets new visits after the last one, and none in the past', () => {
    // 25 visits a week and more make a full day of the others
    expect([
      dayLoad({ ...rep(), weeklyVisits: 60 }),
      dayLoad({ ...rep(), weeklyVisits: 0 }),
      dayLoad({ ...rep(), weeklyVisits: 1 }),
    ]).toEqual([10, 10, 1]);
    expect(timesFor(db, 'R-01', DAY, 2)).toEqual(['09:00', '09:40']);
    plan([stop('10:30')]);
    expect(timesFor(db, 'R-01', DAY, 2)).toEqual(['11:10', '11:50']);
    vi.setSystemTime(new Date(`${DAY}T16:34:00`));
    expect(timesFor(db, 'R-01', DAY, 1)).toEqual(['16:40']);
    expect(timesFor(db, 'R-01', '2027-01-16', 1)).toEqual(['09:00']);
    vi.setSystemTime(new Date(`${DAY}T23:10:00`));
    expect(timesFor(db, 'R-01', DAY, 1)[0] <= '23:59').toBe(true);
  });
  it('has the figures that the office counts', () => {
    db = working();
    const f = dayFigures(db, 'R-01'),
      mine = db.orders.filter(o => o.repId === 'R-01' && o.date === DAY && o.status !== 'cancelled');
    expect(f.orders).toBe(mine.length);
    expect(f.ordered).toBeCloseTo(sum(mine.map(o => totalsOf(o.lines).total)));
    expect(f.sales).toBeCloseTo(sum(db.invoices.filter(i => i.repId === 'R-01' && i.date === DAY).map(i => i.net)));
    send('repCollect', { repId: '', customerId: 'C-0002', method: 'mada', amount: 120, memo: '' }, one);
    expect(dayFigures(db, 'R-01').collected).toBeCloseTo(120);
  });
});

describe('whom he should see', () => {
  it('begins with what was promised and what is owed', () => {
    const l = lead({ name: 'حلويات الركن', action: 'إرسال عينات', nextDate: '2027-01-12' }),
      ideas = ideasFor(db, 'R-01', DAY);
    expect(
      ideas
        .map(x => x.id)
        .slice(0, 2)
        .sort(),
    ).toEqual(['C-0002', l].sort());
    const owes = ideas.find(x => x.id === 'C-0002')!;
    expect(owes).toMatchObject({ goal: 'collect' });
    expect(owes.why[0]).toMatchObject({ tone: 'bad', text: 'متأخر 1,150 ر.س منذ 14 يوماً' });
    expect(ideas.find(x => x.id === l)).toMatchObject({ leadId: l, customerId: '' });
    // Only his own, and nobody twice
    expect(ideas.some(x => x.customerId === 'C-0003')).toBe(false);
    expect(new Set(ideas.map(x => x.id)).size).toBe(ideas.length);
  });
  it('leaves out who has a visit already, and brings back a promise that was not kept', () => {
    const [id] = plan([stop('10:00')]);
    expect(ideasFor(db, 'R-01', DAY).some(x => x.id === 'C-0002')).toBe(false);
    send('visitClose', { id, patch: { status: 'done', result: 'تم', action: 'توصيل كتالوج', nextDate: '2027-01-16' } }, one);
    expect(ideasFor(db, 'R-01', DAY).find(x => x.id === 'C-0002')?.why[0].text).not.toContain('توصيل كتالوج');
    expect(ideasFor(db, 'R-01', '2027-01-16').find(x => x.id === 'C-0002')?.why[0]).toEqual({
      text: 'توصيل كتالوج',
      tone: 'gold',
    });
  });
  it('names the next step with a lead once, though it stands on the lead and on his last visit', () => {
    const l = lead(),
      [id] = plan([stop('09:00', { customerId: '', leadId: l, goal: 'open' })]);
    send('visitClose', { id, patch: { status: 'done', result: 'مهتم', action: 'يجهّز أوراقه', nextDate: '2027-01-16' } }, one);
    expect(ideasFor(db, 'R-01', '2027-01-16').find(x => x.id === l)!.why).toEqual([{ text: 'يجهّز أوراقه', tone: 'gold' }]);
  });
  it('sends him to an empty shelf and to those whose day it is', () => {
    const b = send(
      'branchSave',
      {
        branch: {
          ...{ id: '', customerId: 'C-0010', name: 'فرع العليا', city: 'الرياض', district: '', manager: '', phone: '' },
          ...{ grade: 'A', shelf: 'missing' },
        },
      },
      one,
    );
    send('customerSave', { id: 'C-0011', patch: { visitDays: [4] } }, one);
    const ideas = ideasFor(db, 'R-01', DAY);
    expect(ideas.find(x => x.id === 'C-0010')).toMatchObject({ branchId: b, goal: 'display' });
    expect(ideas.find(x => x.id === 'C-0011')!.why.map(w => w.text)).toContain('يومه المعتاد');
    expect(ideas.findIndex(x => x.id === 'C-0010')).toBeLessThan(ideas.findIndex(x => x.id === 'C-0012'));
  });
  it('takes the shortest way through them', () => {
    const all = ideasFor(db, 'R-01', DAY),
      three = ['C-0012', 'C-0010', 'C-0011'].map(id => all.find(x => x.id === id)!),
      way = (from: Visit['spot']) => {
        const [id] = plan([stop('08:10')]);
        send('visitArrive', { id, spot: from }, one, `${DAY}T08:10`);
        return inOrder(db, rep(), DAY, three).map(x => x.id);
      };
    expect(way({ lat: 24.7, lon: 46.7, m: 10 })).toEqual(['C-0010', 'C-0011', 'C-0012']);
  });
});

describe('the cash he carries', () => {
  const take = (amount: number, day: string) =>
      send('repCollect', { repId: '', customerId: 'C-0010', method: 'cash', amount, memo: '' }, one, `${day}T12:00`),
    /** The office takes a part of it: the oldest money first. */
    hand = (amount: number, day: string) =>
      send(
        'voucher',
        {
          ...{ kind: 'receipt', date: day, partyType: 'rep', partyId: 'R-01', partyName: rep().name, method: 'cash', amount },
          ...{ cashAccount: ACC.cash, allocations: [], memo: 'استلام جزء' },
        },
        { role: 'accountant' },
        `${day}T13:00`,
      );
  it('is as old as its oldest part', () => {
    expect(custody(db, 'R-01')).toEqual({ sum: 0 });
    take(300, '2027-01-05');
    take(500, '2027-01-09');
    take(200, '2027-01-12');
    expect(custody(db, 'R-01')).toEqual({ sum: 1000, since: '2027-01-05' });
    // 300 of the fifth are gone with it, and 100 of the ninth
    hand(400, '2027-01-12');
    expect(custody(db, 'R-01')).toEqual({ sum: 600, since: '2027-01-09' });
    hand(400, '2027-01-13');
    expect(custody(db, 'R-01')).toEqual({ sum: 200, since: '2027-01-12' });
    send('repSettle', { repId: 'R-01' }, {}, '2027-01-13T15:00');
    expect(custody(db, 'R-01')).toEqual({ sum: 0 });
    take(150, '2027-01-14');
    expect(custody(db, 'R-01')).toEqual({ sum: 150, since: '2027-01-14' });
  });
  it('is brought up after three days, with those who may take it from him', () => {
    take(900, '2027-01-12');
    const custodyOf = (role: string) => alerts(as(role)).find(a => a.key === 'custody');
    expect(custodyOf('admin')).toBeUndefined();
    newDay('2027-01-15');
    db = { ...db };
    expect(custodyOf('admin')).toMatchObject({ to: '/distribution?rep=R-01&tab=cash', sub: 'أقدمها منذ 3 أيام' });
    expect(custodyOf('admin')!.text).toContain('900');
    // He has no page of the reps, and writes a receipt instead
    expect(custodyOf('accountant')).toMatchObject({ to: '/finance/vouchers/new?kind=receipt&party=R-01' });
    expect(custodyOf('warehouse')).toBeUndefined();
    // He reads it himself a day earlier
    newDay(DAY);
    db = { ...db };
    expect(nudgesFor(db, rep()).find(n => n.key === 'cash')).toMatchObject({ text: 'معك 900 ر.س نقداً' });
  });
});

describe('an order that he writes at the customer', () => {
  const PROMO = {
      ...{ id: 'PR-001', name: '10 + 1', productIds: ['P-1'], discPct: 0, bonus: { buy: 10, free: 1 } },
      ...{ from: '2027-01-04', to: '2027-01-31', target: 'الكل', status: 'active', replies: [] },
    },
    terms = { priceList: 'retail' as const };
  it('has the prices of his list and the free cartons of the offer', () => {
    const plainLine = lineOf(db, terms, { productId: 'P-1', qty: 10 }, false);
    expect(plainLine).toEqual({ productId: 'P-1', qty: 10, price: 100 });
    send('promoAdd', PROMO, {}, '2027-01-04T09:00');
    const best = bestOffer(db, 'P-1', 10),
      line = lineOf(db, terms, { productId: 'P-1', qty: 10 }, false);
    expect(line).toEqual({ productId: 'P-1', qty: 11, price: 100, discPct: best.discPct, promoId: 'PR-001' });
    expect(cartonsIn([line])).toBe(11);
    expect(totalsOf([line]).net).toBeCloseTo(1000);
    // Written, and opened again: what the customer pays for stays the same
    expect(wantOf(db, line)).toMatchObject({ productId: 'P-1', qty: 10 });
  });
  it('keeps the terms that were agreed while nobody changes the quantity', () => {
    const agreed = { productId: 'P-1', qty: 12, price: 88 },
      want = wantOf(db, agreed);
    expect(lineOf(db, terms, want, false)).toBe(agreed);
    // Another quantity is another deal, except on a quote, where a price can be asked for again
    expect(lineOf(db, terms, { ...want, qty: 13 }, false)).toEqual({ productId: 'P-1', qty: 13, price: 100 });
    expect(lineOf(db, terms, { ...want, qty: 13 }, true)).toEqual({ productId: 'P-1', qty: 13, price: 88 });
    expect(lineOf(db, terms, { ...want, qty: 12, price: 85 }, true)).toEqual({ productId: 'P-1', qty: 12, price: 85 });
  });
  it('fills and empties the basket', () => {
    const a = setQty([], 'P-1', 3),
      b = setQty(a, 'P-2', 1);
    expect(setQty(b, 'P-1', 5)).toEqual([
      { productId: 'P-1', qty: 5 },
      { productId: 'P-2', qty: 1 },
    ]);
    expect(setQty(b, 'P-1', 0)).toEqual([{ productId: 'P-2', qty: 1 }]);
  });
  describe('and does not finish', () => {
    const kept = new Map<string, string>(),
      whose = (customerId: string, kind: 'order' | 'quote' = 'order') => ({ kind, customerId }),
      draft = (qty: number, day = DAY) => ({ wants: [{ productId: 'P-1', qty }], at: `${day}T10:00` });
    beforeEach(() => {
      kept.clear();
      const box = {
        getItem: (k: string) => kept.get(k) ?? null,
        setItem: (k: string, v: string) => void kept.set(k, v),
        removeItem: (k: string) => void kept.delete(k),
      };
      // The names of what is kept are read off the object itself, as in a browser
      vi.stubGlobal(
        'localStorage',
        new Proxy(box, {
          ownKeys: () => [...kept.keys()],
          getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
        }),
      );
      vi.stubGlobal('sessionStorage', { clear: () => {} });
    });
    afterEach(() => vi.unstubAllGlobals());
    it('waits on his phone until the end of the next day', () => {
      keepDraft(db, 'R-01', whose('C-0002'), draft(4));
      keepDraft(db, 'R-01', whose('C-0002', 'quote'), draft(9));
      keepDraft(db, 'R-01', whose('C-0002'), draft(5));
      expect(draftsOf(db, 'R-01').map(d => [d.kind, d.wants[0].qty])).toEqual([
        ['order', 5],
        ['quote', 9],
      ]);
      expect(draftFor(db, 'R-01', whose('C-0002'))?.wants[0].qty).toBe(5);
      expect(draftFor(db, 'R-01', whose('C-0010'))).toBeUndefined();
      expect(draftsOf(db, 'R-02')).toEqual([]);
      newDay('2027-01-15');
      expect(draftsOf(db, 'R-01')).toHaveLength(2);
      newDay('2027-01-16');
      expect(draftsOf(db, 'R-01')).toEqual([]);
    });
    it('goes when it is empty, when its item is not sold any more, and when he signs out', () => {
      keepDraft(db, 'R-01', whose('C-0002'), draft(4));
      keepDraft(db, 'R-01', whose('C-0002'), { wants: [], at: `${DAY}T10:01` });
      expect(kept.size).toBe(0);
      keepDraft(db, 'R-01', whose('C-0002'), draft(4));
      db.products[0].active = false;
      db = { ...db };
      expect(draftsOf(db, 'R-01')).toEqual([]);
      kept.set('hn-erp-something-else', '1');
      dropDrafts();
      expect([...kept.keys()]).toEqual(['hn-erp-something-else']);
    });
    it('is left alone when the phone keeps nothing', () => {
      vi.stubGlobal('localStorage', undefined);
      expect(() => keepDraft(db, 'R-01', whose('C-0002'), draft(4))).not.toThrow();
      expect(draftsOf(db, 'R-01')).toEqual([]);
      expect(dropDrafts).not.toThrow();
    });
  });
});

describe('what a customer gets to read', () => {
  it('is his account, and it adds up over any period', () => {
    db = working();
    send('repCollect', { repId: '', customerId: 'C-0002', method: 'cash', amount: 700, memo: '' }, one);
    const all = partyLedger(db, 'C-0002', [ACC.ar, ACC.custAdv]),
      owed = custBalances(db).get('C-0002')! + (custAdvances(db).get('C-0002') ?? 0);
    for (const day of [DAY, '2027-04-20', '2028-02-01'])
      for (const period of ['recent', 'year', 'all'] as Period[]) {
        newDay(day);
        const s = statementOf(db, 'C-0002', period);
        expect(s.balance).toBeCloseTo(owed);
        expect((s.before ?? 0) + sum(s.rows.map(r => r.debit - r.credit))).toBeCloseTo(owed);
        expect(s.rows.every(r => !s.from || r.date >= s.from)).toBe(true);
        expect(s.rows.length + all.filter(r => s.from && r.date < s.from).length).toBe(all.length);
      }
    newDay(DAY);
    expect(statementOf(db, 'C-0002', 'all').from).toBeUndefined();
    expect(statementOf(db, 'C-0011', 'recent')).toEqual({ rows: [], balance: 0 });
  });
  it('names every open invoice once, and the same total as his account', () => {
    db = working();
    const c = db.customers.find(x => x.id === 'C-0002')!,
      text = statementMessage(db, c),
      owed = custBalances(db).get('C-0002')!;
    expect(text).toContain(`المطلوب: ${money(owed)} ر.س.`);
    for (const x of dueRows(db).late.find(y => y.c.id === 'C-0002')!.invoices) expect(text.split(x.id)).toHaveLength(2);
    expect(
      dueMessage(
        db,
        dueRows(db).late.find(y => y.c.id === 'C-0002')!,
        true,
      ),
    ).toContain('OLD-7');
    // More than he owes: the rest stands to his credit, and nothing is asked of him
    send('repCollect', { repId: '', customerId: 'C-0002', method: 'cash', amount: owed + 50, memo: '' }, one);
    const after = statementMessage(db, c);
    expect(after).toContain('دفعة مقدمة 50.00 ر.س');
    expect(after).toContain('لا يوجد عليكم أي مبلغ.');
  });
  it('is a receipt with what it settled and what is left', () => {
    const id = send('repCollect', { repId: '', customerId: 'C-0002', method: 'cash', amount: 400, memo: '' }, one),
      text = receiptMessage(
        db,
        db.vouchers.find(v => v.id === id)!,
      );
    expect(text).toContain('استلمنا منكم 400.00 ر.س نقداً.');
    expect(text).toContain(`سند القبض ${id}`);
    expect(text).toContain('OLD-7: 400.00 ر.س');
    expect(text).toContain('المتبقي عليكم 750.00 ر.س.');
  });
});

describe('the office', () => {
  const FRESH = () => customer('', { name: 'بقالة الياسمين', phone: '0551234567', creditLimit: 0, termsDays: 0 });
  it('hears of an account that a rep opened, until someone has approved it', () => {
    const told = () => alerts(db).find(a => a.key === 'opened');
    expect(told()).toBeUndefined();
    const id = send('customerAdd', { ...FRESH(), id: 'C-0100' }, one);
    expect(told()).toMatchObject({ to: `/customers/${id}`, sub: 'بقالة الياسمين' });
    send('customerAdd', { ...FRESH(), id: 'C-0101', name: 'بقالة الريحان', phone: '' }, one);
    expect(told()).toMatchObject({ to: '/customers?show=new' });
    const rest = (role: string) => alerts(as(role)).some(a => a.key === 'opened');
    expect([rest('sales_manager'), rest('warehouse'), rest('purchasing')]).toEqual([true, false, false]);
    send('customerStatus', { id, status: 'active' });
    send('customerStatus', { id: 'C-0101', status: 'active' });
    expect(told()).toBeUndefined();
  });
  it('sees which accounts may be one shop', () => {
    const list = [
        customer('A', { name: 'بقالة النور', phone: '+966 55 123 4567' }),
        customer('B', { name: 'أسواق الهدى', vatNo: '300000000000003' }),
        customer('C', { name: 'تموينات', crNo: '1010' }),
        customer('D', { name: 'محل آخر', phone: '' }),
      ],
      twins = (x: object) => twinsOf(list, { name: 'جديد', ...x }).map(c => c.id);
    expect(twins({ name: 'بقاله  النور' })).toEqual(['A']);
    expect(twins({ phone: '٠٥٥١٢٣٤٥٦٧' })).toEqual(['A']);
    expect(twins({ vatNo: '300000000000003' })).toEqual(['B']);
    expect(twins({ crNo: '1010' })).toEqual(['C']);
    expect(twins({ id: 'A', name: 'بقالة النور' })).toEqual([]);
    expect(twins({ phone: '' })).toEqual([]);
  });
  it('reads the same month about a rep as he reads about himself', () => {
    db = working();
    send('repCollect', { repId: '', customerId: 'C-0002', method: 'cash', amount: 700, memo: '' }, one);
    const mine = monthPlan(seen(), '2027-01').rows.find(r => r.r.id === 'R-01')!,
      theirs = monthPlan(db, '2027-01').rows.find(r => r.r.id === 'R-01')!,
      { r: _, ...a } = mine,
      { r: __, ...b } = theirs;
    expect(a).toEqual(b);
    expect(a.sales).toBeGreaterThan(0);
    expect(custody(seen(), 'R-01')).toEqual(custody(db, 'R-01'));
    expect(nudgesFor(seen(), rep())).toEqual(nudgesFor(db, rep()));
    expect(ideasFor(seen(), 'R-01', DAY)).toEqual(ideasFor(db, 'R-01', DAY));
  });
});

describe('the bell', () => {
  const bell = (id = 'R-01') => as('rep', id).news!,
    said = (id?: string) => bell(id).map(n => `${n.title}: ${n.text}`),
    quote = (price: number, x: object = {}) => ({
      ...{ id: '', customerId: 'C-0010', repId: 'R-01', validTo: '2027-01-28', lines: [{ productId: 'P-1', qty: 12, price }] },
      ...x,
    }),
    order = (x: object = {}) => ({
      ...{
        id: '',
        customerId: 'C-0010',
        repId: '',
        deliveryDate: '2027-01-16',
        lines: [{ productId: 'P-1', qty: 2, price: 100 }],
      },
      ...x,
    }),
    desk = { role: 'sales_manager' },
    before = () => bell().length;
  it('says that a price was approved, and only that', () => {
    const n = before(),
      id = send('quoteSave', { quote: quote(80), send: false }, one);
    expect(bell()).toHaveLength(n);
    // Not yet: the manager changed something in it and has not decided
    send('quoteSave', { quote: quote(82, { id }), send: false }, desk);
    expect(bell()[0].text).toBe('عُدّل عرض السعر');
    send('quoteSave', { quote: quote(80, { id }), send: true }, desk);
    expect(bell()[0]).toMatchObject({
      ...{ kind: 'quote', tone: 'ok', title: 'عميل C-0010', to: `/my/orders/${id}`, time: `${DAY}T10:00` },
      text: 'تمت الموافقة على السعر الخاص، أرسل له العرض',
    });
    // His own next step does not take it away, and is no news to him
    send('orderSave', { order: order({ quoteId: id, lines: quote(80).lines }) }, one);
    expect(bell()).toHaveLength(n + 1);
    expect(bell()[0].text).toBe('تمت الموافقة على السعر الخاص');
    // A quote at the usual price that the office changed is no approval
    const other = send('quoteSave', { quote: quote(100), send: true }, one);
    send('quoteSave', { quote: quote(101, { id: other }), send: true }, desk);
    expect(bell()[0].text).toBe('عُدّل عرض السعر');
    send('quoteClose', { id: other, reason: 'لا يرد' }, desk);
    expect(bell()[0]).toMatchObject({ tone: 'bad', text: 'أُغلق عرض السعر: لا يرد' });
    expect(bell()).toHaveLength(n + 2);
  });
  it('follows an order through the warehouse with one line', () => {
    const n = before(),
      id = send('orderSave', { order: order() }, desk),
      keeper = { role: 'warehouse' },
      picks = [{ productId: 'P-1', batchId: db.batches[0].id, qty: 2 }];
    expect(bell()[0].text).toBe('طلب جديد: كرتونتين، التسليم السبت 16 يناير');
    send('orderStart', { id }, keeper);
    expect(bell()[0].text).toContain('طلب جديد');
    send('orderBack', { id, note: 'كرتونة تالفة' }, keeper);
    expect(bell()[0]).toMatchObject({ tone: 'warn', text: 'أرجع المستودع الطلب: كرتونة تالفة' });
    send('orderPick', { id, picks }, keeper);
    expect(bell()[0]).toMatchObject({ tone: 'ok', text: 'الطلب جاهز للتسليم، وموعده السبت 16 يناير', to: `/my/orders/${id}` });
    expect(bell()).toHaveLength(n + 1);
    // The office hands it over: the bill is a paper of its own
    send('orderPost', { id, payment: 'credit', channel: 'warehouse' });
    const [inv, was] = bell();
    expect(inv).toMatchObject({
      kind: 'sale',
      text: 'تم تسليم الطلب، والفاتورة 230.00 ر.س',
      to: `/sales/invoices/${db.invoices.at(-1)!.id}`,
    });
    expect(was.text).toBe('تم تجهيز الطلب');
  });
  it('counts the money that came in at the office, and the cash that was taken from him', () => {
    const paid = (amount: number, x: object = {}) =>
        send(
          'voucher',
          {
            ...{
              kind: 'receipt',
              date: DAY,
              partyType: 'customer',
              partyId: 'C-0002',
              partyName: 'أسواق الهدى',
              method: 'transfer',
            },
            ...{ cashAccount: ACC.bankNcb, amount, allocations: [], memo: '', ...x },
          },
          { role: 'accountant' },
        ),
      id = paid(500);
    expect(bell()[0]).toMatchObject({
      kind: 'money',
      text: 'سُجّلت دفعة 500.00 ر.س، تحويل بنكي',
      to: '/my/customers/C-0002/statement',
    });
    send('cancelVoucher', { id, reason: 'رقم خطأ' }, { role: 'finance_manager' });
    expect(bell()[0]).toMatchObject({ tone: 'bad', text: `أُلغي السند ${id}: رقم خطأ` });
    send('repCollect', { repId: '', customerId: 'C-0002', method: 'cash', amount: 300, memo: '' }, one);
    send('repSettle', { repId: 'R-01' }, { role: 'accountant' });
    expect(bell()[0]).toMatchObject({ title: 'النقد الذي معك', text: 'استُلم كاملاً: 300.00 ر.س', to: '/my/numbers' });
  });
  it('tells of customers, visits, offers and prices that others entered', () => {
    send('customerAdd', { ...customer('', { name: 'بقالة الياسمين', creditLimit: 0, termsDays: 0 }), id: 'C-0200' }, one);
    const n = before();
    send('customerStatus', { id: 'C-0200', status: 'active', creditLimit: 9000, termsDays: 30 });
    expect(said()[0]).toBe('بقالة الياسمين: الحساب معتمد، وحد الائتمان 9,000 ر.س');
    send('customerStatus', { id: 'C-0200', status: 'hold' });
    expect(bell()[0]).toMatchObject({ tone: 'bad', text: 'توقف البيع الآجل له، فيدفع عند الاستلام' });
    send('visitPlan', { repId: 'R-01', date: '2027-01-16', visits: [stop('10:00')] }, desk);
    expect(said()[0]).toBe('جدولك: خطة يوم 16 يناير 2027: زيارة');
    send('visitMove', { id: db.visits.at(-1)!.id, date: '2027-01-17', plannedTime: '11:30' }, desk);
    expect(bell()[0]).toMatchObject({ kind: 'visit', text: 'تغيّر الموعد: الأحد 17 يناير، 11:30، طلبية جديدة' });
    send('priceUpdate', { id: 'P-1', priceKey: 90, priceWholesale: 95, priceRetail: 110 }, desk);
    expect(bell()[0]).toMatchObject({ kind: 'price', text: 'سعر جديد: جملة 95.00، تجزئة 110.00' });
    send(
      'promoAdd',
      {
        id: 'PR-009',
        name: 'عشرة وواحد',
        productIds: ['P-1'],
        discPct: 5,
        from: DAY,
        to: '2027-01-31',
        target: 'الكل',
        status: 'active',
        replies: [],
      },
      desk,
    );
    expect(said()[0]).toBe('عشرة وواحد: عرض جديد حتى الأحد 31 يناير');
    expect(bell()).toHaveLength(n + 5);
  });
  it('rings for his own customers only, and the log itself stays in the office', () => {
    const n = [before(), bell('R-02').length];
    send('orderSave', { order: order({ customerId: 'C-0003', repId: 'R-02' }) }, desk);
    expect([bell().length - n[0], bell('R-02').length - n[1]]).toEqual([0, 1]);
    expect(as('rep', 'R-01').audit).toEqual([]);
    expect(as('rep').news).toEqual([]);
    expect(as('sales_manager').news).toBeUndefined();
  });
  it('forgets what is older than a week, and keeps room for everybody', () => {
    send('customerSave', { id: 'C-0010', patch: { contact: 'أبو سعد' } }, desk, '2027-01-08T09:00');
    expect(said()).toContain('عميل C-0010: عُدّلت بياناته في المكتب');
    for (let i = 0; i < 25; i++) send('orderSave', { order: order() });
    expect(said()).toContain('عميل C-0010: عُدّلت بياناته في المكتب');
    expect(bell().filter(x => x.kind === 'order')).toHaveLength(20);
    newDay('2027-01-16');
    db = { ...db };
    expect(said()).not.toContain('عميل C-0010: عُدّلت بياناته في المكتب');
  });
  it('knows what he has seen', () => {
    const item = (id: string, time: string) => ({ id, time }) as News,
      list = [item('AU-3', `${DAY}T09:00`), item('AU-2', `${DAY}T08:00`), item('AU-1', '2027-01-12T10:00')];
    expect(unreadOf(list, '')).toBe(2);
    expect(unreadOf(list, `${DAY}T08:00 AU-2`)).toBe(1);
    expect(unreadOf(list, `${DAY}T09:00 AU-3`)).toBe(0);
    // The one that he saw last was replaced by a newer line about the same paper
    expect(unreadOf(list, '2027-01-13T10:00 AU-0')).toBe(2);
    expect(unreadOf([], '')).toBe(0);
  });
});

describe('words', () => {
  it('are the same however they are written', () => {
    expect(plain('أسواقُ المُستقبَل ')).toBe(plain('اسواق المستقبل'));
    expect(plain('مكتبة على')).toBe(plain('مكتبه علي'));
    expect(plain('٥٠٠×١٢')).toBe('500 12');
    expect(finds('هدى رياض')('أسواق الهدى، الرياض')).toBe(true);
    expect(finds('هدى جدة')('أسواق الهدى، الرياض')).toBe(false);
    expect(finds('  ')('أي شيء')).toBe(true);
    expect([phoneKey('0551234567'), phoneKey('+966551234567'), phoneKey('551234567'), phoneKey('12345'), phoneKey()]).toEqual([
      ...Array(3).fill('551234567'),
      '',
      '',
    ]);
  });
});

describe('the addresses of the app', () => {
  /** What the router knows, with a name for every part that changes. */
  const routes = [...readFileSync('src/App.tsx', 'utf8').matchAll(/^ {2}\['([^']+)', P\(/gm)].map(m => m[1]),
    known = (to: string) => {
      const parts = to.split('?')[0].split('/');
      return routes.some(r => {
        const p = r.split('/');
        return p.length === parts.length && p.every((x, i) => x.startsWith(':') || x === parts[i]);
      });
    };
  it('are all there', () => {
    expect(routes.length).toBeGreaterThan(60);
    for (const g of NAV) for (const { to } of g.items ?? [{ to: g.to! }]) expect(known(to), to).toBe(true);
    // Every address that stands in the code of the app
    for (const f of ['src/components/layout/nav.ts', 'src/components/my/Frame.tsx', 'src/lib/day.ts'])
      for (const [, to] of readFileSync(f, 'utf8').matchAll(/['`](\/my\/[^'`?$]*(?:\$\{[^}]+\}[^'`?$]*)*)/g))
        expect(known(to.replace(/\/\$\{[^}]+\}/g, '/x').replace(/\$\{.*/, '')), `${f}: ${to}`).toBe(true);
  });
  it('stand under the bell of every rep of the demo', () => {
    const demo = buildDB(),
      role = demo.roles.find(r => r.id === 'rep'),
      news = demo.reps.map(r => newsOf(demo, scopeOf(demo, r.id), r.name, () => false));
    for (const x of news.flat()) expect(known(x.to) && mayOpen(role, x.to), x.to).toBe(true);
    // Everybody finds something there, of more than one kind, the newest first
    expect(Math.min(...news.map(l => new Set(l.map(x => x.kind)).size))).toBeGreaterThan(2);
    for (const l of news)
      expect(l.map(x => x.time)).toEqual(
        l
          .map(x => x.time)
          .sort()
          .reverse(),
      );
  });
  it('take over from the pages of the office on a phone', () => {
    const cases: [string, string, string | undefined][] = [
      ['/', '', '/my'],
      ['/distribution/visits', '?tab=follow', '/my'],
      ['/distribution/plan', '?tab=targets', '/my/numbers'],
      ['/sales/orders', '', '/my/orders'],
      ['/sales/orders', '?new=1', '/my/order'],
      ['/sales/orders', '?new=quote', '/my/order?kind=quote'],
      ['/sales/orders/SO-2027-0001', '', '/my/orders/SO-2027-0001'],
      ['/sales/quotes/QT-2027-0001', '', '/my/orders/QT-2027-0001'],
      ['/customers', '', '/my/customers'],
      ['/customers', '?new=1', '/my/new'],
      ['/customers/C-0002', '', '/my/customers/C-0002'],
      ['/customers/C-0002', '?tab=visits', undefined],
      ['/customers/leads', '?id=LD-001', '/my/leads/LD-001'],
      ['/customers/leads', '', '/my/customers?show=leads'],
      ['/customers/collection', '?tab=late', '/my/customers?show=late'],
      ['/customers/branches', '', undefined],
      ['/sales/invoices', '', undefined],
      ['/my', '', undefined],
    ];
    for (const [path, search, to] of cases) {
      expect(inApp(path, search), path + search).toBe(to);
      if (to) expect(known(to), to).toBe(true);
    }
  });
});
