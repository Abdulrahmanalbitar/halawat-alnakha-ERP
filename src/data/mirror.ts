/**
 * How the books travel from the company's server to a screen: the whole of them once, then only what each operation changed. The
 * other end of it is in server/rooms.ts.
 */
export type Change =
  /** From `at`, `drop` records make room for `put`. */
  | [list: string, at: number, drop: number, put: unknown[]]
  /** Anything that is not a list of records, such as the company's details. */
  | [key: string, value: unknown];

/** A figure someone may not see leaves the server as null and becomes NaN here, so that nothing worked out from it looks like a zero. */
const unseen = (_: string, v: unknown) => (v === null ? NaN : v);
export const fromServer = (text: string, someUnseen: boolean) => (someUnseen ? JSON.parse(text, unseen) : JSON.parse(text));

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
