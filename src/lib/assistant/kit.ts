import type { Customer, DB, Lead, Product, Rep, Supplier } from '../../data/types';

export interface Answer {
  text: string;
  kpis?: { l: string; v: string }[];
  table?: { head: string[]; rows: (string | number)[][] };
  /** `op` is what the button is for, where opening its page is not enough. */
  links?: { label: string; to: string; primary?: boolean; op?: string }[];
  /** The rules found no matching question. */
  unknown?: boolean;
  /** Shows where to do a thing, so there is nothing for Claude to add. */
  guide?: boolean;
  /** The question is about something outside this person's work. */
  denied?: boolean;
}
/** Said instead of the answer, because «there is none» would be wrong. */
export const NO: Answer = {
  denied: true,
  guide: true,
  text: 'هذا خارج صلاحياتك في النظام. إذا كنت تحتاجه في عملك فاطلبه من مدير النظام.',
};
export interface Question {
  db: DB;
  /** The question with the spelling variants of Arabic made equal. */
  q: string;
  /** The first number in it, such as the amount of a voucher. */
  amount: number;
  cust?: Customer;
  prod?: Product;
  supp?: Supplier;
  rep?: Rep;
  lead?: Lead;
  /** Any of these pieces of text is in the question. */
  has: (...parts: string[]) => boolean;
  /** Any of these is a word of its own, with or without «ال» and the like in front. */
  word: (...words: string[]) => boolean;
  /** Whether the person who asks may do such a thing, or see such a figure. */
  may: (op: string | string[]) => boolean;
}
/** Answers one kind of question, or nothing when the question is about something else. */
export type Rule = (x: Question) => Answer | undefined;

export const norm = (s: string) =>
  s
    .replace(/[\u064B-\u0652]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[؟?،,.!«»"]/g, ' ')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase();
export const wordsOf = (q: string) => q.split(/\s+/).filter(Boolean);
/** «والعروض» and «بالعروض» are the word «عروض» too. */
export const stem = (w: string) => w.replace(/^[وف]?(?:بال|لل|كال|ال|ب|ل)(?=..)/, '');

const COMMON =
  /^(مصنع|معمل|شركه|مصانع|مكتب|مؤسسه|اسواق|بقاله|تموينات|هايبر|مقصف|مدارس|محطه|صيدليه|معرض|مجموعه|تجاريه|التجاريه|للتجاره|المحدوده)$/;
/** Best entity whose distinctive words all appear in the question. */
export function find<T extends { name: string }>(q: string, list: readonly T[]): T | undefined {
  let best: T | undefined,
    score = 0;
  const words = wordsOf(q);
  for (const x of list) {
    const w = norm(x.name)
      .split(/[\s\-()]+/)
      .filter(k => (k.length > 2 || /^\d+$/.test(k)) && !COMMON.test(k));
    if (!w.length) continue;
    const hit = w.filter(k =>
        words.some(
          z => z === k || z === k.replace(/^ال/, '') || (z.length > k.length && z.length - k.length <= 2 && z.endsWith(k)),
        ),
      ).length,
      full = q.includes(norm(x.name)) ? 5 : 0,
      s = hit === w.length ? hit + full : hit >= 2 ? hit - 0.5 : 0;
    if (s > score) {
      score = s;
      best = x;
    }
  }
  return best;
}
/** A voucher form with the party and the amount filled in. */
export const voucher = (kind: 'receipt' | 'payment', party?: string, amount = 0) =>
  `/finance/vouchers/new?kind=${kind}${party ? `&party=${party}` : ''}${amount ? `&amt=${amount}` : ''}`;
