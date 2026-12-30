import type { DB, AuditEntry, Promotion, Customer, PurchaseOrder, JLine, LeaveRequest } from './types';
import {
  postInvoice,
  postVoucher,
  cancelVoucher,
  clearCheque,
  postCreditNote,
  disposeBatch,
  postJE,
  reverseJE,
  postBill,
  nextSeq,
  ACC,
  partyBalances,
  type VoucherInput,
} from './engine';
import { BATCH_ACTION, CUSTOMER_ACTION, LEAVE_ACTION, MODULE_LABEL, ORDER_ACTION, PERM_LABEL, PO_ACTION } from './labels';
import { SALES_OPS } from './salesOps';
import { SHIP_OPS } from './shipOps';
import { COMPANY_OPS } from './companyOps';
import { ADMIN_OPS } from './adminOps';
import { TODAY, addDays, fmtMonth } from '../lib/dates';
import { r2, sumBy, pad } from '../lib/num';
import { bestOrder } from '../lib/route';

/** One thing the user did. The log of these is all the app stores; everything else is rebuilt from it. */
export interface Op {
  t: string;
  at: string;
  p: any;
  /** Who did it, and from which address. The server writes both; books that stay on one device have one person. */
  by?: { id: string; name: string };
  ip?: string;
}
export interface OpResult {
  ref?: string;
  message?: string;
}
/**
 * What an operation carries, as the log keeps it. JSON leaves out a field whose value is undefined, and the next load would then
 * bring back what someone had emptied, so such a field is written as null and becomes undefined again when it is applied.
 */
export const toLog = (p: unknown) => JSON.parse(JSON.stringify(p ?? {}, (_, v) => (v === undefined ? null : v)));
/** A copy, so that the log keeps what was entered whatever happens to the record later. */
export const fromLog = (x: any): any =>
  x === null
    ? undefined
    : Array.isArray(x)
      ? x.map(fromLog)
      : typeof x === 'object'
        ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fromLog(v)]))
        : x;
function audit(db: DB, action: string, entity: string, ref: string, detail: string, at: string) {
  const e: AuditEntry = {
    id: `AU-${pad(9500 + db.audit.length, 5)}`,
    time: at,
    user: db.me.name,
    action,
    entity,
    ref,
    detail,
    ip: db.mode === 'company' ? undefined : '10.0.0.21',
  };
  db.audit.unshift(e);
}

/** Re-sequences the visits a rep has left today by the shortest route from where he is now. */
function optimiseRoute(db: DB, repId: string, today: string) {
  const rep = db.reps.find(r => r.id === repId)!;
  const open = db.visits.filter(
    v => v.repId === repId && v.date === today && v.customerId && (v.status === 'next' || v.status === 'planned'),
  );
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

/** Runs one operation on the data and writes it to the audit log, in the name of the person who did it. */
export function applyOp(db: DB, op: Op): OpResult {
  if (!op.by) return run(db, op);
  const { me } = db,
    lines = db.audit.length;
  db.me = { name: op.by.name, title: '', avatar: '' };
  try {
    const r = run(db, op);
    for (let i = db.audit.length - lines - 1; i >= 0; i--) db.audit[i].ip = op.ip;
    return r;
  } finally {
    db.me = me;
  }
}
/** The demo's dates move with the calendar, so its operations always happen today; a company's keep the day they were entered. */
function run(db: DB, op: Op): OpResult {
  const p = fromLog(op.p),
    today = db.mode === 'company' ? op.at.slice(0, 10) : TODAY,
    time = op.at.slice(11, 16);
  switch (op.t) {
    case 'invoice': {
      const { visitId, ...sale } = p;
      const inv = postInvoice(db, { ...sale, user: db.me.name });
      const visit = db.visits.find(v => v.id === visitId);
      if (visit)
        Object.assign(visit, { status: 'done', date: today, checkIn: time, goal: 'order', invoiceId: inv.id, amount: inv.total });
      audit(
        db,
        'إصدار فاتورة',
        'فاتورة',
        inv.id,
        `مبلغ ${inv.total.toLocaleString('en-US')} ر.س${db.mode === 'company' ? '' : ` وإرسالها لزاتكا (${inv.kind === 'standard' ? 'اعتماد' : 'إبلاغ'})`}`,
        op.at,
      );
      return { ref: inv.id, message: `تم إصدار الفاتورة ${inv.id}` };
    }
    case 'voucher': {
      const v = postVoucher(db, { ...(p as VoucherInput), user: db.me.name });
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
      cancelVoucher(db, p.id, p.reason, p.date ?? today, p.bounced);
      audit(db, p.bounced ? 'شيك مرتجع' : 'إلغاء سند بقيد عكسي', 'سند', p.id, p.reason, op.at);
      return { message: p.bounced ? 'تم تسجيل الشيك مرتجعاً وعاد المبلغ على صاحبه' : 'تم إلغاء السند بقيد عكسي' };
    case 'clearCheque':
      clearCheque(db, p.id, p.date ?? today, p.bank);
      audit(db, 'تحصيل شيك', 'شيك', p.id, 'إيداع في البنك', op.at);
      return { message: 'تم تحصيل الشيك' };
    case 'creditNote': {
      const cn = postCreditNote(db, { ...p, user: db.me.name });
      audit(db, 'إشعار دائن', 'مرتجع', cn.id, p.reason, op.at);
      return { ref: cn.id, message: `تم إصدار الإشعار الدائن ${cn.id}` };
    }
    case 'dispose': {
      const v = disposeBatch(db, p.batchId, p.qty, p.reason, p.date ?? today);
      audit(db, 'إتلاف بضاعة', 'دفعة', p.batchId, `${p.qty} كرتونة بقيمة ${v.toLocaleString('en-US')} ر.س`, op.at);
      return { message: 'تم تسجيل الإتلاف وقيده' };
    }
    case 'batchStatus': {
      const b = db.batches.find(x => x.id === p.id)!;
      b.status = p.status;
      audit(db, 'تغيير حالة دفعة', 'دفعة', b.lot, BATCH_ACTION[p.status] ?? p.status, op.at);
      return { message: 'تم تحديث حالة الدفعة' };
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
      if (p.termsDays !== undefined) c.termsDays = p.termsDays;
      audit(
        db,
        'تعديل حالة عميل',
        'عميل',
        c.id,
        [
          CUSTOMER_ACTION[p.status] ?? p.status,
          p.creditLimit !== undefined && `الحد ${Number(p.creditLimit).toLocaleString('en-US')} ر.س`,
        ]
          .filter(Boolean)
          .join('، '),
        op.at,
      );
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
      pr.to = today;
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
      audit(db, 'تحديث طلب بيع', 'طلب', o.id, ORDER_ACTION[p.status] ?? p.status, op.at);
      return { message: 'تم تحديث الطلب' };
    }
    case 'orderInvoice': {
      const o = db.orders.find(x => x.id === p.id)!;
      const c = db.customers.find(x => x.id === o.customerId)!;
      const inv = postInvoice(db, {
        date: today,
        time: p.time,
        customerId: o.customerId,
        repId: o.repId,
        channel: 'warehouse',
        payment: c.creditLimit > 0 && c.status === 'active' ? 'credit' : 'cash',
        items: o.lines,
        user: db.me.name,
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
      const id = `SO-${today.slice(0, 4)}-${pad(Math.max(0, ...db.orders.map(o => Number(o.id.slice(-4)))) + 1, 4)}`;
      db.orders.unshift({
        id,
        date: today,
        customerId: q.customerId,
        repId: c.repId || (db.reps[0]?.id ?? ''),
        lines: q.lines,
        deliveryDate: addDays(today, 1),
        status: 'new',
      });
      audit(db, 'تحويل عرض لطلب', 'طلب', id, q.id, op.at);
      return { ref: id, message: `تم إنشاء الطلب ${id}` };
    }
    case 'poStatus': {
      const po = db.pos.find(x => x.id === p.id)!;
      po.status = p.status;
      if (p.status === 'approved') po.approvedBy = db.me.name;
      audit(db, 'تحديث أمر شراء', 'أمر شراء', po.id, PO_ACTION[p.status] ?? p.status, op.at);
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
        user: db.me.name,
      });
      audit(db, 'قيد يدوي', 'قيد', je.id, p.memo, op.at);
      return { ref: je.id, message: `تم ترحيل القيد ${je.id}` };
    }
    case 'reverseJournal': {
      const je = db.journal.find(x => x.id === p.id)!;
      if (je.source.kind !== 'manual') throw new Error('يُعكس القيد من مستنده الأصلي');
      const r = reverseJE(db, p.id, today, p.reason);
      audit(db, 'عكس قيد', 'قيد', p.id, p.reason, op.at);
      return { ref: r.id, message: `تم العكس بالقيد ${r.id}` };
    }
    case 'billAdd': {
      const b = postBill(db, { ...p, user: db.me.name });
      audit(db, 'إدخال فاتورة مورد', 'فاتورة مورد', b.id, b.desc, op.at);
      return { ref: b.id, message: `تم ترحيل فاتورة المورد ${b.id}` };
    }
    case 'repSettle': {
      const bal = partyBalances(db, ACC.repCash).get(p.repId) ?? 0;
      const rep = db.reps.find(r => r.id === p.repId)!;
      if (bal <= 0) throw new Error('لا توجد عهدة نقدية');
      const v = postVoucher(db, {
        kind: 'receipt',
        date: today,
        partyType: 'rep',
        partyId: rep.id,
        partyName: rep.name,
        method: 'cash',
        cashAccount: ACC.cash,
        amount: bal,
        memo: 'توريد العهدة النقدية',
        user: db.me.name,
        time: time,
      });
      audit(db, 'تسوية عهدة مندوب', 'سند قبض', v.id, `${rep.name}: ${bal.toLocaleString('en-US')} ر.س`, op.at);
      return { ref: v.id, message: `تم توريد عهدة ${rep.name} بالسند ${v.id}` };
    }
    case 'payroll': {
      const run = db.payroll.find(r => r.month === p.month);
      if (run?.status !== 'draft') throw new Error('لا توجد مسودة مسير لهذا الشهر');
      if (p.lines) run.lines = p.lines; // the figures that were approved, even if they are worked out differently one day
      const gross = sumBy(run.lines, l => l.basic + l.housing + l.transport + l.other + l.overtime - l.deductions);
      const gEmp = sumBy(run.lines, l => l.gosiEmp),
        gCo = sumBy(run.lines, l => l.gosiCo),
        net = sumBy(run.lines, l => l.net);
      const je = postJE(db, {
        date: today,
        memo: `مسير رواتب ${fmtMonth(p.month)}`,
        source: { kind: 'payroll', ref: p.month },
        user: db.me.name,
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
        date: today,
        memo: `صرف رواتب ${fmtMonth(p.month)}`,
        source: { kind: 'payroll', ref: p.month },
        user: db.me.name,
        lines: [
          { account: ACC.salaries, debit: net, credit: 0 },
          { account: p.bank ?? ACC.bankNcb, debit: 0, credit: net },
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
      d.issueDate = today;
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
      audit(
        db,
        'تعديل صلاحية',
        'دور',
        r.name,
        `${MODULE_LABEL[p.module] ?? p.module}: ${l.includes(p.perm) ? 'إلغاء' : 'منح'} ${PERM_LABEL[p.perm as keyof typeof PERM_LABEL] ?? p.perm}`,
        op.at,
      );
      return { message: `تم تحديث صلاحيات ${r.name}` };
    }
    case 'optimiseRoute': {
      optimiseRoute(db, p.repId, today);
      audit(db, 'تحسين مسار', 'مندوب', p.repId, 'إعادة ترتيب الزيارات المتبقية', op.at);
      return { message: 'تم ترتيب المسار وإرساله لتطبيق المندوب' };
    }
    case 'leave': {
      const l = db.leaves.find(x => x.id === p.id)!;
      l.status = p.status;
      audit(db, 'قرار إجازة', 'إجازة', l.id, LEAVE_ACTION[p.status] ?? p.status, op.at);
      return { message: 'تم تحديث طلب الإجازة' };
    }
    case 'stockCount': {
      const st = db.stocktakes.find(x => x.id === p.id)!;
      const l = st.lines.find(x => x.batchId === p.batchId)!;
      l.counted = p.counted;
      return {};
    }
    case 'stockPost': {
      const st = db.stocktakes.find(x => x.id === p.id)!,
        changes = st.lines.flatMap(l => {
          const d = (l.counted ?? l.system) - l.system;
          return d ? [{ b: db.batches.find(x => x.id === l.batchId)!, d }] : [];
        }),
        short = changes.find(({ b, d }) => b.qty + d < 0);
      if (short) throw new Error(`خرجت كميات من الدفعة ${short.b.lot} أثناء الجرد، أعد عدّها`);
      let diffVal = 0;
      for (const { b, d } of changes) {
        b.qty += d;
        diffVal += d * b.unitCost;
        db.moves.push({
          id: nextSeq(db, 'MV', today, 'MV', 6),
          date: today,
          kind: 'adjust',
          productId: b.productId,
          batchId: b.id,
          qty: d,
          ref: st.id,
          user: db.me.name,
        });
      }
      diffVal = r2(diffVal);
      if (diffVal)
        postJE(db, {
          date: today,
          memo: `تسوية جرد ${st.id} - ${st.zone}`,
          source: { kind: 'adjustment', ref: st.id },
          user: db.me.name,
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
            time: `${today}T${time}`,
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
            from: today,
            to: addDays(today, 14),
            target: 'البقالات والتموينات',
            status: 'active',
            replies: [],
            reason: 'اقتراح المساعد الذكي: قرب انتهاء الصلاحية',
          });
        }
        if (s.action.kind === 'route' && s.action.ref) optimiseRoute(db, s.action.ref, today);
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
    default: {
      const more = SALES_OPS[op.t] ?? ADMIN_OPS[op.t] ?? SHIP_OPS[op.t] ?? COMPANY_OPS[op.t];
      if (!more) throw new Error(`عملية غير معروفة ${op.t}`);
      const r = more(db, p, { today, time });
      if (r.log) audit(db, ...r.log, op.at);
      return r;
    }
  }
}
