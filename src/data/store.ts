import { create } from 'zustand';
import type { DB, AuditEntry, Promotion, Customer, PurchaseOrder, JLine, LeaveRequest } from './types';
import { buildDB } from './seed/build';
import {
  postInvoice,
  postVoucher,
  cancelVoucher,
  clearCheque,
  postCreditNote,
  disposeBatch,
  receiveShipment,
  postJE,
  reverseJE,
  postBill,
  nextSeq,
  CURRENT_USER,
  ACC,
  partyBalances,
  type VoucherInput,
} from './engine';
import { TODAY, addDays } from '../lib/dates';
import { r2, sumBy, pad } from '../lib/num';
import { bestOrder } from '../lib/route';

/**
 * Event-sourced demo store: the seed is rebuilt deterministically on every load and the user's own
 * actions are kept as a small operation log in localStorage, then replayed. Replace this module with
 * API calls when the backend is ready; the pages only use useDB() and act().
 */
export interface Op {
  t: string;
  at: string;
  p: any;
}
const KEY = 'hn-erp-ops-v1';
const loadOps = (): Op[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
};
const saveOps = (ops: Op[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ops));
  } catch {
    /* storage may be blocked in a sandbox */
  }
};

const nowTime = () => {
  const d = new Date();
  return `${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
};
function audit(db: DB, action: string, entity: string, ref: string, detail: string, at: string) {
  const e: AuditEntry = {
    id: `AU-${pad(9500 + db.audit.length, 5)}`,
    time: at,
    user: CURRENT_USER,
    action,
    entity,
    ref,
    detail,
    ip: '10.0.0.21',
  };
  db.audit.unshift(e);
}

export type ActResult = { ok: true; ref?: string; message?: string } | { ok: false; error: string };

/** Re-sequences the visits a rep has left today by the shortest route from where he is now. */
function optimiseRoute(db: DB, repId: string) {
  const rep = db.reps.find(r => r.id === repId)!;
  const open = db.visits.filter(v => v.repId === repId && (v.status === 'next' || v.status === 'planned'));
  const best = bestOrder(
    rep,
    open.map(v => {
      const c = db.customers.find(x => x.id === v.customerId)!;
      return { lat: c.lat, lon: c.lon, v };
    }),
  );
  const times = open.map(v => v.plannedTime).sort();
  const done = db.visits.filter(v => !open.includes(v));
  db.visits = [
    ...done,
    ...best.map((b, i) => ({ ...b.v, plannedTime: times[i], status: (i ? 'planned' : 'next') as 'planned' | 'next' })),
  ];
}

function applyOp(db: DB, op: Op): { ref?: string; message?: string } {
  const p = op.p;
  switch (op.t) {
    case 'invoice': {
      const inv = postInvoice(db, { ...p, user: CURRENT_USER });
      audit(
        db,
        'إصدار فاتورة',
        'فاتورة',
        inv.id,
        `مبلغ ${inv.total.toLocaleString('en-US')} ر.س وإرسالها لزاتكا (${inv.kind === 'standard' ? 'اعتماد' : 'إبلاغ'})`,
        op.at,
      );
      return { ref: inv.id, message: `تم إصدار الفاتورة ${inv.id}` };
    }
    case 'voucher': {
      const v = postVoucher(db, { ...(p as VoucherInput), user: CURRENT_USER });
      audit(
        db,
        'ترحيل سند',
        v.kind === 'receipt' ? 'سند قبض' : 'سند صرف',
        v.id,
        `${v.partyName}: ${v.amountSar.toLocaleString('en-US')} ر.س`,
        op.at,
      );
      return { ref: v.id, message: `تم ترحيل ${v.kind === 'receipt' ? 'سند القبض' : 'سند الصرف'} ${v.id}` };
    }
    case 'cancelVoucher':
      cancelVoucher(db, p.id, p.reason, p.date ?? TODAY);
      audit(db, 'إلغاء سند بقيد عكسي', 'سند', p.id, p.reason, op.at);
      return { message: 'تم إلغاء السند بقيد عكسي' };
    case 'clearCheque':
      clearCheque(db, p.id, p.date ?? TODAY);
      audit(db, 'تحصيل شيك', 'شيك', p.id, 'إيداع في البنك الأهلي', op.at);
      return { message: 'تم تحصيل الشيك' };
    case 'creditNote': {
      const cn = postCreditNote(db, { ...p, user: CURRENT_USER });
      audit(db, 'إشعار دائن', 'مرتجع', cn.id, p.reason, op.at);
      return { ref: cn.id, message: `تم إصدار الإشعار الدائن ${cn.id}` };
    }
    case 'dispose': {
      const v = disposeBatch(db, p.batchId, p.qty, p.reason, p.date ?? TODAY);
      audit(db, 'إتلاف بضاعة', 'دفعة', p.batchId, `${p.qty} كرتونة بقيمة ${v.toLocaleString('en-US')} ر.س`, op.at);
      return { message: 'تم تسجيل الإتلاف وقيده' };
    }
    case 'batchStatus': {
      const b = db.batches.find(x => x.id === p.id)!;
      b.status = p.status;
      audit(db, 'تغيير حالة دفعة', 'دفعة', b.lot, p.status, op.at);
      return { message: 'تم تحديث حالة الدفعة' };
    }
    case 'receiveShipment': {
      const val = receiveShipment(db, p.id, p.date ?? TODAY, CURRENT_USER);
      audit(db, 'استلام شحنة', 'شحنة', p.id, `قيمة واصلة ${val.toLocaleString('en-US')} ر.س`, op.at);
      return { message: `تم استلام ${p.id} وإنشاء الدفعات` };
    }
    case 'zatcaResubmit': {
      const i = db.invoices.find(x => x.id === p.id)!;
      i.zatca.status = i.kind === 'standard' ? 'cleared' : 'reported';
      i.zatca.error = undefined;
      audit(db, 'إعادة إرسال لزاتكا', 'فاتورة', i.id, 'تم القبول', op.at);
      return { message: 'تم قبول الفاتورة من زاتكا' };
    }
    case 'customerStatus': {
      const c = db.customers.find(x => x.id === p.id)!;
      c.status = p.status;
      if (p.creditLimit !== undefined) c.creditLimit = p.creditLimit;
      audit(db, 'تعديل حالة عميل', 'عميل', c.id, p.status, op.at);
      return { message: 'تم تحديث العميل' };
    }
    case 'customerAdd': {
      const c = p as Customer;
      db.customers.push(c);
      audit(db, 'إضافة عميل', 'عميل', c.id, c.name, op.at);
      return { ref: c.id, message: `تمت إضافة ${c.name}` };
    }
    case 'promoAdd': {
      const pr = p as Promotion;
      db.promotions.unshift(pr);
      audit(db, 'إنشاء عرض', 'عرض', pr.id, pr.name, op.at);
      return { ref: pr.id, message: 'تم إنشاء العرض' };
    }
    case 'promoEnd': {
      const pr = db.promotions.find(x => x.id === p.id)!;
      pr.status = 'ended';
      pr.to = TODAY;
      audit(db, 'إيقاف عرض', 'عرض', pr.id, pr.name, op.at);
      return { message: 'تم إيقاف العرض' };
    }
    case 'priceUpdate': {
      const pr = db.products.find(x => x.id === p.id)!;
      Object.assign(pr, { priceKey: p.priceKey, priceWholesale: p.priceWholesale, priceRetail: p.priceRetail });
      audit(db, 'تعديل أسعار', 'صنف', pr.id, `جملة ${p.priceWholesale} تجزئة ${p.priceRetail}`, op.at);
      return { message: `تم تحديث أسعار ${pr.name}` };
    }
    case 'orderStatus': {
      const o = db.orders.find(x => x.id === p.id)!;
      o.status = p.status;
      audit(db, 'تحديث طلب بيع', 'طلب', o.id, p.status, op.at);
      return { message: 'تم تحديث الطلب' };
    }
    case 'orderInvoice': {
      const o = db.orders.find(x => x.id === p.id)!;
      const c = db.customers.find(x => x.id === o.customerId)!;
      const inv = postInvoice(db, {
        date: TODAY,
        time: p.time,
        customerId: o.customerId,
        repId: o.repId,
        channel: 'warehouse',
        payment: c.creditLimit > 0 && c.status === 'active' ? 'credit' : 'cash',
        items: o.lines,
        user: CURRENT_USER,
        note: `من الطلب ${o.id}`,
      });
      o.status = 'delivered';
      audit(db, 'تحويل طلب لفاتورة', 'فاتورة', inv.id, o.id, op.at);
      return { ref: inv.id, message: `تم إصدار الفاتورة ${inv.id} من الطلب` };
    }
    case 'quoteToOrder': {
      const q = db.quotes.find(x => x.id === p.id)!;
      const c = db.customers.find(x => x.id === q.customerId)!;
      q.status = 'accepted';
      const id = `SO-${TODAY.slice(0, 4)}-${pad(Math.max(...db.orders.map(o => Number(o.id.slice(-4)))) + 1, 4)}`;
      db.orders.unshift({
        id,
        date: TODAY,
        customerId: q.customerId,
        repId: c.repId || 'R-06',
        lines: q.lines,
        deliveryDate: addDays(TODAY, 1),
        status: 'new',
      });
      audit(db, 'تحويل عرض لطلب', 'طلب', id, q.id, op.at);
      return { ref: id, message: `تم إنشاء الطلب ${id}` };
    }
    case 'poStatus': {
      const po = db.pos.find(x => x.id === p.id)!;
      po.status = p.status;
      if (p.status === 'approved') po.approvedBy = CURRENT_USER;
      audit(db, 'تحديث أمر شراء', 'أمر شراء', po.id, p.status, op.at);
      return { message: 'تم تحديث أمر الشراء' };
    }
    case 'poAdd': {
      const po = p as PurchaseOrder;
      db.pos.unshift(po);
      audit(db, 'إنشاء أمر شراء', 'أمر شراء', po.id, `${po.lines.length} أصناف`, op.at);
      return { ref: po.id, message: `تم إنشاء ${po.id}` };
    }
    case 'journal': {
      const je = postJE(db, {
        date: p.date,
        memo: p.memo,
        source: { kind: 'manual' },
        lines: p.lines as JLine[],
        user: CURRENT_USER,
      });
      audit(db, 'قيد يدوي', 'قيد', je.id, p.memo, op.at);
      return { ref: je.id, message: `تم ترحيل القيد ${je.id}` };
    }
    case 'reverseJournal': {
      const je = db.journal.find(x => x.id === p.id)!;
      if (je.source.kind !== 'manual') throw new Error('يُعكس القيد من مستنده الأصلي');
      const r = reverseJE(db, p.id, TODAY, p.reason);
      audit(db, 'عكس قيد', 'قيد', p.id, p.reason, op.at);
      return { ref: r.id, message: `تم العكس بالقيد ${r.id}` };
    }
    case 'billAdd': {
      const b = postBill(db, { ...p, user: CURRENT_USER });
      audit(db, 'إدخال فاتورة مورد', 'فاتورة مورد', b.id, b.desc, op.at);
      return { ref: b.id, message: `تم ترحيل فاتورة المورد ${b.id}` };
    }
    case 'repSettle': {
      const bal = partyBalances(db, ACC.repCash).get(p.repId) ?? 0;
      const rep = db.reps.find(r => r.id === p.repId)!;
      if (bal <= 0) throw new Error('لا توجد عهدة نقدية');
      const v = postVoucher(db, {
        kind: 'receipt',
        date: TODAY,
        partyType: 'rep',
        partyId: rep.id,
        partyName: rep.name,
        method: 'cash',
        cashAccount: ACC.cash,
        amount: bal,
        memo: 'توريد العهدة النقدية',
        user: CURRENT_USER,
        time: nowTime(),
      });
      audit(db, 'تسوية عهدة مندوب', 'سند قبض', v.id, `${rep.name}: ${bal.toLocaleString('en-US')} ر.س`, op.at);
      return { ref: v.id, message: `تم توريد عهدة ${rep.name} بالسند ${v.id}` };
    }
    case 'payroll': {
      const run = db.payroll.find(r => r.month === p.month)!;
      const gross = sumBy(run.lines, l => l.basic + l.housing + l.transport + l.other + l.overtime - l.deductions);
      const gEmp = sumBy(run.lines, l => l.gosiEmp),
        gCo = sumBy(run.lines, l => l.gosiCo),
        net = sumBy(run.lines, l => l.net);
      const je = postJE(db, {
        date: TODAY,
        memo: `مسير رواتب ${p.month}`,
        source: { kind: 'payroll', ref: p.month },
        user: CURRENT_USER,
        lines: [
          { account: ACC.wages, debit: gross, credit: 0 },
          { account: ACC.gosiExp, debit: gCo, credit: 0 },
          { account: ACC.salaries, debit: 0, credit: net },
          { account: ACC.gosi, debit: 0, credit: r2(gEmp + gCo) },
        ],
      });
      run.status = 'approved';
      run.jeId = je.id;
      audit(db, 'اعتماد مسير رواتب', 'رواتب', p.month, `صافي ${net.toLocaleString('en-US')} ر.س`, op.at);
      return { ref: je.id, message: 'تم اعتماد المسير وترحيل القيد' };
    }
    case 'payrollPay': {
      const run = db.payroll.find(r => r.month === p.month)!,
        net = sumBy(run.lines, l => l.net);
      if (run.status !== 'approved') throw new Error('المسير غير معتمد');
      postJE(db, {
        date: TODAY,
        memo: `صرف رواتب ${p.month} عبر حماية الأجور`,
        source: { kind: 'payroll', ref: p.month },
        user: CURRENT_USER,
        lines: [
          { account: ACC.salaries, debit: net, credit: 0 },
          { account: ACC.bankNcb, debit: 0, credit: net },
        ],
      });
      run.status = 'paid';
      audit(db, 'صرف رواتب', 'رواتب', p.month, `${net.toLocaleString('en-US')} ر.س`, op.at);
      return { message: 'تم صرف الرواتب وترحيل القيد' };
    }
    case 'leaveAdd': {
      const l = p as LeaveRequest;
      db.leaves.unshift(l);
      audit(db, 'طلب إجازة', 'إجازة', l.id, `${l.type} ${l.days}`, op.at);
      return { ref: l.id, message: 'تم تسجيل طلب الإجازة' };
    }
    case 'docRenew': {
      const d = db.compliance.find(x => x.id === p.id)!;
      d.expiryDate = p.expiryDate;
      d.issueDate = TODAY;
      const e = db.employees.find(x => x.id === d.entity),
        v = db.vehicles.find(x => x.id === d.entity);
      if (e && d.kind === 'إقامات') e.idExpiry = p.expiryDate;
      if (e && d.kind === 'شهادات صحية') e.healthCertExpiry = p.expiryDate;
      if (v) {
        if (d.title.startsWith('استمارة')) v.istimaraExpiry = p.expiryDate;
        else if (d.title.startsWith('تأمين')) v.insuranceExpiry = p.expiryDate;
        else v.opCardExpiry = p.expiryDate;
      }
      audit(db, 'تجديد وثيقة', 'وثيقة', d.id, `${d.title} حتى ${p.expiryDate}`, op.at);
      return { message: `تم تجديد ${d.title}` };
    }
    case 'userStatus': {
      const u = db.users.find(x => x.id === p.id)!;
      u.status = p.status;
      audit(db, p.status === 'active' ? 'تفعيل مستخدم' : 'إيقاف مستخدم', 'مستخدم', u.id, u.name, op.at);
      return { message: 'تم تحديث المستخدم' };
    }
    case 'userAdd': {
      db.users.push(p);
      audit(db, 'إضافة مستخدم', 'مستخدم', p.id, `${p.name} - ${p.role}`, op.at);
      return { ref: p.id, message: `تمت دعوة ${p.name}` };
    }
    case 'rolePerm': {
      const r = db.roles.find(x => x.id === p.role)!,
        l = r.perms[p.module] ?? [];
      r.perms[p.module] = l.includes(p.perm) ? l.filter((x: string) => x !== p.perm) : [...l, p.perm];
      audit(db, 'تعديل صلاحية', 'دور', r.id, `${p.module}: ${p.perm}`, op.at);
      return { message: `تم تحديث صلاحيات ${r.name}` };
    }
    case 'optimiseRoute': {
      optimiseRoute(db, p.repId);
      audit(db, 'تحسين مسار', 'مندوب', p.repId, 'إعادة ترتيب الزيارات المتبقية', op.at);
      return { message: 'تم ترتيب المسار وإرساله لتطبيق المندوب' };
    }
    case 'leave': {
      const l = db.leaves.find(x => x.id === p.id)!;
      l.status = p.status;
      audit(db, 'قرار إجازة', 'إجازة', l.id, p.status, op.at);
      return { message: 'تم تحديث طلب الإجازة' };
    }
    case 'stockCount': {
      const st = db.stocktakes.find(x => x.id === p.id)!;
      const l = st.lines.find(x => x.batchId === p.batchId)!;
      l.counted = p.counted;
      return {};
    }
    case 'stockPost': {
      const st = db.stocktakes.find(x => x.id === p.id)!;
      let diffVal = 0;
      for (const l of st.lines) {
        if (l.counted === undefined) continue;
        const d = l.counted - l.system;
        if (!d) continue;
        const b = db.batches.find(x => x.id === l.batchId)!;
        b.qty += d;
        diffVal += d * b.unitCost;
        db.moves.push({
          id: nextSeq(db, 'MV', TODAY, 'MV', 6),
          date: TODAY,
          kind: 'adjust',
          productId: b.productId,
          batchId: b.id,
          qty: d,
          ref: st.id,
          user: CURRENT_USER,
        });
      }
      diffVal = r2(diffVal);
      if (diffVal)
        postJE(db, {
          date: TODAY,
          memo: `تسوية جرد ${st.id} - ${st.zone}`,
          source: { kind: 'adjustment', ref: st.id },
          user: CURRENT_USER,
          lines:
            diffVal < 0
              ? [
                  { account: ACC.damage, debit: -diffVal, credit: 0 },
                  { account: ACC.inventory, debit: 0, credit: -diffVal },
                ]
              : [
                  { account: ACC.inventory, debit: diffVal, credit: 0 },
                  { account: ACC.otherInc, debit: 0, credit: diffVal },
                ],
        });
      st.status = 'posted';
      audit(db, 'ترحيل جرد', 'جرد', st.id, `فروقات ${diffVal.toLocaleString('en-US')} ر.س`, op.at);
      return { message: 'تم ترحيل الجرد وتسوية الفروقات' };
    }
    case 'suggestion': {
      const s = db.suggestions.find(x => x.id === p.id)!;
      s.status = p.status;
      if (p.status === 'approved' && s.action) {
        if (s.action.kind === 'reschedule') {
          const sh = db.shipments.find(x => x.id === s.action!.ref)!;
          sh.etaTime = '07:40';
          sh.events.push({
            time: `${TODAY}T${nowTime()}`,
            text: 'تم اعتماد اقتراح المساعد: حجز رصيف التفريغ 2 الساعة 07:40',
            kind: 'ai',
          });
        }
        if (s.action.kind === 'promo' && s.action.ref) {
          const b = db.batches.find(x => x.id === s.action!.ref)!;
          db.promotions.unshift({
            id: `PR-${pad(20 + db.promotions.length, 3)}`,
            name: `تصريف الدفعة ${b.lot}`,
            productIds: [b.productId],
            discPct: 12,
            from: TODAY,
            to: addDays(TODAY, 14),
            target: 'البقالات والتموينات',
            status: 'active',
            soldCartons: 0,
            reason: 'اقتراح المساعد الذكي: قرب انتهاء الصلاحية',
          });
        }
        if (s.action.kind === 'route' && s.action.ref) optimiseRoute(db, s.action.ref);
        if (s.action.kind === 'hold' && s.action.ref) {
          const c = db.customers.find(x => x.id === s.action!.ref)!;
          c.status = 'hold';
        }
        if (s.action.kind === 'po' && s.action.ref) {
          const po = db.pos.find(x => x.id === s.action!.ref);
          if (po) po.status = 'pending';
        }
      }
      audit(db, p.status === 'approved' ? 'اعتماد اقتراح ذكي' : 'تجاهل اقتراح ذكي', 'المساعد الذكي', s.id, s.title, op.at);
      return { message: p.status === 'approved' ? 'تم اعتماد الاقتراح وتنفيذه' : 'تم تجاهل الاقتراح' };
    }
    default:
      throw new Error(`عملية غير معروفة ${op.t}`);
  }
}

function boot() {
  const db = buildDB();
  const ops = loadOps();
  const good: Op[] = [];
  for (const op of ops) {
    try {
      applyOp(db, op);
      good.push(op);
    } catch {
      /* an op that no longer applies to the fresh seed is dropped */
    }
  }
  return { db, ops: good };
}

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'bad' | 'info';
}
interface State {
  db: DB;
  v: number;
  ops: Op[];
  toasts: Toast[];
  act: (t: string, p: any) => ActResult;
  toast: (text: string, kind?: Toast['kind']) => void;
  reset: () => void;
}
const initial = boot();
export const useStore = create<State>((set, get) => ({
  db: initial.db,
  v: 0,
  ops: initial.ops,
  toasts: [],
  act: (t, p) => {
    const op: Op = { t, at: `${TODAY}T${nowTime()}`, p };
    const db = get().db;
    try {
      const r = applyOp(db, op);
      const ops = [...get().ops, op];
      saveOps(ops);
      set({ db: { ...db }, v: get().v + 1, ops });
      if (r.message) get().toast(r.message, 'ok');
      return { ok: true, ...r };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      get().toast(error, 'bad');
      set({ db: { ...db }, v: get().v + 1 });
      return { ok: false, error };
    }
  },
  toast: (text, kind = 'info') => {
    const id = Date.now() + Math.random();
    set({ toasts: [...get().toasts, { id, text, kind }] });
    setTimeout(() => set({ toasts: get().toasts.filter(t => t.id !== id) }), 4200);
  },
  reset: () => {
    saveOps([]);
    const db = buildDB();
    set({ db, ops: [], v: get().v + 1 });
    get().toast('تمت إعادة البيانات التجريبية لحالتها الأصلية', 'info');
  },
}));
export const useDB = () => useStore(s => s.db);
export const useAct = () => useStore(s => s.act);
