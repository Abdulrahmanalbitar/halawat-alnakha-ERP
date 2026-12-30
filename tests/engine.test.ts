import { beforeEach, describe, expect, it } from 'vitest';
import type { DB } from '../src/data/types';
import { buildDB } from '../src/data/seed/build';
import {
  ACC,
  PostingError,
  agingBuckets,
  autoAllocate,
  billOutstanding,
  cancelVoucher,
  clearCheque,
  disposeBatch,
  inTransit,
  invoiceOutstanding,
  landedCost,
  partyBalances,
  pickFEFO,
  postCreditNote,
  postInvoice,
  postJE,
  postVoucher,
  receiveShipment,
  stockOf,
} from '../src/data/engine';
import { TODAY } from '../src/lib/dates';
import { bal, expectHealthy, sum } from './helpers';

let db: DB;
beforeEach(() => {
  db = buildDB();
});

describe('seed data', () => {
  it('starts healthy and is deterministic', () => {
    expectHealthy(db);
    const other = buildDB();
    expect(other.invoices.length).toBe(db.invoices.length);
    expect(other.journal.length).toBe(db.journal.length);
  });
  it('leaves no rounding leftovers in advances or goods in transit', () => {
    expect([...partyBalances(db, ACC.advSupplier).values()].filter(v => Math.abs(v) >= 0.01)).toEqual([]);
    for (const s of db.shipments.filter(x => x.status === 'delivered')) expect(inTransit(db, s.id), s.id).toBeCloseTo(0, 2);
  });
  it('keeps document numbers unique', () => {
    for (const l of [db.invoices, db.vouchers, db.journal, db.bills, db.batches, db.customers, db.compliance])
      expect(new Set(l.map(x => x.id)).size).toBe(l.length);
  });
  it('never sells from an expired batch', () => {
    const b = new Map(db.batches.map(x => [x.id, x]));
    for (const i of db.invoices) for (const l of i.lines) expect(b.get(l.batchId)!.expiryDate > i.date).toBe(true);
  });
  it('has no negative stock or cash', () => {
    for (const b of db.batches) expect(b.qty).toBeGreaterThanOrEqual(0);
    for (const c of [ACC.cash, ACC.bankNcb, ACC.bankRajhi]) expect(bal(db, c)).toBeGreaterThan(0);
  });
});

describe('sales', () => {
  const p = () => db.products.find(x => stockOf(db, x.id) > 40)!;
  it('posts an invoice with VAT and takes the earliest expiry first', () => {
    const pr = p(),
      first = pickFEFO(db, pr.id, 5, TODAY).picks[0].batch,
      c = db.customers.find(x => x.creditLimit > 0 && x.status === 'active')!;
    const before = bal(db, ACC.ar),
      inv = postInvoice(db, {
        date: TODAY,
        time: '10:00',
        customerId: c.id,
        channel: 'warehouse',
        payment: 'credit',
        items: [{ productId: pr.id, qty: 5, price: 100, discPct: 10 }],
      });
    expect(inv.lines[0].batchId).toBe(first.id);
    expect(inv.net).toBe(450);
    expect(inv.vat).toBe(67.5);
    expect(inv.total).toBe(517.5);
    expect(bal(db, ACC.ar) - before).toBeCloseTo(517.5, 2);
    expectHealthy(db);
  });
  it('refuses to sell more than the stock', () => {
    const pr = p();
    expect(() =>
      postInvoice(db, {
        date: TODAY,
        time: '10:00',
        customerId: 'C-0001',
        channel: 'pos',
        payment: 'cash',
        items: [{ productId: pr.id, qty: 1e6, price: 10, discPct: 0 }],
      }),
    ).toThrow(PostingError);
  });
  it('credits a return and puts good stock back', () => {
    const inv = db.invoices
        .filter(i => i.payment === 'credit' && (invoiceOutstanding(db).get(i.id) ?? 0) >= i.total - 0.01)
        .pop()!,
      l = inv.lines[0],
      b = db.batches.find(x => x.id === l.batchId)!,
      q = b.qty;
    const cn = postCreditNote(db, {
      date: TODAY,
      invoiceId: inv.id,
      lines: [{ batchId: l.batchId, qty: 1 }],
      reason: 'اختبار',
      restock: true,
    });
    expect(b.qty).toBe(q + 1);
    expect(invoiceOutstanding(db).get(inv.id)).toBeCloseTo(inv.total - cn.total, 2);
    expectHealthy(db);
  });
});

describe('vouchers', () => {
  const owing = () => {
    const o = invoiceOutstanding(db),
      i = db.invoices.find(x => (o.get(x.id) ?? 0) > 100)!;
    return { i, due: o.get(i.id)! };
  };
  const rv = (amount: number, x = {}) => {
    const { i } = owing();
    return postVoucher(db, {
      kind: 'receipt',
      date: TODAY,
      partyType: 'customer',
      partyId: i.customerId,
      partyName: 'عميل',
      method: 'cash',
      cashAccount: ACC.cash,
      amount,
      memo: '',
      allocations: [{ docId: i.id, amount: Math.min(amount, 100) }],
      ...x,
    });
  };
  it('allocates to the oldest invoice first', () => {
    const r = autoAllocate(
      [
        { id: 'b', date: '2026-02-01', outstanding: 50 },
        { id: 'a', date: '2026-01-01', outstanding: 70 },
      ],
      100,
    );
    expect(r).toEqual({
      allocations: [
        { docId: 'a', amount: 70 },
        { docId: 'b', amount: 30 },
      ],
      unallocated: 0,
    });
  });
  it('books the unallocated part as an advance', () => {
    const { i } = owing();
    rv(150);
    expect(partyBalances(db, ACC.custAdv).get(i.customerId)).toBeCloseTo(-50, 2);
    expectHealthy(db);
  });
  it('rejects allocating more than the amount', () => {
    const { i } = owing();
    expect(() => rv(50, { allocations: [{ docId: i.id, amount: 60 }] })).toThrow(PostingError);
  });
  it('cancels by reversal and reopens the invoice', () => {
    const { i, due } = owing(),
      cash = bal(db, ACC.cash),
      v = rv(100);
    expect(invoiceOutstanding(db).get(i.id)).toBeCloseTo(due - 100, 2);
    cancelVoucher(db, v.id, 'اختبار');
    expect(invoiceOutstanding(db).get(i.id)).toBeCloseTo(due, 2);
    expect(bal(db, ACC.cash)).toBeCloseTo(cash, 2);
    expect(() => cancelVoucher(db, v.id, 'مرة ثانية')).toThrow(PostingError);
    expectHealthy(db);
  });
  it('holds a cheque under collection until it clears', () => {
    const v = rv(100, { method: 'cheque', chequeNo: '1' }),
      b = bal(db, ACC.bankNcb);
    expect(v.cashAccount).toBe(ACC.cheques);
    clearCheque(db, v.id, TODAY);
    expect(bal(db, ACC.bankNcb) - b).toBeCloseTo(100, 2);
    expectHealthy(db);
  });
  it('takes a cheque back out of the bank when it is returned after it cleared', () => {
    const { i, due } = owing(),
      bank = bal(db, ACC.bankNcb),
      held = bal(db, ACC.cheques),
      v = rv(100, { method: 'cheque', chequeNo: '2' });
    clearCheque(db, v.id, TODAY);
    cancelVoucher(db, v.id, 'شيك مرتجع', TODAY, true);
    expect(bal(db, ACC.bankNcb)).toBeCloseTo(bank, 2);
    expect(bal(db, ACC.cheques)).toBeCloseTo(held, 2);
    expect(invoiceOutstanding(db).get(i.id)).toBeCloseTo(due, 2);
    expect(v).toMatchObject({ status: 'cancelled', chequeStatus: 'bounced' });
    expect(() => clearCheque(db, v.id, TODAY)).toThrow(PostingError);
    expectHealthy(db);
  });
  it('drops a cancelled cheque from those waiting to be collected', () => {
    const v = rv(100, { method: 'cheque', chequeNo: '3' });
    cancelVoucher(db, v.id, 'خطأ في المبلغ');
    expect(v.chequeStatus).toBeUndefined();
    expect(() => clearCheque(db, v.id, TODAY)).toThrow(PostingError);
    expectHealthy(db);
  });
  it('converts a dollar payment at the given rate', () => {
    const v = postVoucher(db, {
      kind: 'payment',
      date: TODAY,
      partyType: 'supplier',
      partyId: 'S-0007',
      partyName: 'مورد',
      method: 'transfer',
      cashAccount: ACC.bankNcb,
      amount: 1000,
      currency: 'USD',
      rate: 3.75,
      memo: '',
    });
    expect(v.amountSar).toBe(3750);
    expect(v.unallocated).toBe(3750);
    expectHealthy(db);
  });
  it('books halalas left by the conversion as rounding, not as an advance', () => {
    const bill = db.bills.find(b => b.currency === 'USD' && (billOutstanding(db).get(b.id) ?? 0) > 1000)!,
      out = billOutstanding(db).get(bill.id)!,
      usd = Math.ceil((out / 3.75) * 100) / 100 + 0.01,
      r = bal(db, ACC.rounding);
    const v = postVoucher(db, {
      kind: 'payment',
      date: TODAY,
      partyType: 'supplier',
      partyId: bill.supplierId,
      partyName: 'مورد',
      method: 'transfer',
      cashAccount: ACC.bankNcb,
      amount: usd,
      currency: 'USD',
      rate: 3.75,
      allocations: [{ docId: bill.id, amount: out }],
      memo: '',
    });
    expect(v.amountSar - out).toBeGreaterThan(0);
    expect(v.unallocated + bal(db, ACC.rounding) - r).toBeCloseTo(v.amountSar - out, 2);
    expect(billOutstanding(db).get(bill.id) ?? 0).toBeCloseTo(0, 2);
    expectHealthy(db);
  });
});

describe('stock and import', () => {
  it('writes off a batch at cost', () => {
    const b = db.batches.find(x => x.qty > 5)!,
      d = bal(db, ACC.damage);
    disposeBatch(db, b.id, 5, 'اختبار');
    expect(bal(db, ACC.damage) - d).toBeCloseTo(5 * b.unitCost, 1);
    expectHealthy(db);
  });
  it('spreads every shipment cost over the cartons', () => {
    for (const s of db.shipments.filter(x => x.pallets.length))
      for (const basis of [undefined, 'value', 'weight', 'carton'] as const) {
        const r = landedCost(db, s, basis),
          extra = sum(s.costs.map(c => (c.currency === 'USD' ? c.amount * s.rate : c.amount))),
          goods = sum(r.rows.map(x => x.valueSar));
        expect(Math.abs(sum(r.rows.map(x => x.unitCost * x.cartons)) - goods - extra)).toBeLessThan(
          sum(r.rows.map(x => x.cartons)) * 0.006 + 1,
        );
      }
  });
  it('receives a shipment into stock and clears goods in transit', () => {
    const s = db.shipments.find(x => x.id === 'SH-2026-031')!,
      n = db.batches.length;
    receiveShipment(db, s.id, TODAY);
    expect(db.batches.length).toBeGreaterThan(n);
    expect(s.status).toBe('delivered');
    expect(inTransit(db, s.id)).toBeCloseTo(0, 2);
    expectHealthy(db);
  });
});

describe('journal', () => {
  it('rejects an unbalanced or empty entry', () => {
    const src = { kind: 'manual' as const };
    expect(() =>
      postJE(db, {
        date: TODAY,
        memo: 'x',
        source: src,
        lines: [
          { account: ACC.cash, debit: 10, credit: 0 },
          { account: ACC.rent, debit: 0, credit: 9 },
        ],
      }),
    ).toThrow(PostingError);
    expect(() => postJE(db, { date: TODAY, memo: 'x', source: src, lines: [] })).toThrow(PostingError);
  });
  it('ages receivables to the same total as the ledger', () => {
    expect(agingBuckets(db).total).toBeCloseTo(bal(db, ACC.ar), 0);
  });
});
