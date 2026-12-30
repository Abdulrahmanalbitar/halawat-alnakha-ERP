import type { DB } from '../../data/types';
import { realCustomers } from '../customers';
import { setupSteps } from '../setup';
import { missingPapers } from '../shipments';
import { FIELD_RULES as F } from './field';
import { GUIDE_RULES as G } from './guide';
import { find, norm, stem, wordsOf, type Answer, type Question, type Rule } from './kit';
import { MONEY_RULES as M } from './money';
import { PAPER_RULES, PARTY_RULES, sampleReceipt } from './records';
import { SHIP_RULES } from './ships';
import { STOCK_RULES as S } from './stock';

export type { Answer } from './kit';

/** The first rule that answers wins, so the narrow questions come before the wide ones. */
const RULES: Rule[] = [
  G.how,
  G.setup,
  ...PAPER_RULES,
  ...SHIP_RULES,
  G.report,
  F.city,
  F.commissions,
  F.visits,
  ...PARTY_RULES,
  G.papers,
  S.undated,
  S.expiry,
  F.tasks,
  F.plan,
  F.reps,
  F.branches,
  S.offers,
  F.leads,
  S.slow,
  F.base,
  M.cheques,
  M.collected,
  M.overdue,
  M.cash,
  S.low,
  M.supplierDues,
  M.payroll,
  M.vat,
  G.today,
  M.best,
  M.sales,
  S.total,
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
  };
}

/**
 * Local question answering over live ERP data with simple rules. It never invents numbers: each answer is computed from the store.
 * When the server is ready, the same tools (balances, expiry, shipments...) are exposed to Claude and this file becomes the fallback.
 */
export function ask(db: DB, question: string): Answer {
  const x = read(db, question);
  for (const rule of RULES) {
    const a = rule(x);
    if (a) return a;
  }
  const sample = sampleReceipt(db);
  return {
    unknown: true,
    text: `ما قدرت أفهم السؤال. جرّب واحداً من هذه: شو لازم أعمل اليوم؟ كم وصلنا من هدف الشهر؟ ما الذي تنتهي صلاحيته قريباً؟ من متأخر بالدفع؟ كيف أضيف صنف؟${sample ? ` أو اكتب: ${sample}.` : ''}`,
  };
}

/** Questions worth offering, given what the books hold: a company on its first day has no truck to ask about. */
export const quickQuestions = (db: DB): string[] =>
  [
    [db.mode === 'company' && setupSteps(db).some(s => !s.done), 'شو باقي لنبدأ الشغل؟'],
    [true, 'شو لازم أعمل اليوم؟'],
    [db.reps.length, 'كم وصلنا من هدف الشهر؟'],
    [db.shipments.some(s => s.status !== 'delivered'), 'وين الشاحنة الآن؟'],
    [db.shipments.some(s => s.status !== 'delivered'), 'شو حمولة الشاحنة وصلاحيتها؟'],
    [db.shipments.some(s => missingPapers(s).length), 'شو المستندات الناقصة للشحنات؟'],
    [db.batches.length, 'شو رح تنتهي صلاحيته قريباً؟'],
    [db.pendingStock?.length, 'شو الأصناف بدون تاريخ صلاحية؟'],
    [db.invoices.length, 'مين متأخر بالدفع؟'],
    [db.invoices.length, 'كم بعنا هذا الأسبوع؟'],
    [db.visits.length, 'مين لازم نزوره اليوم؟'],
    [db.batches.length, 'شو الأصناف الناقصة؟'],
    [db.invoices.length, 'شو الأصناف الراكدة؟'],
    [db.leads.length, 'شو وضع العملاء المحتملين؟'],
    [db.reps.length && db.invoices.length, 'كم عمولات المناديب؟'],
    [db.shipments.some(s => s.costs.length), 'كم تكلف الكرتونة الواصلة؟'],
    [true, 'كم السيولة؟'],
    [sampleReceipt(db), sampleReceipt(db)],
    [db.compliance.length, 'أي وثائق لازم تتجدد؟'],
    [db.mode === 'company', 'كيف أضيف صنف؟'],
  ].flatMap(([on, text]) => (on ? [String(text)] : []));
export { sampleReceipt } from './records';
