import { normalizeDigits } from './num';

/** The same word however people write it: with or without a hamza, the two points, vowel marks, or signs between the words. */
export const plain = (s: string) =>
  normalizeDigits(s)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** A search: every word that was typed has to stand somewhere in the text. */
export const finds = (q: string) => {
  const words = plain(q).split(' ').filter(Boolean);
  return (text: string) => {
    const t = plain(text);
    return words.every(w => t.includes(w));
  };
};
/** The last nine digits of a phone are the same however it was written: with a zero in front, with 966, or with neither. */
export const phoneKey = (phone?: string) => {
  const d = normalizeDigits(phone ?? '').replace(/\D/g, '');
  return d.length < 9 ? '' : d.slice(-9);
};
