import type { DB } from '../../data/types';
import { mayOpen, mayTry, roleOf, sees } from '../access';
import { realCustomers } from '../customers';
import { REPORTS } from '../reports';
import { quoteState, waiting } from '../salesOrders';
import { setupSteps } from '../setup';
import { missingPapers } from '../shipments';
import { FIELD_RULES as F } from './field';
import { GUIDE_RULES as G } from './guide';
import { NO, find, norm, stem, wordsOf, type Answer, type Question, type Rule } from './kit';
import { MONEY_RULES as M } from './money';
import { ORDER_RULES as O } from './orders';
import { PAPER_RULES, PARTY_RULES as P, sampleReceipt } from './records';
import { SHIP_RULES as T } from './ships';
import { STOCK_RULES as S } from './stock';

export type { Answer } from './kit';

/** Figures and lists that an answer is made of. */
type Part = Parameters<typeof sees>[1];
/**
 * The first rule that answers wins, so the narrow questions come before the wide ones. Whoever may not see what an answer is made of
 * is told so.
 */
const RULES: [rule: Rule, ...parts: Part[]][] = [
  [G.how],
  [O.write],
  [O.theOrder, 'orders'],
  [O.theQuote, 'quotes'],
  [O.pick, 'orders'],
  [G.setup],
  ...PAPER_RULES.map((r): [Rule] => [r]),
  [T.load, 'shipments'],
  [T.papers, 'shipments'],
  [T.cost, 'cost'],
  [T.where, 'shipments'],
  [G.report],
  [O.quotes, 'quotes'],
  [O.orders, 'orders'],
  [F.city, 'money'],
  [F.commissions, 'commissions', 'money'],
  [F.visits, 'visits'],
  [P.product, 'batches'],
  [P.customer, 'money'],
  [P.lead, 'leads'],
  [G.papers, 'compliance'],
  [S.undated, 'pendingStock'],
  [S.expiry, 'batches'],
  [F.tasks, 'tasks'],
  [F.plan, 'money'],
  [F.reps, 'money'],
  [F.branches, 'branches'],
  [S.offers, 'promotions'],
  [F.leads, 'leads'],
  [S.slow, 'batches', 'invoices'],
  [F.base, 'money'],
  [M.cheques, 'money'],
  [M.collected, 'money'],
  [M.overdue, 'money'],
  [M.cash, 'accounts'],
  [S.low, 'batches'],
  [M.supplierDues, 'cost'],
  [M.payroll, 'payroll'],
  [M.vat, 'accounts'],
  [G.today],
  [M.best, 'money'],
  [M.sales, 'money'],
  [S.total, 'batches'],
];

/** Asks for a reason, an opinion or advice, so a rule that reads out one figure would miss the point. */
export const isOpenEnded = (question: string) =>
  /(^|\s)(ليش|ليه|لماذا|كيف (ا|ن|ممكن|بدي|لازم)|رايك|اقترح|انصح|نصيح|(اعطيني|اعمل|بدي|اكتب)\S* خطه|\S*خطه ل|حلل|قارن|اشرح|اركز|شو (بتنصح|رايك|لازم(?! [ان]عمل اليوم)))/.test(
    norm(question),
  );

/** What the person asks about, picked out of the words once for all rules. */
function read(db: DB, question: string): Question {
  const q = norm(question),
    words = wordsOf(q),
    codes = new Set(words);
  return {
    db,
    q,
    amount: Number((q.match(/\d[\d\s]*(?:\.\d+)?/)?.[0] ?? '').replace(/\s/g, '')) || 0,
    cust: find(q, realCustomers(db)),
    prod: find(q, db.products) ?? db.products.find(p => p.id && codes.has(p.id.toLowerCase())),
    supp: find(q, db.suppliers),
    rep: find(q, db.reps),
    lead: find(q, db.leads),
    has: (...parts) => parts.some(p => q.includes(p)),
    word: (...list) => words.some(w => list.includes(w) || list.includes(stem(w))),
    may: op => mayTry(roleOf(db), op),
  };
}

const dash = (x: string | number) => typeof x === 'string' && x.startsWith('—');
/** Leaves out the buttons that lead nowhere for this person, and the figures that their books do not hold. */
function trim(db: DB, a: Answer): Answer {
  const role = roleOf(db);
  if (role?.id === 'admin') return a;
  const report = (to: string) => REPORTS.find(r => to === `/reports?r=${r.id}`)?.op,
    shown = a.table?.head.map((_, i) => !a.table!.rows.length || !a.table!.rows.every(r => dash(r[i])));
  return {
    ...a,
    kpis: a.kpis?.filter(k => !dash(k.v)),
    table: a.table && {
      head: a.table.head.filter((_, i) => shown![i]),
      rows: a.table.rows.map(r => r.filter((_, i) => shown![i])),
    },
    links: a.links?.filter(l => mayOpen(role, l.to) && [l.op, report(l.to)].every(op => !op || mayTry(role, op))),
  };
}

/**
 * Local question answering over live ERP data with simple rules. It never invents numbers: each answer is computed from the store.
 * When the server is ready, the same tools (balances, expiry, shipments...) are exposed to Claude and this file becomes the fallback.
 */
export function ask(db: DB, question: string): Answer {
  const x = read(db, question);
  for (const [rule, ...parts] of RULES) {
    const a = rule(x);
    if (a) return parts.every(p => sees(db, p)) ? trim(db, a) : NO;
  }
  return { unknown: true, text: `ما قدرت أفهم السؤال. جرّب واحداً من هذه: ${quickQuestions(db).slice(0, 5).join(' ')}` };
}

/** Questions worth offering, given what the books hold: a company on its first day has no truck to ask about. */
export function quickQuestions(db: DB): string[] {
  const may = (op: string) => mayTry(roleOf(db), op),
    live = db.shipments.some(s => s.status !== 'delivered'),
    sold = db.invoices.length,
    money = sees(db, 'money'),
    receipt = sampleReceipt(db);
  return [
    [db.mode === 'company' && setupSteps(db).some(s => !s.done), 'شو باقي لنبدأ الشغل؟'],
    [true, 'شو لازم أعمل اليوم؟'],
    [money && db.reps.length, 'كم وصلنا من هدف الشهر؟'],
    [waiting(db).length, 'شو الطلبات المطلوب تجهيزها؟'],
    [live, 'وين الشاحنة الآن؟'],
    [live, 'شو حمولة الشاحنة وصلاحيتها؟'],
    [db.shipments.some(s => missingPapers(s).length), 'شو المستندات الناقصة للشحنات؟'],
    [db.batches.length, 'شو رح تنتهي صلاحيته قريباً؟'],
    [db.pendingStock?.length, 'شو الأصناف بدون تاريخ صلاحية؟'],
    [money && sold, 'مين متأخر بالدفع؟'],
    [money && sold, 'كم بعنا هذا الأسبوع؟'],
    [db.visits.length, 'مين لازم نزوره اليوم؟'],
    [db.batches.length, 'شو الأصناف الناقصة؟'],
    [db.batches.length && sold, 'شو الأصناف الراكدة؟'],
    [db.leads.length, 'شو وضع العملاء المحتملين؟'],
    [db.quotes.some(q => quoteState(db, q) === 'sent'), 'شو وضع عروض الأسعار؟'],
    [sees(db, 'commissions') && money && db.reps.length && sold, 'كم عمولات المناديب؟'],
    [sees(db, 'cost') && db.shipments.some(s => s.costs.length), 'كم تكلف الكرتونة الواصلة؟'],
    [sees(db, 'accounts'), 'كم السيولة؟'],
    [receipt, receipt],
    [db.compliance.length, 'أي وثائق لازم تتجدد؟'],
    [db.mode === 'company' && may('purchasing.create|sales.approve'), 'كيف أضيف صنف؟'],
  ].flatMap(([on, text]) => (on ? [String(text)] : []));
}
export { sampleReceipt } from './records';
