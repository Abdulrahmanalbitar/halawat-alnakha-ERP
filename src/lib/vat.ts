import type { Bill, DB } from '../data/types';
import { ACC } from '../data/engine';
import { addDays } from './dates';
import { voided } from './einvoice/paper';
import { pad, r2 } from './num';
import { memo, supplierMap } from './selectors';

export interface Quarter {
  key: string;
  label: string;
  from: string;
  to: string;
  /** Last day to file and pay. */
  due: string;
}
export const quarter = (d: string): Quarter => {
  const y = Number(d.slice(0, 4)),
    q = Math.floor((Number(d.slice(5, 7)) - 1) / 3);
  const from = `${y}-${pad(q * 3 + 1, 2)}-01`,
    next = q === 3 ? `${y + 1}-01-01` : `${y}-${pad(q * 3 + 4, 2)}-01`;
  return {
    key: `${y}-Q${q + 1}`,
    label: `الربع ${['الأول', 'الثاني', 'الثالث', 'الرابع'][q]} ${y}`,
    from,
    to: addDays(next, -1),
    due: addDays(addDays(next, 32).slice(0, 7) + '-01', -1),
  };
};

/** The VAT return of a quarter, line by line, next to what the ledger says. Each pair is [amount, VAT]. */
export const vatReturn = (db: DB, q: Quarter) =>
  memo(db, `vat-${q.key}`, () => {
    const sm = supplierMap(db),
      within = (d: string) => d >= q.from && d <= q.to,
      z = { b2b: [0, 0], b2c: [0, 0], ret: [0, 0], cust: [0, 0], loc: [0, 0], oth: [0, 0], exempt: 0 },
      // An invoice that the authority refused and that was taken back is no sale for the tax, and its note no return
      gone = new Set(db.invoices.filter(i => voided(db, i)).map(i => i.id));
    for (const c of db.creditNotes) if (gone.has(c.invoiceId)) gone.add(c.id);
    for (const i of db.invoices)
      if (within(i.date) && i.status === 'posted' && !gone.has(i.id)) {
        const t = i.kind === 'standard' ? z.b2b : z.b2c;
        t[0] += i.net;
        t[1] += i.vat;
      }
    for (const c of db.creditNotes)
      if (within(c.date) && !gone.has(c.id)) {
        z.ret[0] += c.net;
        z.ret[1] += c.vat;
      }
    const bill = (b: Bill, sign: 1 | -1) => {
      if (!b.vat) {
        if (sm.get(b.supplierId)?.kind !== 'goods') z.exempt += sign * b.amount;
        return;
      }
      const t = b.importVat ? z.cust : z.loc;
      t[0] += sign * (b.importVat ? b.vat / 0.15 : b.amount);
      t[1] += sign * b.vat;
    };
    for (const b of db.bills) {
      if (within(b.date)) bill(b, 1);
      if (b.cancelled && within(b.cancelled)) bill(b, -1);
    }
    for (const v of db.vouchers)
      if (within(v.date) && v.status === 'posted' && v.vatAmount) {
        z.oth[0] += v.amountSar - v.vatAmount;
        z.oth[1] += v.vatAmount;
      }
    let go = 0,
      gi = 0;
    for (const j of db.journal)
      if (within(j.date) && j.source.ref !== 'VAT' && j.source.kind !== 'opening' && !gone.has(j.source.ref ?? ''))
        for (const l of j.lines) {
          if (l.account === ACC.vatOut) go += l.credit - l.debit;
          if (l.account === ACC.vatIn) gi += l.debit - l.credit;
        }
    const out = r2(z.b2b[1] + z.b2c[1] - z.ret[1]),
      inp = r2(z.cust[1] + z.loc[1] + z.oth[1]);
    return { ...z, out, inp, glOther: r2(gi - inp), glIn: r2(gi), glOut: r2(go), due: r2(out - gi) };
  });
