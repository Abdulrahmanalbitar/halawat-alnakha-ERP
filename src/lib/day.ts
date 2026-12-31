import type { DB, Rep, Visit, VisitGoal } from '../data/types';
import { ACC } from '../data/engine';
import { arCustomers, arDays, arVisits } from './ar';
import { placeOf, realCustomers } from './customers';
import { TODAY, addDays, diffDays, fmtDateShort, relDays, timeNow, weekday } from './dates';
import { money0 } from './format';
import { pad, sumBy } from './num';
import { dueRows, followUps, isOpenLead, lastContacts, partyOf, perf, type DueRow } from './plan';
import { ROAD, bestOrder, km, type GeoPt } from './route';
import { fillOf, isOpen as orderOpen, quoteState, totalsOf } from './salesOrders';
import { customerMap, memo, partyLedger, repCash } from './selectors';

/**
 * The day of a rep on the road: whom he sees and in which order, what the day has brought, and whom he should see next. Everything is
 * read from the visits, orders and receipts, so his phone and the office always say the same.
 */

// ---------- places ----------
/** `exact`: the place itself. Otherwise only the district is known, and no distance is told from it. */
export interface Point extends GeoPt {
  exact: boolean;
}
type With = Pick<Visit, 'customerId' | 'leadId' | 'branchId'>;
/** Where a visit goes to. In a company's books a customer's place is known from the day a rep stood there and saved it. */
export function pointOf(db: DB, v: With): Point | undefined {
  const c = customerMap(db).get(v.customerId),
    other = db.branches.find(b => b.id === v.branchId) ?? db.leads.find(l => l.id === v.leadId);
  // A branch and a lead have no place of their own
  if (other && (other.city !== c?.city || other.district !== c.district))
    return { ...placeOf(db, other.city, other.district), exact: false };
  return c && { lat: c.lat, lon: c.lon, exact: !!c.pinned || db.mode === 'demo' };
}
/** Kilometres between the place where he pressed "arrived" and the door that was saved, when the phone cannot be that wrong. */
export function offBy(db: DB, v: Visit) {
  const c = customerMap(db).get(v.customerId);
  if (!v.spot || !c?.pinned || v.branchId || v.leadId) return;
  const way = km(v.spot, c) / ROAD;
  return way > 0.3 + v.spot.m / 1000 ? way : undefined;
}
const open = (v: Visit) => v.status === 'planned' || v.status === 'next';
const at = (v: Visit) => v.arrived ?? v.checkIn ?? v.plannedTime;
/** Where he is, as far as his work today tells it: his phone says it only when he presses a button. */
export function whereIs(db: DB, rep: Rep): GeoPt | undefined {
  const last = db.visits
    .filter(v => v.repId === rep.id && v.date === TODAY && (v.arrived || v.status === 'done'))
    .sort((a, b) => at(a).localeCompare(at(b)))
    .at(-1);
  const place = last && (last.spot ?? pointOf(db, last));
  if (place && (!('exact' in place) || place.exact)) return { lat: place.lat, lon: place.lon };
  return db.mode === 'demo' ? { lat: rep.lat, lon: rep.lon } : undefined;
}

// ---------- the visits of a day ----------
export interface Leg {
  v: Visit;
  /** Kilometres by road from the one before, or from where he is. */
  km?: number;
}
export interface Day {
  /** He came in and has not written down how it went. */
  here?: Visit;
  /** Still to come, in their order. */
  open: Leg[];
  /** What is over, in the order in which it happened. */
  over: Visit[];
  all: number;
}
export const dayOf = (db: DB, rep: Rep, date = TODAY): Day =>
  memo(db, `day-${rep.id}-${date}`, () => {
    const all = db.visits.filter(v => v.repId === rep.id && v.date === date),
      over = all.filter(v => !open(v)).sort((a, b) => at(a).localeCompare(at(b))),
      inside = (v: Visit) => date === TODAY && !!v.arrived,
      // The one he came to last is where he is
      left = all
        .filter(open)
        .sort(
          (a, b) =>
            Number(inside(b)) - Number(inside(a)) ||
            (inside(a) && b.arrived!.localeCompare(a.arrived!)) ||
            Number(b.status === 'next') - Number(a.status === 'next') ||
            a.plannedTime.localeCompare(b.plannedTime),
        ),
      here = left[0] && inside(left[0]) ? left.shift() : undefined;
    let from: GeoPt | undefined = date === TODAY ? whereIs(db, rep) : undefined;
    const legs = left.map((v): Leg => {
      const to = v.kind === 'visit' || v.kind === 'meeting' ? pointOf(db, v) : undefined,
        way = from && to?.exact ? km(from, to) : undefined;
      if (to) from = to.exact ? to : undefined;
      return { v, km: way };
    });
    return { here, open: legs, over, all: all.length };
  });
/** Visits of the last two weeks that nobody closed: neither done nor called off. */
export const missedOf = (db: DB, repId: string) =>
  memo(db, `missed-${repId}`, () =>
    db.visits
      .filter(v => v.repId === repId && open(v) && v.date < TODAY && v.date >= addDays(TODAY, -14))
      .sort((a, b) => b.date.localeCompare(a.date) || a.plannedTime.localeCompare(b.plannedTime)),
  );

// ---------- what a day has brought ----------
export interface DayFigures {
  orders: number;
  /** What the customers ordered, VAT included. */
  ordered: number;
  /** Sales by invoice, net of VAT, as the target counts them. */
  sales: number;
  collected: number;
}
export const dayFigures = (db: DB, repId: string, date = TODAY): DayFigures =>
  memo(db, `dayfig-${repId}-${date}`, () => {
    const orders = db.orders.filter(o => o.repId === repId && o.date === date && o.status !== 'cancelled' && !o.restOf),
      p = perf(db, date, date).get(repId);
    return {
      orders: orders.length,
      ordered: sumBy(orders, o => totalsOf(o.lines).total),
      sales: p?.sales ?? 0,
      collected: p?.collected ?? 0,
    };
  });
/** What was written down for this customer on the day of a visit, by the rep who was there. */
export function doneAt(db: DB, v: Visit) {
  const same = (x: { date: string; repId?: string }) => x.date === v.date && x.repId === v.repId,
    party = (x: { customerId?: string; leadId?: string }) => (v.leadId ? x.leadId === v.leadId : x.customerId === v.customerId);
  return {
    orders: v.customerId
      ? db.orders.filter(o => o.id === v.orderId || (same(o) && o.customerId === v.customerId && o.status !== 'cancelled'))
      : [],
    quotes: db.quotes.filter(q => same(q) && party(q)),
    receipts: v.customerId
      ? db.vouchers.filter(x => x.kind === 'receipt' && x.status === 'posted' && x.partyId === v.customerId && same(x))
      : [],
  };
}
/** The cash a rep holds, and the day of its oldest part. What he handed over is taken from what he had received first. */
export const custody = (db: DB, repId: string) =>
  memo(db, `custody-${repId}`, (): { sum: number; since?: string } => {
    const sum = repCash(db).get(repId) ?? 0;
    if (sum < 0.01) return { sum: 0 };
    const taken = partyLedger(db, repId, [ACC.repCash]).filter(r => r.debit);
    let left = sum,
      i = taken.length;
    while (i > 0 && left > 0.01) left -= taken[--i].debit;
    return { sum, since: taken[i]?.date };
  });

// ---------- whom to see ----------
/** Minutes for one visit with the way to it. */
const STEP = 40,
  START = 9 * 60,
  END = 21 * 60 + 40;
/** Visits that a rep should make in a day, from the number his week asks for. */
export const dayLoad = (rep: Rep) => Math.max(1, Math.round((rep.weeklyVisits || 60) / 6));
const clock = (min: number) => `${pad(Math.floor(min / 60), 2)}:${pad(min % 60, 2)}`,
  minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Times for `n` more visits on a day, after the ones that are planned for it already. */
export function timesFor(db: DB, repId: string, date: string, n: number) {
  const last = db.visits
    .filter(v => v.repId === repId && v.date === date && open(v))
    .map(v => v.plannedTime)
    .sort()
    .at(-1);
  let from = last ? minutes(last) + STEP : START;
  if (date === TODAY) from = Math.max(from, Math.ceil((minutes(timeNow()) + 5) / 10) * 10);
  return Array.from({ length: n }, (_, i) => clock(Math.min(END, from + i * STEP)));
}

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'plum' | 'gold';
export interface Idea {
  /** The customer or the lead. */
  id: string;
  customerId: string;
  leadId?: string;
  branchId?: string;
  goal: VisitGoal;
  /** The strongest reason first. */
  why: { text: string; tone: Tone }[];
}
const owes = (x: DueRow) => `${money0(x.total)} ر.س`;
/**
 * Whom a rep should see on a day, the most pressing first, and why: what was promised, what is owed, a shelf that is empty, the
 * customer's usual day, and those whom nobody has seen for two weeks. Whoever has a visit in the days around it is left out.
 */
export const ideasFor = (db: DB, repId: string, date: string): Idea[] =>
  memo(db, `ideas-${repId}-${date}`, () => {
    const found = new Map<string, Idea & { rank: number }>(),
      last = lastContacts(db),
      busy = new Set(db.visits.filter(v => open(v) && v.date >= TODAY && v.date <= addDays(date, 6)).map(partyOf)),
      add = (who: Omit<Idea, 'id' | 'why'>, rank: number, text: string, tone: Tone) => {
        const id = who.leadId ?? who.customerId,
          x = found.get(id);
        if (busy.has(id)) return;
        if (!x) return void found.set(id, { ...who, id, why: [{ text, tone }], rank });
        if (rank > x.rank) {
          Object.assign(x, { goal: who.goal, branchId: who.branchId ?? x.branchId, rank });
          x.why.unshift({ text, tone });
        } else x.why.push({ text, tone });
      };
    const mine = new Map(
      realCustomers(db)
        .filter(c => c.repId === repId)
        .map(c => [c.id, c]),
    );
    for (const v of followUps(db)) {
      if (
        v.nextDate! > date ||
        (v.leadId ? !db.leads.some(l => l.id === v.leadId && l.repId === repId) : !mine.has(v.customerId))
      )
        continue;
      const n = diffDays(v.nextDate!, date),
        lead = v.leadId && db.leads.find(l => l.id === v.leadId);
      // A lead that was won or lost meanwhile needs no visit for the old promise
      if (lead && !isOpenLead(lead)) continue;
      add(
        { customerId: v.customerId, leadId: v.leadId, branchId: v.branchId, goal: v.goal },
        n < 0 ? 100 : 95,
        `${v.action || 'متابعة'}${n < 0 ? ` (موعدها ${fmtDateShort(v.nextDate)})` : ''}`,
        n < 0 ? 'bad' : 'gold',
      );
    }
    const { late, soon } = dueRows(db);
    for (const x of late)
      if (mine.has(x.c.id))
        add(
          { customerId: x.c.id, goal: 'collect' },
          80 + Math.min(14, -x.days / 7),
          `متأخر ${owes(x)} منذ ${arDays(-x.days)}`,
          'bad',
        );
    // The next step with a lead stands on his last visit too, and that one was counted above
    for (const l of db.leads)
      if (l.repId === repId && isOpenLead(l) && l.nextDate && l.nextDate <= date && !found.has(l.id))
        add({ customerId: '', leadId: l.id, goal: 'open' }, 78, l.action || 'متابعة عميل محتمل', 'gold');
    for (const b of db.branches)
      if (mine.has(b.customerId) && (b.shelf === 'missing' || b.shelf === 'refill'))
        add(
          { customerId: b.customerId, branchId: b.id, goal: 'display' },
          b.shelf === 'missing' ? 62 : 52,
          `${b.shelf === 'missing' ? 'أصناف نافدة' : 'رف يحتاج تعبئة'} في ${b.name}`,
          b.shelf === 'missing' ? 'bad' : 'warn',
        );
    for (const x of soon)
      if (mine.has(x.c.id)) add({ customerId: x.c.id, goal: 'collect' }, 48, `يستحق عليه ${owes(x)} ${relDays(x.days)}`, 'info');
    for (const c of mine.values()) {
      const seen = last.get(c.id)?.date,
        ago = seen ? diffDays(date, seen) : undefined;
      if (c.visitDays.includes(weekday(date)) && (ago === undefined || ago > 2))
        add({ customerId: c.id, goal: 'order' }, 40, 'يومه المعتاد', 'plum');
      if (ago === undefined) add({ customerId: c.id, goal: 'activate' }, 34, 'لم يُزر من قبل', 'info');
      else if (ago > 14)
        add({ customerId: c.id, goal: 'activate' }, 30 + Math.min(8, ago / 14), `آخر تواصل قبل ${arDays(ago)}`, 'warn');
    }
    return [...found.values()].sort((a, b) => b.rank - a.rank || b.why.length - a.why.length);
  });
/** The shortest way through what was chosen, from where he is or from the first of them. */
export function inOrder(db: DB, rep: Rep, date: string, ideas: Idea[]): Idea[] {
  const stops = ideas.flatMap(x => {
      const p = pointOf(db, x);
      return p ? [{ ...p, x }] : [];
    }),
    lost = ideas.filter(x => !stops.some(s => s.x === x)),
    from = (date === TODAY && whereIs(db, rep)) || stops[0];
  return from ? [...bestOrder(from, stops).map(s => s.x), ...lost] : ideas;
}

// ---------- what needs a look ----------
export interface Nudge {
  key: string;
  tone: 'bad' | 'warn' | 'info' | 'ok';
  text: string;
  sub?: string;
  to: string;
}
/** What a rep has to know before he drives off, the most pressing first. */
export const nudgesFor = (db: DB, rep: Rep): Nudge[] =>
  memo(db, `nudges-${rep.id}`, () => {
    const out: Nudge[] = [],
      cm = customerMap(db),
      name = (id: string) => cm.get(id)?.name ?? '';
    for (const o of db.orders.filter(x => orderOpen(x) && x.repId === rep.id)) {
      const last = o.steps?.at(-1);
      if (o.status === 'new' && last?.what === 'back')
        out.push({
          key: o.id,
          tone: 'bad',
          text: `المستودع أرجع طلب ${name(o.customerId)}`,
          sub: last.note,
          to: `/my/orders/${o.id}`,
        });
      else if (fillOf(db, o)?.state === 'stopped')
        out.push({
          key: o.id,
          tone: 'bad',
          text: `طلب ${name(o.customerId)} فيه دفعة موقوفة`,
          sub: 'لا يخرج قبل أن يبدّلها المستودع',
          to: `/my/orders/${o.id}`,
        });
    }
    const missed = missedOf(db, rep.id);
    if (missed.length)
      out.push({
        key: 'missed',
        tone: 'warn',
        text: `${arVisits(missed.length)} بلا نتيجة من أيام سابقة`,
        sub: 'سجّل نتيجتها أو انقلها إلى يوم آخر',
        to: '/my?missed=1',
      });
    const late = dueRows(db).late.filter(x => x.c.repId === rep.id);
    if (late.length)
      out.push({
        key: 'late',
        tone: 'bad',
        text: `${arCustomers(late.length)} ${late.length > 1 ? 'عليهم' : 'عليه'} مبالغ متأخرة`,
        sub: `${money0(sumBy(late, x => x.total))} ر.س`,
        to: '/my/customers?show=late',
      });
    const cash = custody(db, rep.id),
      days = cash.since ? diffDays(TODAY, cash.since) : 0;
    if (days >= 2)
      out.push({
        key: 'cash',
        tone: 'warn',
        text: `معك ${money0(cash.sum)} ر.س نقداً`,
        sub: `أقدمها منذ ${arDays(days)}، سلّمها للصندوق`,
        to: '/my/numbers',
      });
    for (const q of db.quotes) {
      const n = diffDays(q.validTo, TODAY);
      if (q.repId !== rep.id || quoteState(db, q) !== 'sent' || n > 2) continue;
      out.push({
        key: q.id,
        tone: 'info',
        text: `عرض سعر ${name(q.customerId) || db.leads.find(l => l.id === q.leadId)?.name || ''} ينتهي ${relDays(n)}`,
        sub: 'اسأل العميل عن رده',
        to: `/my/orders/${q.id}`,
      });
    }
    const rank = { bad: 0, warn: 1, info: 2, ok: 3 };
    return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
  });
