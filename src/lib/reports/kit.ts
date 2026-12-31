import type { DB } from '../../data/types';
import { compact, num, pct } from '../format';

export type Cell = string | number;
export type Kind = 'text' | 'money' | 'num' | 'pct' | 'date';
export interface Col {
  h: string;
  k: Kind;
}
export interface Out {
  cols: Col[];
  rows: Cell[][];
  chart?: { col: number; kind?: 'bar' | 'hbar' };
  kpis?: { l: string; v: string; u?: string }[];
  /** What the figures count, where a reader could take them for something else. */
  note?: string;
}
export type Group = 'المبيعات' | 'المناديب' | 'العملاء' | 'المخزون' | 'المشتريات' | 'المالية' | 'الموارد البشرية';
export interface Report {
  id: string;
  group: Group;
  title: string;
  sub: string;
  /** What it takes to open it: a permission, or the figures it is about. */
  op: string;
  /** Asks for a from and to date; the others show the present state. */
  period?: boolean;
  /** What fills this report, shown while it has no rows. */
  empty: string;
  run: (db: DB, from: string, to: string) => Out;
}
/** What this person may see of it: a column with hidden figures is left out, and so is what was worked out from them. */
export function seen(out: Out): Out {
  const shown = out.cols.map((_, i) => !out.rows.some(r => Number.isNaN(r[i])));
  if (shown.every(Boolean)) return out;
  const { chart } = out;
  return {
    ...out,
    cols: out.cols.filter((_, i) => shown[i]),
    rows: out.rows.map(r => r.filter((_, i) => shown[i])),
    chart: chart && shown[chart.col] ? { ...chart, col: shown.slice(0, chart.col).filter(Boolean).length } : undefined,
    kpis: out.kpis?.filter(k => !k.v.includes('—')),
  };
}
export const col = (h: string, k: Kind = 'text'): Col => ({ h, k });
export const sar = (l: string, v: number) => ({ l, v: compact(v), u: 'ر.س' });

type Line = { productId: string };
type Sale = { customerId: string; repId?: string; date: string; channel: string };
interface Sum {
  qty: number;
  net: number;
  cost: number;
  papers: Set<string>;
}
/** Groups posted sales lines by any key; credit notes are deducted from the same key. */
export function salesBy(db: DB, from: string, to: string, key: (l: Line, i: Sale) => string): [string, Sum][] {
  const m = new Map<string, Sum>(),
    unit = new Map(db.batches.map(b => [b.id, b.unitCost])),
    paper = new Map(db.invoices.map(i => [i.id, i]));
  const add = (k: string, qty: number, net: number, cost: number, invoice?: string) => {
    const x = m.get(k) ?? { qty: 0, net: 0, cost: 0, papers: new Set() };
    x.qty += qty;
    x.net += net;
    x.cost += cost;
    if (invoice) x.papers.add(invoice);
    m.set(k, x);
  };
  for (const i of db.invoices)
    if (i.status === 'posted' && i.date >= from && i.date <= to)
      for (const l of i.lines)
        add(key(l, i), l.qty, l.qty * l.price * (1 - l.discPct / 100), l.qty * (unit.get(l.batchId) ?? 0), i.id);
  for (const c of db.creditNotes)
    if (c.date >= from && c.date <= to)
      for (const l of c.lines)
        add(
          key(l, paper.get(c.invoiceId)!),
          -l.qty,
          -l.qty * l.price * (1 - l.discPct / 100),
          c.restock ? -l.qty * (unit.get(l.batchId) ?? 0) : 0,
        );
  return [...m].sort((a, b) => b[1].net - a[1].net);
}
export const SALES_EMPTY = 'تظهر الأرقام بعد ترحيل فواتير في هذه الفترة';
/** The columns that every sales report shares, with one row per group. */
export function salesTable(rows: [string, Sum][], name: (k: string) => string, head: string): Out {
  const t = rows.reduce((s, [, x]) => ({ net: s.net + x.net, cost: s.cost + x.cost, qty: s.qty + x.qty }), {
    net: 0,
    cost: 0,
    qty: 0,
  });
  return {
    cols: [
      col(head),
      col('كراتين', 'num'),
      col('فواتير', 'num'),
      col('صافي المبيعات', 'money'),
      col('التكلفة', 'money'),
      col('مجمل الربح', 'money'),
      col('الهامش', 'pct'),
      col('الحصة', 'pct'),
    ],
    rows: rows.map(([k, x]) => [
      name(k),
      x.qty,
      x.papers.size,
      x.net,
      x.cost,
      x.net - x.cost,
      x.net ? 1 - x.cost / x.net : 0,
      t.net ? x.net / t.net : 0,
    ]),
    chart: { col: 3 },
    kpis: [
      sar('صافي المبيعات', t.net),
      sar('مجمل الربح', t.net - t.cost),
      { l: 'الهامش', v: pct(t.net ? 1 - t.cost / t.net : 0) },
      { l: 'الكراتين', v: num(t.qty) },
    ],
  };
}
