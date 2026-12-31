import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Customer, DB, Lead, Role, Vehicle } from '../src/data/types';
import { ACC } from '../src/data/engine';
import { NotAllowed, prepare } from '../src/data/entry';
import { applyOp, fromLog, toLog } from '../src/data/ops';
import { OPS, mayAct, mayOpen, mayTry, viewFor } from '../src/lib/access';
import { newDay } from '../src/lib/dates';
import { STRANGER, isOwnOp, scopeOf } from '../src/lib/own';
import { canPromise, coverFor, promised } from '../src/lib/salesOrders';
import { custAdvances, custBalances, outstanding, repCash } from '../src/lib/selectors';
import { sumBy } from '../src/lib/num';
import { DAY, open as openShipment, buyer, leave } from './shipping';
import { bal, company, customer, expectHealthy, rep, working } from './helpers';

newDay(DAY);
afterAll(() => newDay());

let db: DB;
/** One entry on its way into the books, as the server takes it. */
function send(t: string, p: unknown, who: { role?: string; rep?: string } = {}, at = `${DAY}T10:00`) {
  const role = db.roles.find(r => r.id === (who.role ?? (who.rep ? 'rep' : 'admin')))!,
    entry = toLog(prepare(db, role, t, fromLog(toLog(p)), at, who.rep)),
    ref = applyOp(db, { t, at, p: entry, by: { id: role.id, name: role.name } }).ref!;
  db = { ...db }; // so that nothing worked out from the books before is used again
  expectHealthy(db);
  return ref;
}
const one = { rep: 'R-01' },
  two = { rep: 'R-02' },
  repRole = () => db.roles.find(r => r.id === 'rep')!,
  see = (rep: string) => viewFor(db, repRole(), rep),
  lead = (x: Partial<Lead> = {}): Lead => ({
    id: '',
    date: DAY,
    repId: '',
    name: 'محل محتمل',
    type: 'بقالة',
    city: 'الرياض',
    district: '',
    contact: '',
    phone: '',
    heat: 'hot',
    stage: 'contact',
    monthly: 3000,
    action: '',
    ...x,
  }),
  visit = (x: object = {}) => ({
    visit: { repId: 'R-01', customerId: 'C-0002', date: DAY, plannedTime: '11:00', kind: 'visit', goal: 'order', ...x },
  }),
  planned = (x: object = {}) => visit({ status: 'planned', ...x }),
  bill = (x: object = {}) => ({
    date: DAY,
    time: '10:00',
    customerId: 'C-0002',
    repId: 'R-01',
    channel: 'warehouse',
    payment: 'cash',
    items: [{ productId: 'P-1', qty: 5, price: 90 }],
    ...x,
  }),
  take = (amount: number, x: object = {}) => ({ repId: '', customerId: 'C-0002', method: 'cash', amount, memo: '', ...x });
/** A rep whose role was given everything there is. */
const MODULES = Object.keys(company().roles.find(r => r.id === 'admin')!.perms),
  everything = (): Role => ({
    ...repRole(),
    perms: Object.fromEntries(MODULES.map(m => [m, ['view', 'create', 'approve', 'delete']])),
  }),
  van = (assignedTo: string, plate: string): Vehicle => ({
    ...{ id: '', plate, plateEn: '', type: 'van', model: 'فان', year: 2024, assignedTo, reefer: false, status: 'active' },
    ...{ istimaraExpiry: '', insuranceExpiry: '', inspectionExpiry: '', opCardExpiry: '', odometer: 0, nextServiceKm: 0 },
    ...{ fuelPct: 50, maintenance: [], fuelLog: [] },
  });
beforeEach(() => {
  db = company();
});

describe('a rep sees his own customers', () => {
  /** Everything about the customers of the other rep carries this sign, so that a trace of it is easy to find. */
  const SIGN = /سر٢|7777|61\.37/;
  function marked() {
    db = working();
    // A customer and a lead of the second rep, with something of every kind
    send('customerSave', {
      id: 'C-0003',
      patch: {
        name: 'سر٢ عميل',
        phone: '0557777001',
        contact: 'سر٢',
        owner: 'سر٢',
        crNo: '7777000011',
        note: 'سر٢',
        city: 'سر٢',
      },
    });
    send('branchSave', {
      branch: {
        id: '',
        customerId: 'C-0003',
        name: 'سر٢',
        city: '',
        district: '',
        manager: '',
        phone: '',
        grade: 'A',
        shelf: 'good',
      },
    });
    const theirs = send('leadSave', { lead: lead({ repId: 'R-02', name: 'سر٢ محتمل', phone: '0557777002', action: 'سر٢' }) });
    send('visitAdd', planned({ repId: 'R-02', customerId: 'C-0003', note: 'سر٢' }));
    send('visitAdd', planned({ repId: 'R-02', customerId: '', leadId: theirs, note: 'سر٢' }));
    send('quoteSave', {
      quote: {
        ...{ id: '', customerId: '', leadId: theirs, repId: 'R-02', validTo: '2027-01-28', note: 'سر٢' },
        lines: [{ productId: 'P-1', qty: 7, price: 161.37 }],
      },
      send: true,
    });
    const order = { ...{ id: '', customerId: 'C-0003', repId: 'R-02', deliveryDate: '2027-01-20', note: 'سر٢' } };
    send('orderSave', { order: { ...order, lines: [{ productId: 'P-1', qty: 7, price: 161.37 }] } });
    send('invoice', bill({ customerId: 'C-0003', repId: 'R-02', items: [{ productId: 'P-1', qty: 1, price: 161.37 }] }));
    send('repCollect', take(261.37, { customerId: 'C-0003', memo: 'سر٢' }), two);
    send('promoAdd', {
      ...{ id: 'PR-001', name: '10 + 1', productIds: ['P-1'], discPct: 0, bonus: { buy: 10, free: 1 } },
      ...{ from: '2027-01-04', to: '2027-01-31', target: 'الكل', status: 'active', replies: [] },
    });
    send('promoReply', { id: 'PR-001', customerId: 'C-0003', reply: 'ordered' });
    send('promoReply', { id: 'PR-001', customerId: 'C-0002', reply: 'later' });
    send('repSave', { rep: { ...rep('R-02'), name: 'سر٢ مندوب', phone: '0557777003', target: 7777 } });
    send('weekNote', { repId: 'R-02', week: '2027-01-09', note: 'سر٢' });
    send('taskSave', { task: { id: '', phase: '', title: 'سر٢', owner: 'سر٢ مندوب', from: DAY, to: DAY, status: 'todo' } });
    const sale = db.invoices.findLast(i => i.customerId === 'C-0003')!;
    send('creditNote', {
      ...{ date: DAY, invoiceId: sale.id, reason: 'تالف', restock: false },
      lines: [{ batchId: sale.lines[0].batchId, qty: 1 }],
    });
    send('vehicleSave', { vehicle: van('R-02', 'سر٢ 1') });
    send('vehicleSave', { vehicle: van('R-01', 'أ ب ج 1') });
    db.vanStock.push({ repId: 'R-02', productId: 'P-1', batchId: 'سر٢', qty: 1 });
    const share = (repId: string, amount: number) => ({ repId, amount, pct: 2, commission: amount / 50 });
    db.commissions.push({
      ...{ month: '2026-12', base: 'sales', total: 7877.7, status: 'approved', jeId: '' },
      lines: [share('R-01', 5000), share('R-02', 377777)],
    });
    // The first rep has a day of his own as well
    send('visitAdd', planned());
    send('leadSave', { lead: lead({ repId: 'R-01', name: 'محتمل الأول' }) });
  }
  it('without a trace of the customers of another', () => {
    marked();
    const traces = (b: DB) =>
      Object.entries(b)
        .filter(([, x]) => SIGN.test(JSON.stringify(x)))
        .map(([k]) => k);
    expect(traces(db).length).toBeGreaterThan(15);
    const mine = see('R-01');
    expect(traces(mine)).toEqual([]);
    // Nor when the manager opened every part of the system for his role. The papers of the company are not cut then
    expect(traces(viewFor(db, everything(), 'R-01'))).toEqual([]);
    expect(mine.creditNotes).toEqual([]);
    expect(mine.vehicles.map(v => v.assignedTo)).toEqual(['R-01']);
    expect(mine.commissions).toMatchObject([{ total: 100, lines: [{ repId: 'R-01' }] }]);
    expect(mine.plan.goal).toBeNaN();
    expect(mine.customers.map(c => c.id)).toEqual(['C-0002']);
    expect(mine.reps.map(r => r.id)).toEqual(['R-01']);
    expect(mine.leads.map(l => l.name)).toEqual(['محتمل الأول']);
    expect(mine.promotions[0].replies.map(r => r.customerId)).toEqual(['C-0002']);
    for (const k of ['invoices', 'orders', 'quotes', 'visits'] as const)
      expect(mine[k].length > 0 && mine[k].length < db[k].length, k).toBe(true);
    // And the other way round: he sees all of his own
    const other = see('R-02');
    expect(other.customers[0]).toEqual(db.customers.find(c => c.id === 'C-0003'));
    expect(other.reps[0].name).toBe('سر٢ مندوب');
    // An account that nobody has tied to a rep yet sees no customer at all
    const nobody = see('');
    expect([nobody.customers, nobody.invoices, nobody.vouchers, nobody.reps, nobody.visits].flat()).toEqual([]);
    expect(nobody.products).toHaveLength(2);
  });
  it('with the same balances as in the office', () => {
    marked();
    const mine = see('R-01'),
      all = outstanding(db),
      his = outstanding(mine);
    expect(custBalances(mine).get('C-0002')).toBe(custBalances(db).get('C-0002'));
    for (const i of mine.invoices) expect([i.id, his.get(i.id)]).toEqual([i.id, all.get(i.id)]);
    expect(repCash(see('R-02')).get('R-02')).toBe(repCash(db).get('R-02'));
    expect(repCash(db).get('R-02')).toBeGreaterThan(260);
    expect(repCash(mine).get('R-02')).toBeUndefined();
  });
  it('and only the name of one who was given to somebody else', () => {
    db = working();
    send('repCollect', take(3000), one);
    send('visitAdd', planned());
    const paid = outstanding(db);
    send('customerSave', { id: 'C-0002', patch: { repId: 'R-02', phone: '0551112223', note: 'سر' } });
    const mine = see('R-01'),
      [c] = mine.customers;
    expect(c).toMatchObject({ id: 'C-0002', name: 'عميل C-0002', guest: true, phone: '', creditLimit: 0, repId: '' });
    expect(JSON.stringify(mine)).not.toMatch(/0551112223|سر"/);
    // His own invoices stay his, with what is left of them, because his sales and his commission are worked out from them
    expect(mine.invoices.map(i => i.repId)).toEqual(mine.invoices.map(() => 'R-01'));
    for (const i of mine.invoices) expect([i.id, outstanding(mine).get(i.id)]).toEqual([i.id, paid.get(i.id)]);
    expect(custBalances(mine).get('C-0002')).toBeUndefined();
    expect([mine.orders, mine.quotes, mine.branches].flat()).toEqual([]);
    expect(mine.visits).toHaveLength(1);
    // What the customer pays to the new one shows him only the part that goes to his own invoices
    send('repCollect', take(500), two);
    const v = see('R-01').vouchers.find(x => x.partyId === 'C-0002' && !x.repId)!;
    expect(v.amount).toBeGreaterThan(0);
    expect(v.amount).toBeLessThan(500); // the rest went to an invoice from before him
    expect(v.amount).toBeCloseTo(sumBy(v.allocations, a => a.amount));
    expect(v.jeId).toBeUndefined();
    // Nobody but the new rep can write something for him now
    expect(() =>
      send('orderSave', { order: { id: '', customerId: 'C-0002', repId: '', lines: [], deliveryDate: DAY } }, one),
    ).toThrow();
  });
  it('and still knows how many cartons he can promise', () => {
    db = buyer();
    leave(db, openShipment(db));
    send('customerSave', { id: 'C-0003', patch: { minShelfPct: 0 } });
    const line = (qty: number) => [{ productId: 'P-1', qty, price: 90 }];
    for (const [customerId, qty] of [
      ['C-0003', 70],
      ['C-0002', 20],
      ['C-0003', 25],
    ] as const)
      send('orderSave', { order: { id: '', customerId, repId: '', lines: line(qty), deliveryDate: '2027-01-20' } });
    db = { ...db };
    const mine = see('R-01');
    expect(mine.orders).toHaveLength(1);
    expect(mine.shipments).toEqual([]);
    expect(JSON.stringify(mine.others)).not.toMatch(/C-0003|price/);
    expect(promised(mine).get('P-1')).toBe(promised(db).get('P-1'));
    const item = db.products.find(p => p.id === 'P-1')!,
      day = '2027-01-20';
    expect(canPromise(mine, item, { day })).toEqual(canPromise(db, item, { day }));
    const cover = (b: DB) => {
      const { here, missing, old, road } = coverFor(b, { productId: 'P-1', qty: 30, day });
      return { here, missing, old, road: road.map(r => [r.ship.id, r.ship.eta, r.qty]) };
    };
    expect(cover(mine)).toEqual(cover(db));
    expect(cover(mine).road.length).toBe(1);
  });
});

describe('a rep enters what is about his own customers', () => {
  /** The same entry, once about somebody of his and once about somebody of the other rep. */
  const pairs = (): Record<string, (c: string, rep: string) => unknown> => {
    const lines = [{ productId: 'P-1', qty: 2, price: 100 }],
      who = new Map<string, Record<string, string>>();
    for (const [c, repId] of [
      ['C-0002', 'R-01'],
      ['C-0003', 'R-02'],
    ]) {
      const order = () => send('orderSave', { order: { id: '', customerId: c, repId, lines, deliveryDate: DAY } }),
        ready = order(),
        batchId = db.batches.find(b => b.qty === 60)!.id,
        lead1 = send('leadSave', { lead: lead({ repId, name: `محتمل ${c}`, phone: `050000${c.slice(2)}` }) });
      send('orderPick', { id: ready, picks: [{ productId: 'P-1', batchId, qty: 2 }] });
      who.set(c, {
        ready,
        order: order(),
        lead: lead1,
        quote: send('quoteSave', { quote: { id: '', customerId: c, repId, lines, validTo: DAY }, send: true }),
        visit: send('visitAdd', planned({ customerId: c, repId })),
        invoice: send('invoice', bill({ customerId: c, repId })),
      });
    }
    send('promoAdd', {
      ...{ id: 'PR-001', name: 'عرض', productIds: ['P-1'], discPct: 5, from: DAY, to: DAY },
      ...{ target: 'الكل', status: 'active', replies: [] },
    });
    const x = (c: string, k: string) => who.get(c)![k];
    return {
      invoice: c => bill({ customerId: c, items: lines }),
      creditNote: c => ({
        date: DAY,
        invoiceId: x(c, 'invoice'),
        lines: [{ batchId: db.invoices.find(i => i.id === x(c, 'invoice'))!.lines[0].batchId, qty: 1 }],
        reason: 'تالف',
        restock: false,
      }),
      quoteSave: c => ({ quote: { id: '', customerId: c, repId: '', lines, validTo: DAY }, send: true }),
      quoteClose: c => ({ id: x(c, 'quote'), reason: 'السعر أعلى' }),
      orderSave: c => ({ order: { id: '', customerId: c, repId: '', lines, deliveryDate: DAY } }),
      orderSplit: c => ({ id: x(c, 'order'), rest: [{ productId: 'P-1', qty: 1 }], deliveryDate: DAY }),
      orderCancel: c => ({ id: x(c, 'order'), reason: 'ألغى' }),
      orderBack: c => ({ id: x(c, 'ready'), note: 'كرتونة مبللة' }),
      orderPost: c => ({ id: x(c, 'ready'), payment: 'cash', channel: 'van' }),
      promoReply: c => ({ id: 'PR-001', customerId: c, reply: 'ordered' }),
      repCollect: c => take(50, { customerId: c }),
      customerSave: c => ({ id: c, patch: { phone: '0509999999', visitDays: [1, 3] } }),
      customerStatus: c => ({ id: c, status: 'hold' }),
      branchSave: c => ({
        branch: { id: '', customerId: c, name: 'فرع', city: '', district: '', manager: '', phone: '', grade: 'A', shelf: 'good' },
      }),
      leadSave: c => ({ lead: { ...db.leads.find(l => l.id === x(c, 'lead'))!, heat: 'warm' } }),
      leadLost: c => ({ id: x(c, 'lead'), reason: 'السعر' }),
      leadConvert: c => ({
        id: x(c, 'lead'),
        customer: customer('C-0009', { name: `حساب ${c}`, creditLimit: 0 }),
      }),
      visitAdd: c => planned({ customerId: c, repId: '' }),
      visitPlan: c => ({
        repId: '',
        date: DAY,
        visits: [{ customerId: c, kind: 'visit', goal: 'collect', plannedTime: '12:00' }],
      }),
      visitArrive: c => ({ id: x(c, 'visit') }),
      visitClose: c => ({ id: x(c, 'visit'), patch: { status: 'done', result: 'تم' } }),
      visitMove: c => ({ id: x(c, 'visit'), date: '2027-01-16', plannedTime: '10:00' }),
    };
  };
  /** These are about nobody that exists yet, or about himself. */
  const ALONE = ['customerAdd', 'optimiseRoute'];
  it('and nothing about those of another, whatever his role was given', () => {
    const made = pairs(),
      all = everything(),
      before = db;
    expect([...Object.keys(made), ...ALONE].sort()).toEqual(OPS.filter(isOwnOp).sort());
    for (const [t, p] of Object.entries(made)) {
      expect(mayAct(all, t), t).toBe(true);
      const go = (c: string) => {
        db = structuredClone(before);
        db.roles = db.roles.map(r => (r.id === 'rep' ? all : r));
        send(t, p(c, ''), one);
      };
      expect(() => go('C-0003'), t).toThrow(new NotAllowed(STRANGER));
      expect(() => go('C-0002'), t).not.toThrow();
      // Without a card he cannot do any of it
      expect(() => prepare(db, all, t, fromLog(toLog(p('C-0002', ''))), `${DAY}T10:00`), t).toThrow(/غير مربوط/);
    }
  });
  it('and nothing else that has to do with sales and money', () => {
    // A new operation shows up here: is it one that a rep can be given, though it shows or changes things of the whole company?
    expect(OPS.filter(t => mayAct(everything(), t) && !isOwnOp(t)).sort()).toEqual(
      [
        ...['attendanceSave', 'batchDates', 'batchMove', 'batchStatus', 'companySave', 'dispose', 'docRenew', 'docSave'],
        ...['employeeSave', 'leave', 'leaveAdd', 'minStock', 'orderPick', 'orderStart', 'payroll', 'payrollEdit', 'payrollNew'],
        ...['poAdd', 'poStatus', 'receiveShipment', 'shipmentDoc', 'shipmentDrop', 'shipmentMove', 'shipmentRecall'],
        ...['stockCancel', 'stockCount', 'stockOpening', 'stockPost', 'stockStart', 'supplierSave'],
      ].sort(),
    );
  });
  it('in his own name', () => {
    const order = send(
        'orderSave',
        {
          order: {
            id: '',
            customerId: 'C-0002',
            repId: 'R-02',
            lines: [{ productId: 'P-1', qty: 2, price: 100 }],
            deliveryDate: DAY,
          },
        },
        one,
      ),
      v = send('visitAdd', planned({ repId: 'R-02' }), one),
      l = send('leadSave', { lead: lead({ repId: 'R-02' }) }, one),
      inv = send('invoice', bill({ repId: 'R-02', channel: 'warehouse' }), one);
    expect(db.orders.find(o => o.id === order)!.repId).toBe('R-01');
    expect(db.visits.find(x => x.id === v)!.repId).toBe('R-01');
    expect(db.leads.find(x => x.id === l)!.repId).toBe('R-01');
    // Cash that he takes is with him, and never in the box of the office
    expect(db.invoices.find(i => i.id === inv)).toMatchObject({ repId: 'R-01', channel: 'van' });
    expect(repCash(db).get('R-01')).toBeCloseTo(517.5);
  });
  it('but not their prices, their credit, or whose they are', () => {
    const save = (patch: Partial<Customer>) => () => send('customerSave', { id: 'C-0002', patch }, one);
    for (const patch of [
      { creditLimit: 90000 },
      { termsDays: 90 },
      { status: 'active' },
      { status: 'hold' },
    ] as Partial<Customer>[])
      if (JSON.stringify(patch) !== '{"status":"active"}') expect(save(patch), JSON.stringify(patch)).toThrow();
    for (const patch of [
      { repId: 'R-02' },
      { priceList: 'key' },
      { minShelfPct: 10 },
      { name: 'اسم آخر' },
      { type: 'جملة' },
    ] as Partial<Customer>[])
      expect(save(patch), JSON.stringify(patch)).toThrow('هذه البيانات تُعدّل من المكتب');
    // The form sends the whole card back; what is the same is no change
    const c = db.customers.find(x => x.id === 'C-0002')!;
    save({ ...c, phone: '0501234567', lat: 24.71, lon: 46.71, pinned: true })();
    expect(db.customers.find(x => x.id === 'C-0002')).toMatchObject({ phone: '0501234567', pinned: true, creditLimit: 20000 });
  });
  it('and opens an account that waits for the office', () => {
    const id = send(
      'customerAdd',
      {
        ...customer('C-0002', {
          name: 'بقالة جديدة',
          type: 'هايبر ماركت',
          phone: '0533333333',
          priceList: 'key',
          creditLimit: 0,
        }),
        repId: 'R-02',
      },
      one,
    );
    const c = () => db.customers.find(x => x.name === 'بقالة جديدة')!;
    expect(c()).toMatchObject({ repId: 'R-01', status: 'new', creditLimit: 0, termsDays: 0, minShelfPct: 66 });
    expect(c().id).toBe('C-0004'); // the number that his screen thought of was taken
    void id;
    // A name with a slip in it can be put right until then
    send('customerSave', { id: 'C-0004', patch: { name: 'بقالة الحي' } }, one);
    send('customerStatus', { id: 'C-0004', status: 'active', creditLimit: 5000, termsDays: 15 });
    expect(() => send('customerSave', { id: 'C-0004', patch: { name: 'اسم ثالث' } }, one)).toThrow(/من المكتب/);
    // Cash is fine from the first day, credit is not
    expect(() => send('customerAdd', { ...customer('C-0009', { name: 'آخر', creditLimit: 9000 }) }, one)).toThrow(NotAllowed);
  });
  it('and hears that a customer is known already, but not with whom', () => {
    send('customerSave', { id: 'C-0003', patch: { phone: '0555 123 456', vatNo: '311111111100003' } });
    const add =
      (x: Partial<Customer>, who = one) =>
      () =>
        send('customerAdd', customer('C-0009', { name: 'محل', phone: '', creditLimit: 0, ...x }), who);
    for (const x of [{ phone: '+966 555123456' }, { phone: '٠٥٥٥١٢٣٤٥٦' }, { vatNo: '311111111100003' }])
      expect(add(x), JSON.stringify(x)).toThrow('هذا العميل مسجل في النظام عند غيرك. راجع الإدارة');
    expect(add({ phone: '0555123457' })).not.toThrow();
    expect(() => send('leadSave', { lead: lead({ phone: '00966555123456' }) }, one)).toThrow(/عند غيرك/);
    send('leadSave', { lead: lead({ phone: '0555123456' }) }, two);
  });
  it('and opens the pages of his work', () => {
    const role = repRole();
    for (const page of ['/my', '/my/customers/C-0002', '/sales/orders', '/customers', '/distribution/visits', '/account'])
      expect(mayOpen(role, page), page).toBe(true);
    for (const page of ['/finance', '/settings', '/hr', '/purchasing', '/reports', '/'])
      expect(mayOpen(role, page), page).toBe(mayTry(role, `${page.slice(1) || 'dashboard'}.view`));
    // His part of the system is his alone, also for the manager
    expect(
      mayOpen(
        db.roles.find(r => r.id === 'admin'),
        '/my',
      ),
    ).toBe(false);
  });
});

describe('money that a rep takes', () => {
  it('pays the oldest invoices first and stays with him until the office has it', () => {
    db = working();
    const due = custBalances(db).get('C-0002')!,
      left = outstanding(db),
      open = db.invoices
        .filter(i => i.customerId === 'C-0002' && left.get(i.id)! > 0)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      amount = left.get(open[0].id)! + 100;
    const id = send('repCollect', take(amount, { repId: 'R-02', memo: 'دفعة' }), one),
      v = db.vouchers.find(x => x.id === id)!;
    expect(v).toMatchObject({
      kind: 'receipt',
      partyId: 'C-0002',
      repId: 'R-01',
      cashAccount: ACC.repCash,
      unallocated: 0,
      date: DAY,
    });
    expect(v.allocations).toEqual([
      { docId: open[0].id, amount: left.get(open[0].id) },
      { docId: open[1].id, amount: 100 },
    ]);
    expect(custBalances(db).get('C-0002')).toBeCloseTo(due - amount);
    const cash = repCash(db).get('R-01')!;
    expect(cash).toBeCloseTo(amount);
    // The office takes it from him. The receipt of the customer cannot be called off after that
    const box = bal(db, ACC.cash);
    send('repSettle', { repId: 'R-01' });
    expect(repCash(db).get('R-01') ?? 0).toBe(0);
    expect(bal(db, ACC.cash)).toBeCloseTo(box + cash);
    expect(() => send('cancelVoucher', { id, reason: 'خطأ' })).toThrow(/سلّم المندوب/);
  });
  it('can be for one invoice, on a card, or a cheque', () => {
    db = working();
    const inv = db.invoices.find(i => i.customerId === 'C-0002' && !i.opening)!;
    send('repCollect', take(200, { allocations: [{ docId: inv.id, amount: 200 }] }), one);
    expect(db.vouchers.at(-1)!.allocations).toEqual([{ docId: inv.id, amount: 200 }]);
    const mada = bal(db, ACC.mada);
    send('repCollect', take(300, { method: 'mada' }), one);
    expect(bal(db, ACC.mada)).toBeCloseTo(mada + 300);
    expect(() => send('repCollect', take(400, { method: 'cheque' }), one)).toThrow();
    send('repCollect', take(400, { method: 'cheque', chequeNo: '12', chequeBank: 'الراجحي', chequeDue: '2027-02-01' }), one);
    expect(db.vouchers.at(-1)).toMatchObject({ method: 'cheque', chequeStatus: 'collecting', repId: 'R-01' });
    // Only the cash is on him
    expect(repCash(db).get('R-01')).toBeCloseTo(200);
    expect(() => send('repCollect', take(10, { allocations: [{ docId: 'INV-999', amount: 10 }] }), one)).toThrow(/لا يخص/);
    expect(() => send('repCollect', take(1e6, { allocations: [{ docId: inv.id, amount: 1e6 }] }), one)).toThrow(
      /أكبر من المتبقي/,
    );
  });
  it('that is more than he owes is kept for his next invoice', () => {
    const due = custBalances(db).get('C-0002')!;
    send('repCollect', take(due + 250), one);
    expect(db.vouchers.at(-1)).toMatchObject({ unallocated: 250 });
    expect(custBalances(db).get('C-0002')).toBeCloseTo(0);
    expect(custAdvances(db).get('C-0002')).toBeCloseTo(-250);
    expect(custAdvances(see('R-01')).get('C-0002')).toBeCloseTo(-250);
  });
  it('with an order goes the same way', () => {
    const order = {
        id: '',
        customerId: 'C-0002',
        repId: '',
        lines: [{ productId: 'P-1', qty: 2, price: 100 }],
        deliveryDate: DAY,
      },
      id = send('orderSave', { order }, one);
    send('orderPick', { id, picks: [{ productId: 'P-1', batchId: db.batches[0].id, qty: 2 }] }, { role: 'warehouse' });
    send('orderPost', { id, payment: 'cash', channel: 'van' }, one);
    expect(repCash(db).get('R-01')).toBeCloseTo(230);
    // An order that the office wrote for another rep is not one to take cash for
    const other = send('orderSave', { order: { ...order, repId: 'R-02' } });
    send('orderPick', { id: other, picks: [{ productId: 'P-1', batchId: db.batches[0].id, qty: 2 }] }, { role: 'warehouse' });
    expect(() => send('orderPost', { id: other, payment: 'cash', channel: 'van' }, one)).toThrow(/باسم مندوب آخر/);
  });
});

describe('a day on the road', () => {
  const stop = (x: object = {}) => ({ customerId: 'C-0002', kind: 'visit', goal: 'order', plannedTime: '09:00', ...x }),
    day = (visits: object[], date = DAY) => ({ repId: '', date, visits });
  it('is planned in one go', () => {
    const l = send('leadSave', { lead: lead() }, one);
    send('visitPlan', day([stop(), stop({ customerId: '', leadId: l, goal: 'open', plannedTime: '10:00' })]), one);
    expect(db.visits.map(v => [v.id, v.repId, v.date, v.status, v.plannedTime])).toEqual([
      ['VS-2027-00001', 'R-01', DAY, 'planned', '09:00'],
      ['VS-2027-00002', 'R-01', DAY, 'planned', '10:00'],
    ]);
    expect(() => send('visitPlan', day([stop(), stop()]), one)).toThrow(/مكرر/);
    expect(() => send('visitPlan', day([stop()], '2027-01-13'), one)).toThrow(/مضى/);
    expect(() => send('visitPlan', day([]), one)).toThrow();
    // The office plans for any of them
    send('visitPlan', { ...day([stop({ customerId: 'C-0003' })], '2027-01-16'), repId: 'R-02' }, { role: 'sales_manager' });
    expect(db.visits.at(-1)).toMatchObject({ repId: 'R-02', date: '2027-01-16' });
  });
  it('knows when he came in and where he was', () => {
    send('visitPlan', day([stop(), stop({ goal: 'collect', branchId: '', customerId: 'C-0002', leadId: '' })].slice(0, 1)), one);
    const id = db.visits[0].id,
      spot = { lat: 24.7001, lon: 46.7002, m: 18 };
    send('visitArrive', { id, spot }, one, `${DAY}T09:12`);
    expect(db.visits[0]).toMatchObject({ status: 'next', arrived: '09:12', spot });
    expect(() => send('visitArrive', { id }, one, `${DAY}T09:20`)).toThrow(/من قبل/);
    // The order that he writes there closes the visit, and he can still say how it went
    const lines = [{ productId: 'P-1', qty: 2, price: 100 }];
    send(
      'orderSave',
      { order: { id: '', customerId: 'C-0002', repId: '', lines, deliveryDate: DAY }, visitId: id },
      one,
      `${DAY}T09:30`,
    );
    expect(db.visits[0]).toMatchObject({ status: 'done', arrived: '09:12', checkIn: '09:30' });
    send(
      'visitClose',
      { id, patch: { status: 'done', result: 'طلب بضاعة', action: 'توصيل', nextDate: '2027-01-18' } },
      one,
      `${DAY}T09:40`,
    );
    expect(db.visits[0]).toMatchObject({ status: 'done', result: 'طلب بضاعة', nextDate: '2027-01-18', arrived: '09:12' });
    expect(() => send('visitClose', { id, patch: { status: 'done', result: 'مرة ثانية' } }, one)).toThrow(/من قبل/);
    // A sale keeps the place that he told, and the manager sees it
    expect(db.visits[0].spot).toEqual(spot);
  });
  it('takes a visit of yesterday that he does today, but not one of tomorrow', () => {
    send('visitPlan', day([stop()], DAY), one);
    send('visitPlan', day([stop({ plannedTime: '10:00' })], '2027-01-16'), one);
    const [a, b] = db.visits.map(v => v.id);
    expect(() => send('visitArrive', { id: b }, one)).toThrow(/لم يأت بعد/);
    newDay('2027-01-15');
    send('visitArrive', { id: a }, one, '2027-01-15T10:00');
    newDay(DAY);
    expect(db.visits.find(v => v.id === a)).toMatchObject({ date: '2027-01-15', arrived: '10:00' });
  });
  it('is put in the shortest order from where he stands', () => {
    send('customerAdd', customer('C-0010', { lat: 24.9, lon: 46.7 }));
    send('customerAdd', customer('C-0011', { lat: 24.8, lon: 46.7 }));
    send(
      'visitPlan',
      day([stop(), stop({ customerId: 'C-0010', plannedTime: '10:00' }), stop({ customerId: 'C-0011', plannedTime: '11:00' })]),
      one,
    );
    const way = () =>
      db.visits
        .filter(v => v.date === DAY)
        .sort((a, b) => a.plannedTime.localeCompare(b.plannedTime))
        .map(v => v.customerId);
    send('optimiseRoute', { repId: '', from: { lat: 25, lon: 46.7 } }, one);
    expect(way()).toEqual(['C-0010', 'C-0011', 'C-0002']);
    send('optimiseRoute', { repId: '', from: { lat: 24.6, lon: 46.7 } }, one);
    expect(way()).toEqual(['C-0002', 'C-0011', 'C-0010']);
  });
});

it('gives nothing to an account of a rep without a card, and says why', () => {
  expect(scopeOf(db, '').customers.size).toBe(0);
  expect(() =>
    send('orderSave', { order: { id: '', customerId: 'C-0002', repId: '', lines: [], deliveryDate: DAY } }, { role: 'rep' }),
  ).toThrow();
  expect(() => send('visitAdd', planned(), { role: 'rep' })).toThrow(
    'حسابك غير مربوط ببطاقة مندوب. يربطه المدير من صفحة المستخدمين',
  );
});
