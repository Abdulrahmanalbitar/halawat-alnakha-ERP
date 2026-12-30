/**
 * A small reader for .xlsx workbooks. It runs in the browser and in Node without a library, and the file never leaves the device.
 * It returns what is written in the cells: values, dates, and whether a cell holds a formula. It does not calculate formulas.
 */
export interface XCell {
  v: string | number | boolean | null;
  /** The formula, or an empty text when Excel stored it with a neighbour's. */
  f?: string;
  /** The number is a date. */
  date?: boolean;
}
export interface XSheet {
  name: string;
  hidden: boolean;
  /** Zero-based and sparse: rows[2]?.[0] is cell A3. */
  rows: (XCell[] | undefined)[];
}
export interface XBook {
  sheets: XSheet[];
}
export class XlsxError extends Error {}

const MAX_FILE = 20e6,
  MAX_TEXT = 120e6, // a workbook that unpacks to more than this is not one of ours
  MAX_ROWS = 50000,
  MAX_COLS = 256;

// ---------- zip ----------
interface Entry {
  method: number;
  start: number;
  size: number;
}
function entries(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength),
    bad = () => new XlsxError('الملف تالف ولا يمكن فتحه');
  if (b.length > 8 && v.getUint32(0) === 0xd0cf11e0)
    throw new XlsxError('الملف محمي بكلمة مرور أو بصيغة إكسل القديمة. افتحه في إكسل واحفظه بصيغة xlsx بدون كلمة مرور');
  let end = b.length - 22;
  while (end >= 0 && end > b.length - 66000 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new XlsxError('هذا ليس ملف إكسل بصيغة xlsx');
  const out = new Map<string, Entry>(),
    utf8 = new TextDecoder();
  try {
    let at = v.getUint32(end + 16, true);
    for (let i = v.getUint16(end + 10, true); i > 0; i--) {
      if (v.getUint32(at, true) !== 0x02014b50) throw bad();
      const nameLen = v.getUint16(at + 28, true),
        local = v.getUint32(at + 42, true);
      if (v.getUint16(at + 8, true) & 1) throw new XlsxError('الملف محمي بكلمة مرور');
      out.set(utf8.decode(b.subarray(at + 46, at + 46 + nameLen)).replace(/^\//, ''), {
        method: v.getUint16(at + 10, true),
        start: local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true),
        size: v.getUint32(at + 20, true),
      });
      at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
  } catch (e) {
    throw e instanceof XlsxError ? e : bad();
  }
  return out;
}
async function unpack(b: Uint8Array, e: Entry, budget: { left: number }) {
  const raw = b.slice(e.start, e.start + e.size);
  if (e.method === 0) return new TextDecoder().decode(raw);
  if (e.method !== 8) throw new XlsxError('ضغط الملف غير مدعوم. أعد حفظه من إكسل');
  const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),
    utf8 = new TextDecoder();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new XlsxError('الملف تالف ولا يمكن فتحه');
    });
    if (done) return text + utf8.decode();
    budget.left -= value.length;
    if (budget.left < 0) {
      void reader.cancel();
      throw new XlsxError('الملف أكبر من الحد المسموح');
    }
    text += utf8.decode(value, { stream: true });
  }
}

// ---------- xml ----------
const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.includes('&')
    ? s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
        name ? (NAMED[name] ?? all) : String.fromCodePoint(Math.min(0x10ffff, hex ? parseInt(hex, 16) : Number(dec))),
      )
    : s;
/** Excel writes control characters inside texts as _x000D_. */
const unescape = (s: string) => s.replace(/_x([\da-f]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
interface Walker {
  open: (name: string, attr: (k: string) => string | undefined, empty: boolean) => void;
  close?: (name: string) => void;
  text?: (s: string) => void;
}
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([\w.:-]+)((?:"[^"]*"|'[^']*'|[^"'>])*)>|([^<]+)/g;
/** Walks the tags of a document. Prefixes are dropped, because some programs write <x:row> for <row>. */
function walk(xml: string, w: Walker) {
  for (const [, cdata, slash, tag, rest, text] of xml.matchAll(TOKEN)) {
    if (tag) {
      const name = tag.slice(tag.indexOf(':') + 1),
        empty = rest.endsWith('/');
      if (slash) w.close?.(name);
      else {
        w.open(
          name,
          k => {
            const m = new RegExp(`(?:^|[\\s:])${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(rest);
            return m ? decode(m[1] ?? m[2]) : undefined;
          },
          empty,
        );
        if (empty) w.close?.(name);
      }
    } else if (cdata !== undefined) w.text?.(cdata);
    else if (text) w.text?.(decode(text));
  }
}

// ---------- workbook ----------
/** Date formats are the built-in ones, or any custom format with a day, month or year outside its fixed texts. */
const isDateFormat = (id: number, code?: string) =>
  code === undefined
    ? (id >= 14 && id <= 17) || id === 22 || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)
    : /[ymd]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\.|_./g, ''));

function sharedStrings(xml: string) {
  const out: string[] = [];
  let cur = '',
    inText = false,
    phonetic = false;
  walk(xml, {
    open: n => {
      if (n === 'si') cur = '';
      else if (n === 'rPh') phonetic = true;
      else if (n === 't') inText = true;
    },
    close: n => {
      if (n === 'si') out.push(unescape(cur));
      else if (n === 'rPh') phonetic = false;
      else if (n === 't') inText = false;
    },
    text: s => {
      if (inText && !phonetic) cur += s;
    },
  });
  return out;
}
/** For each cell style, whether it shows a date. */
function dateStyles(xml: string) {
  const custom = new Map<number, string>(),
    out: boolean[] = [];
  let inCells = false;
  walk(xml, {
    open: (n, a) => {
      if (n === 'numFmt') custom.set(Number(a('numFmtId')), a('formatCode') ?? '');
      else if (n === 'cellXfs') inCells = true;
      else if (n === 'xf' && inCells) {
        const id = Number(a('numFmtId') ?? 0);
        out.push(isDateFormat(id, custom.get(id)));
      }
    },
    close: n => {
      if (n === 'cellXfs') inCells = false;
    },
  });
  return out;
}
const column = (ref: string) => {
  let n = 0;
  for (const c of ref) {
    const k = c.charCodeAt(0) - 64;
    if (k < 1 || k > 26) break;
    n = n * 26 + k;
  }
  return n - 1;
};
/** The name of a cell from its zero-based position, such as K6. */
export function cellRef(row: number, col: number) {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return `${s}${row + 1}`;
}
function sheetRows(xml: string, strings: string[], dates: boolean[]) {
  const rows: XSheet['rows'] = [];
  let r = -1,
    c = -1,
    cell: { t?: string; date: boolean; v?: string; f?: string; inline: string } | undefined,
    into: 'v' | 'f' | 't' | undefined;
  walk(xml, {
    open: (n, a) => {
      if (n === 'row') {
        r = a('r') ? Number(a('r')) - 1 : r + 1;
        c = -1;
      } else if (n === 'c') {
        const ref = a('r');
        c = ref ? column(ref) : c + 1;
        cell = { t: a('t'), date: dates[Number(a('s') ?? 0)] ?? false, inline: '' };
      } else if (cell && n === 'v') into = 'v';
      else if (cell && n === 'f') {
        into = 'f';
        cell.f = '';
      } else if (cell && n === 't') into = 't';
    },
    text: s => {
      if (!cell || !into) return;
      if (into === 'v') cell.v = (cell.v ?? '') + s;
      else if (into === 'f') cell.f += s;
      else cell.inline += s;
    },
    close: n => {
      if (n === 'v' || n === 'f' || n === 't') into = undefined;
      if (n !== 'c' || !cell) return;
      const x = value(cell, strings);
      if ((x.v !== null || x.f !== undefined) && r >= 0 && r < MAX_ROWS && c >= 0 && c < MAX_COLS) (rows[r] ??= [])[c] = x;
      cell = undefined;
    },
  });
  return rows;
}
function value(c: { t?: string; date: boolean; v?: string; f?: string; inline: string }, strings: string[]): XCell {
  const f = c.f === undefined ? {} : { f: c.f },
    text = (s: string): XCell => ({ v: s.trim() ? s : null, ...f });
  if (c.t === 'inlineStr') return text(unescape(c.inline));
  if (c.v === undefined || c.v === '') return { v: null, ...f };
  if (c.t === 's') return text(strings[Number(c.v)] ?? '');
  if (c.t === 'str') return text(unescape(c.v));
  if (c.t === 'b') return { v: c.v === '1', ...f };
  if (c.t === 'e') return { v: null, ...f }; // #REF!, #N/A and the like hold no value
  if (c.t === 'd') return { v: c.v.slice(0, 10), ...f };
  const n = Number(c.v);
  return { v: Number.isFinite(n) ? n : null, ...f, ...(c.date ? { date: true } : {}) };
}

/** Dates are stored as days since 1900 (or 1904 on old Macs), so they are turned into YYYY-MM-DD texts here. */
const toDay = (n: number, base1904: boolean) =>
  new Date(Date.UTC(1899, 11, 30) + (Math.floor(n) + (base1904 ? 1462 : 0)) * 86400000).toISOString().slice(0, 10);

export async function readXlsx(data: ArrayBuffer | Uint8Array): Promise<XBook> {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (b.length > MAX_FILE) throw new XlsxError('حجم الملف أكبر من 20 ميجابايت');
  const zip = entries(b),
    budget = { left: MAX_TEXT },
    part = async (name: string) => {
      const e = zip.get(name);
      return e ? unpack(b, e, budget) : '';
    },
    book = await part('xl/workbook.xml');
  if (!book) throw new XlsxError('هذا ليس ملف إكسل بصيغة xlsx');

  const target = new Map<string, string>();
  walk(await part('xl/_rels/workbook.xml.rels'), {
    open: (n, a) => {
      if (n === 'Relationship') target.set(a('Id') ?? '', a('Target') ?? '');
    },
  });
  const list: { name: string; hidden: boolean; path: string }[] = [];
  let base1904 = false;
  walk(book, {
    open: (n, a) => {
      if (n === 'workbookPr') base1904 = /^(1|true)$/.test(a('date1904') ?? '');
      if (n !== 'sheet') return;
      const t = target.get(a('id') ?? '') ?? `worksheets/sheet${list.length + 1}.xml`;
      list.push({
        name: a('name') ?? '',
        hidden: (a('state') ?? 'visible') !== 'visible',
        path: t.startsWith('/') ? t.slice(1) : `xl/${t}`,
      });
    },
  });
  const strings = sharedStrings(await part('xl/sharedStrings.xml')),
    dates = dateStyles(await part('xl/styles.xml')),
    sheets: XSheet[] = [];
  for (const s of list) {
    const rows = sheetRows(await part(s.path), strings, dates);
    for (const row of rows) for (const c of row ?? []) if (c?.date && typeof c.v === 'number') c.v = toDay(c.v, base1904);
    sheets.push({ name: s.name, hidden: s.hidden, rows });
  }
  return { sheets };
}
