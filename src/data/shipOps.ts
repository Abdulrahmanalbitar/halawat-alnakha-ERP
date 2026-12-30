import type {
  Bill,
  CostLine,
  DB,
  PayMethod,
  PurchaseOrder,
  Shipment,
  ShipCount,
  ShipDoc,
  ShipEvent,
  StageKey,
  Truck,
} from './types';
import { ACC, applyAdvance, cancelBill, postBill, postVoucher, receiveShipment, spreadLate } from './engine';
import { find, freeId, type Run } from './opsKit';
import { PAPER_STATE, STOPS, isLoading, sellerOf } from '../lib/shipments';
import { arCartons } from '../lib/ar';
import { r2, sumBy } from '../lib/num';

/** What the loading form writes. The screen works out the figures, and the log keeps them as they were saved. */
export type ShipDraft = Pick<
  Shipment,
  | 'poIds'
  | 'supplierId'
  | 'origin'
  | 'departDate'
  | 'eta'
  | 'etaTime'
  | 'truckSy'
  | 'truckSa'
  | 'stages'
  | 'progress'
  | 'reeferSet'
  | 'pallets'
  | 'docs'
  | 'goodsUsd'
  | 'rate'
  | 'weightKg'
  | 'cartons'
  | 'note'
> & { id?: string; status: 'planned' | 'loading' };
export interface Departure {
  id: string;
  /** Date and time, such as 2027-01-14T10:30. */
  at: string;
  /** The invoice of each supplier for his goods on the truck, and what is taken off it from money he was paid before. */
  bills: { supplierId: string; ref: string; dueDate: string; usd: number; sar: number; advance: number }[];
  /** What was ordered and stayed behind, as new orders. */
  rest?: Omit<PurchaseOrder, 'id'>[];
  seal?: string;
}
export interface Move {
  id: string;
  /** Arrival at a stop. An earlier stop than the present one is a correction: the later ones lose their time. */
  stop?: { key: StageKey; at: string };
  status?: Shipment['status'];
  progress?: number;
  eta?: string;
  etaTime?: string;
  truckSy?: Truck;
  truckSa?: Truck;
  event: ShipEvent;
}
/**
 * One paper of a carrier or a clearing agent, with the costs written on it. Each cost becomes a bill of its own, because the VAT paid
 * at customs and the VAT on local fees go to different lines of the tax return.
 */
export interface CostEntry {
  id: string;
  partyId: string;
  ref: string;
  date: string;
  dueDate: string;
  /** Amounts in riyals; `amountFx` is what the paper says when it is in dollars. */
  lines: (Pick<CostLine, 'key' | 'label' | 'basis'> & Pick<Bill, 'amount' | 'vat' | 'currency' | 'amountFx' | 'importVat'>)[];
  /** Paid on the spot from this account. */
  pay?: { account: string; method: PayMethod; ref?: string };
}

const setOrders = (db: DB, s: Shipment, status: PurchaseOrder['status']) => {
  for (const po of db.pos) if (po.shipmentId === s.id) po.status = status;
};
const onTheRoad = (db: DB, id: string) => {
  const s = find(db.shipments, id, 'الشحنة');
  if (isLoading(s)) throw new Error('الشحنة لم تنطلق بعد');
  if (s.status === 'delivered') throw new Error('الشحنة مستلمة');
  return s;
};
const riyal = (n: number) => `${n.toLocaleString('en-US')} ر.س`;

export const SHIP_OPS: Record<string, Run> = {
  /** Opens a shipment, or changes one that is still at the factory. */
  shipmentSave(db, p: { shipment: ShipDraft }, { today, time }) {
    const { id: known, docs, stages, ...d } = p.shipment,
      old = known ? find(db.shipments, known, 'الشحنة') : undefined;
    if (old && !isLoading(old)) throw new Error('انطلقت الشحنة، تراجع عن الانطلاق قبل تعديل حمولتها');
    // The number of a shipment that was dropped after its bills were taken back stays with those bills
    const taken = [...db.shipments, ...db.bills.flatMap(b => (b.shipmentId ? [{ id: b.shipmentId }] : []))],
      id = known ?? freeId(taken, `SH-${today.slice(0, 4)}`, 3);
    for (const poId of d.poIds) {
      const on = find(db.pos, poId, `أمر الشراء ${poId}`).shipmentId;
      if (on && on !== id) throw new Error(`أمر الشراء ${poId} محمّل على الشحنة ${on}`);
    }
    const trip = stages.map(s => ({ ...s, actual: old?.stages.find(o => o.key === s.key)?.actual }));
    // A departure can be taken back while the truck is on its way: it stays where it was last seen
    const seen = trip.some((x, i) => i > 0 && x.actual);
    if (old) Object.assign(old, d, { stages: trip, progress: seen ? old.progress : d.progress });
    else
      db.shipments.unshift({
        ...d,
        id,
        stages: trip,
        docs,
        cur: 0,
        costs: [],
        events: [{ time: `${today}T${time}`, text: 'فتح ملف الشحنة', kind: 'info' }],
      });
    for (const po of db.pos)
      if (d.poIds.includes(po.id)) Object.assign(po, { shipmentId: id, status: 'loading' });
      else if (po.shipmentId === id) Object.assign(po, { shipmentId: undefined, status: 'approved' });
    return {
      ref: id,
      message: old ? `تم حفظ الشحنة ${id}` : `تم فتح الشحنة ${id}`,
      log: [old ? 'تعديل شحنة' : 'فتح شحنة', 'شحنة', id, `${d.origin}، ${arCartons(d.cartons)}`],
    };
  },
  shipmentDrop(db, p: { id: string }) {
    const s = find(db.shipments, p.id, 'الشحنة');
    if (!isLoading(s)) throw new Error('انطلقت الشحنة ولا يمكن حذفها');
    if (s.costs.length) throw new Error('على الشحنة مصاريف مسجلة، استبعدها أولاً');
    for (const po of db.pos) if (po.shipmentId === s.id) Object.assign(po, { shipmentId: undefined, status: 'approved' });
    db.shipments = db.shipments.filter(x => x !== s);
    return { message: `تم حذف الشحنة ${s.id}`, log: ['حذف شحنة', 'شحنة', s.id, s.origin] };
  },
  /** The truck leaves the factory: from here the goods are ours, so the suppliers' invoices are booked as goods in transit. */
  shipmentLeave(db, p: Departure) {
    const s = find(db.shipments, p.id, 'الشحنة'),
      date = p.at.slice(0, 10);
    if (!isLoading(s)) throw new Error('الشحنة انطلقت من قبل');
    s.billIds = p.bills.map(b => {
      const { id } = postBill(db, {
        supplierId: b.supplierId,
        date,
        dueDate: b.dueDate,
        ref: b.ref,
        desc: `بضاعة الشحنة ${s.id}`,
        amount: b.sar,
        vat: 0,
        currency: 'USD',
        amountFx: b.usd,
        shipmentId: s.id,
        debitAccount: ACC.transit,
        user: db.me.name,
      });
      if (b.advance) applyAdvance(db, id, b.advance, date);
      return id;
    });
    // An item that had no factory yet now has one
    for (const x of s.pallets) db.products.find(y => y.id === x.productId)!.supplierId ||= sellerOf(db, s, x);
    s.stages[0].actual = p.at;
    // A departure that was taken back and entered again: the truck stays where it had been seen
    s.cur = s.stages.reduce((n, x, i) => (x.actual ? i : n), 0);
    s.status = s.cur ? STOPS[s.stages[s.cur].key].status : 'in_transit';
    Object.assign(s, { departDate: date, seal: p.seal });
    setOrders(db, s, 'shipped');
    for (const po of p.rest ?? []) db.pos.unshift({ ...po, id: freeId(db.pos, `PO-${date.slice(0, 4)}`, 4) });
    s.events.push({
      time: p.at,
      text: `انطلقت الشاحنة من ${s.stages[0].place}${p.seal ? `، ختم الرصاص ${p.seal}` : ''}`,
      kind: 'ok',
    });
    const total = sumBy(p.bills, b => b.sar);
    return {
      message: `انطلقت الشحنة ${s.id}`,
      log: ['انطلاق شحنة', 'شحنة', s.id, total ? `بضاعة بقيمة ${riyal(total)}` : 'بدون فاتورة بضاعة'],
    };
  },
  /** Takes a departure back, with the suppliers' invoices it booked, so that the load or its prices can be corrected. */
  shipmentRecall(db, p: { id: string; reason: string }, { today, time }) {
    const s = onTheRoad(db, p.id);
    for (const id of s.billIds ?? []) cancelBill(db, id, p.reason, today);
    s.stages[0].actual = undefined;
    Object.assign(s, { billIds: undefined, status: 'loading', cur: 0 });
    setOrders(db, s, 'loading');
    db.pos = db.pos.filter(o => !(o.restOf && s.poIds.includes(o.restOf) && o.status === 'approved' && !o.shipmentId));
    s.events.push({ time: `${today}T${time}`, text: `التراجع عن الانطلاق: ${p.reason}`, kind: 'warn' });
    return { message: 'عادت الشحنة إلى التحميل', log: ['تراجع عن انطلاق شحنة', 'شحنة', s.id, p.reason] };
  },
  /** Where the truck is now, when it should arrive, and who drives it. */
  shipmentMove(db, p: Move) {
    const { id, stop, event, ...set } = p,
      s = stop || set.status ? onTheRoad(db, id) : find(db.shipments, id, 'الشحنة');
    if (stop) {
      const at = s.stages.findIndex(x => x.key === stop.key);
      if (at < 0) throw new Error('المحطة ليست على طريق هذه الشحنة');
      s.cur = at;
      s.stages.forEach((x, i) => i >= at && (x.actual = i === at ? stop.at : undefined));
    }
    Object.assign(s, Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)));
    s.events.push(event);
    return { message: event.text, log: ['تحديث شحنة', 'شحنة', s.id, event.text] };
  },
  shipmentDoc(db, p: { id: string; doc: ShipDoc }) {
    const s = find(db.shipments, p.id, 'الشحنة'),
      old = s.docs.find(d => d.key === p.doc.key);
    if (old) Object.assign(old, p.doc);
    else s.docs.push(p.doc);
    if (p.doc.key === 'customs') s.declarationNo = p.doc.ref;
    return {
      message: `تم حفظ ${p.doc.label}`,
      log: [
        'مستند شحنة',
        'شحنة',
        s.id,
        `${p.doc.label}: ${[PAPER_STATE[p.doc.status].label, p.doc.ref].filter(Boolean).join(' ')}`,
      ],
    };
  },
  /** Costs of the trip with the paper they came on. Once the goods are on the shelves they raise what the goods cost. */
  shipmentCost(db, p: CostEntry) {
    const s = find(db.shipments, p.id, 'الشحنة'),
      party = find(db.suppliers, p.partyId, 'المورد'),
      { ref, date, dueDate } = p,
      bills = p.lines.map(({ key, label, basis, ...x }) => {
        const b = postBill(db, {
          ...x,
          supplierId: party.id,
          ref,
          date,
          dueDate,
          desc: `${label} للشحنة ${s.id}`,
          shipmentId: s.id,
          debitAccount: ACC.transit,
          user: db.me.name,
        });
        s.costs.push({
          key,
          label,
          basis,
          amount: b.amount,
          currency: 'SAR',
          partyId: party.id,
          billId: b.id,
          ...(x.importVat ? { vatRecoverable: b.vat } : {}),
        });
        if (s.status === 'delivered')
          spreadLate(db, s, { label, basis }, b.amount, date > s.deliveredDate! ? date : s.deliveredDate!, db.me.name);
        return b;
      }),
      names = p.lines.map(l => l.label).join('، ');
    if (p.pay)
      postVoucher(db, {
        kind: 'payment',
        date,
        partyType: 'supplier',
        partyId: party.id,
        partyName: party.name,
        method: p.pay.method,
        cashAccount: p.pay.account,
        amount: sumBy(bills, b => b.amount + b.vat),
        allocations: bills.map(b => ({ docId: b.id, amount: r2(b.amount + b.vat) })),
        memo: `${names} للشحنة ${s.id}`,
        ref: p.pay.ref,
        user: db.me.name,
      });
    return {
      ref: bills[0].id,
      message: `تم تسجيل ${names}`,
      log: ['مصروف شحنة', 'شحنة', s.id, `${names}: ${riyal(sumBy(bills, b => b.amount))}، ${party.name}`],
    };
  },
  shipmentCostDrop(db, p: { id: string; billId: string; reason: string }, { today }) {
    const s = find(db.shipments, p.id, 'الشحنة'),
      lines = s.costs.filter(c => c.billId === p.billId),
      names = lines.map(c => c.label).join('، ');
    if (!lines.length) throw new Error('المصروف غير موجود على هذه الشحنة');
    cancelBill(db, p.billId, p.reason, today);
    s.costs = s.costs.filter(c => !lines.includes(c));
    if (s.status === 'delivered') for (const c of lines) spreadLate(db, s, c, -c.amount, today, db.me.name);
    return { message: `تم استبعاد ${names}`, log: ['استبعاد مصروف شحنة', 'شحنة', s.id, `${names}: ${p.reason}`] };
  },
  /** The goods go from the truck to the shelves, as they were counted or, without a count, as they were loaded. */
  receiveShipment(db, p: { id: string; date?: string; time?: string; count?: ShipCount }, { today, time }) {
    const s = find(db.shipments, p.id, 'الشحنة'),
      date = p.date ?? today,
      at = `${date}T${p.time ?? time}`,
      last = s.stages.at(-1)!;
    if (isLoading(s)) throw new Error('الشحنة لم تنطلق بعد');
    last.actual = at;
    const value = receiveShipment(db, s.id, date, db.me.name, p.count),
      good = p.count ? sumBy(p.count.lines, l => l.cartons) : s.cartons,
      lost = p.count ? sumBy(p.count.lines, l => l.lost) : 0;
    setOrders(db, s, 'received');
    s.events.push({
      time: at,
      text: `استلام ${arCartons(good, 'of')} في المستودع${lost ? `، والناقص والتالف ${arCartons(lost)}` : ''}`,
      kind: lost ? 'warn' : 'ok',
    });
    return {
      message: `دخلت ${arCartons(good)} من ${s.id} إلى المستودع`,
      log: ['استلام شحنة', 'شحنة', s.id, `قيمة واصلة ${riyal(value)}`],
    };
  },

  // ---------- suppliers' bills ----------
  /** Uses money that a supplier was paid ahead of time on one of his bills. */
  advanceApply(db, p: { billId: string; amount: number }, { today }) {
    const b = find(db.bills, p.billId, 'الفاتورة');
    applyAdvance(db, b.id, p.amount, today);
    return {
      message: `تم خصم ${riyal(p.amount)} من الدفعة المقدمة`,
      log: ['خصم دفعة مقدمة', 'فاتورة مورد', b.id, riyal(p.amount)],
    };
  },
  billCancel(db, p: { id: string; reason: string }, { today }) {
    const b = find(db.bills, p.id, 'الفاتورة');
    if (b.shipmentId) throw new Error(`الفاتورة من مصاريف الشحنة ${b.shipmentId}، تُستبعد من ملفها`);
    if (db.batches.some(x => x.shipmentId === b.id)) throw new Error('دخلت بضاعة هذه الفاتورة المستودع، لا يمكن إلغاؤها');
    cancelBill(db, b.id, p.reason, today);
    return { message: `تم إلغاء الفاتورة ${b.id} بقيد عكسي`, log: ['إلغاء فاتورة مورد', 'فاتورة مورد', b.id, p.reason] };
  },
};
