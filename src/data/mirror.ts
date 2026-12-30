/**
 * How the books travel from the company's server to a screen: the whole of them once, then only what each operation changed. The
 * server keeps every record as text, so that it can tell which ones an operation touched whatever the operation was.
 */
export type Change =
  /** From `at`, `drop` records make room for `put`. */
  | [list: string, at: number, drop: number, put: unknown[]]
  /** Anything that is not a list of records, such as the company's details. */
  | [key: string, value: unknown];

/** A figure someone may not see leaves the server as null and becomes NaN here, so that nothing worked out from it looks like a zero. */
const unseen = (_: string, v: unknown) => (v === null ? NaN : v);
export const fromServer = (text: string, someUnseen: boolean) => (someUnseen ? JSON.parse(text, unseen) : JSON.parse(text));

const text = (x: unknown) => JSON.stringify(x) ?? 'null',
  /** Rebuilt from the chart of accounts on the other side. */
  LEFT_OUT = new Set(['accountIndex', 'me']);

export class Mirror {
  private lists = new Map<string, string[]>();
  private rest = new Map<string, string>();

  constructor(books: object) {
    for (const [k, v] of Object.entries(books))
      if (!LEFT_OUT.has(k))
        if (Array.isArray(v)) this.lists.set(k, v.map(text));
        else this.rest.set(k, text(v));
  }
  /** The books as they are now. */
  get json() {
    const parts = [...this.rest].map(([k, v]) => `${text(k)}:${v}`);
    for (const [k, l] of this.lists) parts.push(`${text(k)}:[${l.join()}]`);
    return `{${parts.join()}}`;
  }
  /** What is different in `books`, as text ready to be sent. From here on they are the ones to compare with. */
  changes(books: object): string[] {
    const out: string[] = [];
    for (const [k, v] of Object.entries(books)) {
      if (LEFT_OUT.has(k)) continue;
      if (!Array.isArray(v)) {
        const now = text(v);
        if (this.rest.get(k) !== now) out.push(`[${text(k)},${now}]`);
        this.rest.set(k, now);
        continue;
      }
      const old = this.lists.get(k) ?? [],
        now = v.map(text);
      for (const [at, drop, put] of runs(old, now)) out.push(`[${text(k)},${at},${drop},[${put.join()}]]`);
      this.lists.set(k, now);
    }
    return out;
  }
}

/** The shortest honest list of replacements between two versions of a list. New records are nearly always at one end of it. */
function runs(old: string[], now: string[]): [at: number, drop: number, put: string[]][] {
  const more = now.length - old.length;
  if (more < 0) {
    let a = 0,
      z = 0;
    while (a < now.length && old[a] === now[a]) a++;
    while (z < now.length - a && old[old.length - 1 - z] === now[now.length - 1 - z]) z++;
    return [[a, old.length - a - z, now.slice(a, now.length - z)]];
  }
  const changed = (shift: number) => old.flatMap((x, i) => (x === now[i + shift] ? [] : [i + shift])),
    atEnd = changed(0),
    atStart = more ? changed(more) : atEnd,
    front = atStart.length < atEnd.length,
    out: [number, number, string[]][] = [];
  if (front) out.push([0, 0, now.slice(0, more)]);
  for (const i of front ? atStart : atEnd) {
    const last = out.at(-1);
    if (last && last[1] && last[0] + last[1] === i) {
      last[1]++;
      last[2].push(now[i]);
    } else out.push([i, 1, [now[i]]]);
  }
  if (more && !front) out.push([old.length, 0, now.slice(old.length)]);
  return out;
}

/** Brings the books on a screen up to date. Lists that changed are new lists, the others stay as they were. */
export function apply<T extends object>(books: T, changes: Change[]): T {
  const out = { ...books } as Record<string, unknown>,
    fresh = new Set<string>();
  for (const c of changes) {
    const k = c[0];
    if (c.length === 2) {
      out[k] = c[1];
      continue;
    }
    const [, at, drop, put] = c,
      list = (out[k] as unknown[]) ?? [];
    if (!fresh.has(k) || put.length > 1000) out[k] = [...list.slice(0, at), ...put, ...list.slice(at + drop)];
    else list.splice(at, drop, ...put);
    fresh.add(k);
  }
  return out as T;
}
