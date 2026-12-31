import bidiFactory from 'bidi-js';
import { newDocument, type PDFDocument, type Struct, type StructOptions } from './pdfkit';

/** The two weights of the system's typeface, and what its colours look like on every screen. */
export interface Materials {
  regular: Uint8Array;
  bold: Uint8Array;
  colours: Uint8Array;
}
/** Pieces of text with one look. */
export interface Words {
  text: string;
  size?: number;
  bold?: boolean;
  color?: string;
  /** English under an Arabic line. */
  ltr?: boolean;
}
export type Side = 'right' | 'left' | 'center';

const bidi = bidiFactory(),
  ARABIC = /\p{Script=Arabic}/u,
  /** Signs that only say which way a text runs. */
  SIGNS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/,
  /** The one sign of Unicode for letters that the typeface draws as one, such as lam with alef. */
  JOINED = new Map<string, number>();
for (let c = 0xfefc; c >= 0xfb50; c--) {
  const letters = String.fromCodePoint(c).normalize('NFKC');
  if (letters.length > 1) JOINED.set(letters, c);
}

/**
 * A line in the order in which it is drawn, from the left to the right. Each piece runs in one direction, and the typeface joins the
 * letters of a piece itself. This is the last rule of the Unicode bidirectional algorithm.
 */
export function drawn(line: string, ltr = false): string[] {
  const { levels } = bidi.getEmbeddingLevels(line, ltr ? 'ltr' : 'rtl'),
    turned = bidi.getMirroredCharactersMap(line, levels),
    runs: { text: string; level: number }[] = [];
  for (let i = 0; i < line.length; i++) {
    if (SIGNS.test(line[i])) continue;
    const c = turned.get(i) ?? line[i],
      last = runs.at(-1);
    if (last?.level === levels[i]) last.text += c;
    else runs.push({ text: c, level: levels[i] });
  }
  for (let level = Math.max(0, ...runs.map(r => r.level)); level > 0; level--)
    for (let i = 0; i < runs.length; i++) {
      let j = i;
      while (j < runs.length && runs[j].level >= level) j++;
      if (j > i) runs.splice(i, j - i, ...runs.slice(i, j).reverse());
      i = j;
    }
  return runs.map(({ text, level }) => (level % 2 && !ARABIC.test(text) ? [...text].reverse().join('') : text));
}

/** An A4 page that is filled from the top, with Arabic on it. What it draws is text and lines, never a picture of them. */
export class Sheet {
  static readonly MARGIN = 34;
  readonly doc: PDFDocument;
  readonly right: number;
  readonly left = Sheet.MARGIN;
  /** Where the page ends for the text. Under it stands the foot. */
  readonly bottom: number;
  /** How far down the page is filled. */
  y = Sheet.MARGIN;
  /** Draws again at the top of a page that follows, such as the heads of a table. */
  private again?: () => void;
  private at: Struct;
  private readonly file: Promise<Uint8Array>;

  constructor(m: Materials, about: { title: string; author: string; made: Date }) {
    const { title, author, made } = about,
      doc = newDocument({
        size: 'A4',
        margin: 0,
        font: m.regular,
        pdfVersion: '1.7',
        subset: 'PDF/A-3a',
        tagged: true,
        lang: 'ar-SA',
        displayTitle: true,
        bufferPages: true,
        info: { Title: title, Author: author, Creator: 'Halawat Alnakha ERP', CreationDate: made, ModDate: made },
      });
    // The library looks for this profile on a disk, and a browser has none
    doc._addColorOutputIntent = () => {
      const profile = doc.ref({ N: 3 });
      profile.end(m.colours);
      const intent = doc.ref({
        Type: 'OutputIntent',
        S: 'GTS_PDFA1',
        Info: new String('sRGB'),
        OutputConditionIdentifier: new String('sRGB'),
        DestOutputProfile: profile,
      });
      intent.end();
      doc._root.data.OutputIntents = [intent];
    };
    this.file = new Promise((done, failed) => {
      const parts: Uint8Array[] = [];
      doc.on('data', x => parts.push(x));
      doc.on('error', failed);
      doc.on('end', () => {
        const all = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
        let n = 0;
        for (const x of parts) {
          all.set(x, n);
          n += x.length;
        }
        done(all);
      });
    });
    doc.registerFont('regular', m.regular).registerFont('bold', m.bold);
    this.doc = doc;
    this.right = doc.page.width - Sheet.MARGIN;
    this.bottom = doc.page.height - Sheet.MARGIN - 12;
    this.at = doc.struct('Document');
    doc.addStructure(this.at);
  }

  /** A part of the document that holds others, such as a table. */
  group(type: string, draw: () => void) {
    const outer = this.at;
    this.at = this.doc.struct(type);
    outer.add(this.at);
    draw();
    this.at = outer;
  }
  /** A part that holds text: a heading, a paragraph, a cell. */
  part(type: string, draw: () => void, options: StructOptions = {}) {
    this.at.add(this.doc.struct(type, options, draw));
  }
  /** Lines, fills and page numbers. They say nothing to someone who has the page read to him. */
  plain(draw: () => void, type: 'Layout' | 'Pagination' = 'Layout') {
    this.doc.markContent('Artifact', { type });
    draw();
    this.doc.endMarkedContent();
  }

  /** The pieces of a line in the order in which they are drawn, and how wide each of them is. */
  private pieces({ text, size = 9, bold, ltr }: Words) {
    this.doc.font(bold ? 'bold' : 'regular', size);
    return drawn(text, ltr).map(run => ({ run, wide: this.doc.widthOfString(run, { features: [] }) }));
  }
  width = (w: Words) => this.pieces(w).reduce((n, x) => n + x.wide, 0);
  /** Letters join inside a word only, so a line is as wide as its words and the gaps between them. The same words come back often. */
  private wide(w: Words, text: string) {
    const key = `${w.bold ? 'bold' : ''} ${text}`,
      one = this.words.get(key) ?? this.width({ ...w, text, size: 1 });
    this.words.set(key, one);
    return one * (w.size ?? 9);
  }
  private words = new Map<string, number>();
  /** The same words on as many lines as they need. */
  wrap(w: Words, most: number): Words[] {
    const out: Words[] = [],
      gap = this.wide(w, ' ');
    for (const row of w.text.split('\n')) {
      let line = '',
        full = 0;
      for (let word of row.trim().split(/\s+/)) {
        const wide = this.wide(w, word);
        if (line && full + gap + wide <= most) {
          line += ` ${word}`;
          full += gap + wide;
          continue;
        }
        if (line) out.push({ ...w, text: line });
        // A word that is wider than the column is cut
        while (word.length > 1 && this.wide(w, word) > most) {
          let n = word.length - 1;
          while (n > 1 && this.wide(w, word.slice(0, n)) > most) n--;
          out.push({ ...w, text: word.slice(0, n) });
          word = word.slice(n);
        }
        line = word;
        full = this.wide(w, word);
      }
      out.push({ ...w, text: line });
    }
    return out;
  }
  static lead = ({ size = 9 }: Words) => size * 1.5;
  static height = (lines: Words[]) => lines.reduce((n, w) => n + Sheet.lead(w), 0);

  /** Writes lines that fit into a box, one under the other. Answers where they end. */
  write(lines: Words[], x: number, y: number, w: number, side: Side = 'right') {
    for (const line of lines) {
      const { size = 9, color = '#1E1A21' } = line,
        runs = this.pieces(line),
        wide = runs.reduce((n, r) => n + r.wide, 0),
        tall = Sheet.lead(line);
      let at = side === 'right' ? x + w - wide : side === 'left' ? x : x + (w - wide) / 2;
      this.doc.fillColor(color);
      for (const r of runs) {
        this.doc.text(r.run, at, y + tall / 2 + size * 0.34, { lineBreak: false, features: [], baseline: 'alphabetic' });
        at += r.wide;
      }
      y += tall;
    }
    return y;
  }

  rule(y: number, color: string, thick = 0.6, x = this.left, to = this.right) {
    this.plain(() => this.doc.lineWidth(thick).moveTo(x, y).lineTo(to, y).stroke(color));
  }
  /** Makes room for something that must not be cut in two. */
  room(tall: number) {
    if (this.y + tall <= this.bottom) return;
    this.doc.addPage();
    this.y = Sheet.MARGIN;
    this.again?.();
  }

  /** A table that goes on over the pages, with its heads on each of them. The first column stands on the right. */
  table(cols: { head: string; wide: number; side?: Side }[], rows: Words[][][], look: { head: string; line: string }) {
    const PAD = 5,
      edge = cols.map((_, k) => this.right - cols.slice(0, k + 1).reduce((n, c) => n + c.wide, 0)),
      heads = cols.map(c => this.wrap({ text: c.head, size: 7.5, color: '#FFFFFF' }, c.wide - 2 * PAD)),
      top = Math.max(...heads.map(Sheet.height)) + 10,
      band = () => this.plain(() => this.doc.rect(this.left, this.y, this.right - this.left, top).fill(look.head)),
      head = (k: number) =>
        this.write(heads[k], edge[k] + PAD, this.y + (top - Sheet.height(heads[k])) / 2, cols[k].wide - 2 * PAD, cols[k].side);
    this.room(top + 40);
    this.group('Table', () => {
      band();
      this.group('TR', () => cols.forEach((_, k) => this.part('TH', () => head(k), { scope: 'Column' })));
      this.y += top;
      this.again = () => {
        band();
        this.plain(() => cols.forEach((_, k) => head(k)), 'Pagination');
        this.y += top;
      };
      for (const row of rows) {
        const cells = row.map((c, k) => c.flatMap(w => this.wrap(w, cols[k].wide - 2 * PAD))),
          tall = Math.max(...cells.map(Sheet.height)) + 8;
        this.room(tall);
        this.group('TR', () =>
          cells.forEach((c, k) =>
            this.part('TD', () => this.write(c, edge[k] + PAD, this.y + 4, cols[k].wide - 2 * PAD, cols[k].side)),
          ),
        );
        this.y += tall;
        this.rule(this.y, look.line);
      }
      this.again = undefined;
    });
  }

  /** Writes the foot of every page and closes the file. */
  end(foot: (page: number, of: number) => { right: Words; center?: Words; left: Words }) {
    const { start, count } = this.doc.bufferedPageRange(),
      y = this.doc.page.height - Sheet.MARGIN - 2,
      w = this.right - this.left;
    for (let k = 0; k < count; k++) {
      this.doc.switchToPage(start + k);
      const { right, center, left } = foot(k + 1, count);
      this.plain(() => {
        this.write([right], this.left, y, w, 'right');
        if (center) this.write([center], this.left, y, w, 'center');
        this.write([left], this.left, y, w, 'left');
      }, 'Pagination');
    }
    // Who copies or searches the text reads it from right to left, sign by sign. Two letters under one sign would change places
    for (const f of Object.values(this.doc._fontFamilies))
      f.unicode = f.unicode.map(x => {
        const one = JOINED.get(String.fromCodePoint(...x));
        return one ? [one] : x;
      });
    this.doc.end();
    return this.file;
  }
}
