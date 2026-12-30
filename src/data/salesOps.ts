import type {
  Branch,
  CommissionRun,
  Customer,
  DB,
  Lead,
  PlanTask,
  Product,
  Rep,
  SalesPlan,
  Supplier,
  Visit,
  WeekNote,
} from './types';
import { ACC, nextSeq, openStock, payCommission, postCommission, receiveGoods } from './engine';
import { fmtMonth, monthKey } from '../lib/dates';
import { money, num } from '../lib/format';
import type { CommissionLine } from '../lib/plan';
import { find, freeId, save, type Run } from './opsKit';

/** What a visit changes besides itself: the state of the shelf, and how far the lead has come. */
function sideEffects(db: DB, v: Visit, p: { shelf?: Branch['shelf']; shelfNote?: string; lead?: Partial<Lead> }) {
  const b = db.branches.find(x => x.id === v.branchId);
  if (b && p.shelf) Object.assign(b, { shelf: p.shelf, note: p.shelfNote || undefined });
  const l = db.leads.find(x => x.id === v.leadId);
  if (l) Object.assign(l, p.lead, v.status === 'done' ? { action: v.action ?? '', nextDate: v.nextDate } : {});
}

export const SALES_OPS: Record<string, Run> = {
  // ---------- visits ----------
  visitAdd(
    db,
    p: { visit: Omit<Visit, 'id'>; shelf?: Branch['shelf']; shelfNote?: string; lead?: Partial<Lead> },
    { today, time },
  ) {
    const v: Visit = { ...p.visit, id: nextSeq(db, 'VS', today, 'VS', 5) };
    if (!v.customerId && !v.leadId) throw new Error('اختر العميل أولاً');
    if (v.status === 'done') Object.assign(v, { date: today, checkIn: time });
    db.visits.push(v);
    sideEffects(db, v, p);
    return {
      ref: v.id,
      message: v.status === 'done' ? 'تم تسجيل المتابعة' : 'تمت جدولة الزيارة',
      log: [v.status === 'done' ? 'تسجيل متابعة' : 'جدولة زيارة', 'زيارة', v.id, v.result ?? v.date],
    };
  },
  visitClose(
    db,
    p: { id: string; patch: Partial<Visit>; shelf?: Branch['shelf']; shelfNote?: string; lead?: Partial<Lead> },
    { today, time },
  ) {
    const v = find(db.visits, p.id, 'سجل الزيارة');
    Object.assign(v, p.patch, p.patch.status === 'done' ? { date: today, checkIn: time } : {});
    sideEffects(db, v, p);
    const next = db.visits
      .filter(x => x.repId === v.repId && x.date === today && x.status === 'planned')
      .sort((a, b) => a.plannedTime.localeCompare(b.plannedTime))[0];
    if (next && !db.visits.some(x => x.repId === v.repId && x.date === today && x.status === 'next')) next.status = 'next';
    return { message: 'تم تسجيل نتيجة الزيارة', log: ['نتيجة زيارة', 'زيارة', v.id, v.result ?? v.note ?? ''] };
  },
  visitMove(db, p: { id: string; date: string; plannedTime: string }) {
    const v = find(db.visits, p.id, 'سجل الزيارة');
    Object.assign(v, { date: p.date, plannedTime: p.plannedTime, status: 'planned' });
    return { message: 'تم نقل الموعد', log: ['نقل موعد زيارة', 'زيارة', v.id, p.date] };
  },

  // ---------- leads and branches ----------
  leadSave(db, p: { lead: Lead }) {
    const isNew = !p.lead.id,
      l = save(db.leads, p.lead, () => freeId(db.leads, 'LD', 3));
    return {
      ref: l.id,
      message: isNew ? `تمت إضافة ${l.name}` : 'تم تحديث العميل المحتمل',
      log: [isNew ? 'إضافة عميل محتمل' : 'تعديل عميل محتمل', 'عميل محتمل', l.id, l.name],
    };
  },
  leadLost(db, p: { id: string; reason: string }, { today }) {
    const l = find(db.leads, p.id, 'العميل المحتمل');
    Object.assign(l, { stage: 'lost', closedAt: today, lostReason: p.reason, nextDate: undefined, action: '' });
    return { message: 'تم إغلاق الفرصة', log: ['إغلاق فرصة', 'عميل محتمل', l.id, p.reason] };
  },
  leadConvert(db, p: { id: string; customer: Customer }, { today }) {
    const l = find(db.leads, p.id, 'العميل المحتمل');
    if (l.stage === 'won') throw new Error('تم فتح حساب لهذا العميل من قبل');
    db.customers.push(p.customer);
    Object.assign(l, { stage: 'won', closedAt: today, customerId: p.customer.id, nextDate: undefined, action: '' });
    return {
      ref: p.customer.id,
      message: `صار ${l.name} عميلاً`,
      log: ['تحويل فرصة إلى عميل', 'عميل', p.customer.id, l.name],
    };
  },
  branchSave(db, p: { branch: Branch }) {
    const isNew = !p.branch.id,
      b = save(db.branches, p.branch, () => freeId(db.branches, 'BR', 3));
    return {
      ref: b.id,
      message: isNew ? 'تمت إضافة الفرع' : 'تم تحديث الفرع',
      log: [isNew ? 'إضافة فرع عميل' : 'تعديل فرع عميل', 'فرع', b.id, b.name],
    };
  },
  customerSave(db, p: { id: string; patch: Partial<Customer> }) {
    const c = Object.assign(find(db.customers, p.id, 'العميل'), p.patch);
    return { message: 'تم حفظ بيانات العميل', log: ['تعديل بيانات عميل', 'عميل', c.id, c.name] };
  },

  // ---------- sales plan ----------
  repSave(db, p: { rep: Rep }) {
    const isNew = !p.rep.id,
      r = save(db.reps, p.rep, () => freeId(db.reps, 'R', 2));
    if (isNew) db.reps.sort((a, b) => a.id.localeCompare(b.id));
    return {
      ref: r.id,
      message: isNew ? `تمت إضافة المندوب ${r.name}` : `تم حفظ أهداف ${r.name}`,
      log: [isNew ? 'إضافة مندوب' : 'تعديل هدف مندوب', 'مندوب', r.id, `الهدف ${num(r.target)} ر.س، العمولة ${r.commissionPct}%`],
    };
  },
  planRules(db, p: { patch: Partial<SalesPlan> }) {
    Object.assign(db.plan, p.patch);
    return {
      message: 'تم حفظ قواعد الخطة',
      log: ['تعديل قواعد خطة المبيعات', 'خطة', 'PLAN', `الهدف العام ${num(db.plan.goal)} ر.س`],
    };
  },
  weekNote(db, p: Omit<WeekNote, 'user'>) {
    db.weekNotes = db.weekNotes.filter(n => n.repId !== p.repId || n.week !== p.week);
    if (p.note) db.weekNotes.push({ ...p, user: db.me.name });
    return { message: 'تم حفظ الملاحظة', log: ['ملاحظة متابعة أسبوعية', 'مندوب', p.repId, p.note || 'حذف الملاحظة'] };
  },
  taskSave(db, p: { task: PlanTask }) {
    const isNew = !p.task.id,
      t = save(db.tasks, p.task, () => freeId(db.tasks, 'T', 2));
    return { ref: t.id, message: isNew ? 'تمت إضافة المهمة' : 'تم تحديث المهمة', log: ['مهمة في الخطة', 'مهمة', t.id, t.title] };
  },
  /** Books the lines that were on the screen when someone approved them, from commissionLines(). */
  commissionApprove(db, p: Pick<CommissionRun, 'month' | 'base'> & { lines: CommissionLine[] }, { today }) {
    if (p.month >= monthKey(today)) throw new Error('تُعتمد العمولات بعد نهاية الشهر');
    const run = postCommission(db, { ...p, date: today, user: db.me.name });
    return {
      ref: run.jeId,
      message: `تم اعتماد عمولات ${fmtMonth(p.month)} وترحيل القيد`,
      log: ['اعتماد عمولات', 'عمولات', p.month, `${money(run.total)} ر.س`],
    };
  },
  commissionPay(db, p: { month: string; bank?: string }, { today }) {
    const je = payCommission(db, p.month, today, p.bank ?? ACC.bankNcb);
    return { ref: je.id, message: 'تم صرف العمولات وترحيل القيد', log: ['صرف عمولات', 'عمولات', p.month, je.id] };
  },
  promoReply(db, p: { id: string; customerId: string; reply: DB['promotions'][number]['replies'][number]['reply'] }, { today }) {
    const o = find(db.promotions, p.id, 'العرض');
    o.replies = [
      ...o.replies.filter(r => r.customerId !== p.customerId),
      { customerId: p.customerId, reply: p.reply, date: today },
    ];
    return { message: 'تم تسجيل رد العميل', log: ['رد عميل على عرض', 'عرض', o.id, p.customerId] };
  },

  // ---------- products and stock ----------
  productSave(db, p: { product: Product }) {
    const isNew = !p.product.id || !db.products.some(x => x.id === p.product.id);
    if (!p.product.id) throw new Error('كود الصنف ناقص');
    const x = save(db.products, p.product, () => p.product.id);
    return { ref: x.id, message: isNew ? `تمت إضافة ${x.name}` : `تم حفظ ${x.name}`, log: ['حفظ صنف', 'صنف', x.id, x.name] };
  },
  supplierSave(db, p: { supplier: Supplier }) {
    const isNew = !p.supplier.id,
      x = save(db.suppliers, p.supplier, () => freeId(db.suppliers, 'S', 4));
    return {
      ref: x.id,
      message: isNew ? `تمت إضافة المورد ${x.name}` : 'تم حفظ المورد',
      log: ['حفظ مورد', 'مورد', x.id, x.name],
    };
  },
  minStock(db, p: { items: { id: string; min: number }[] }) {
    for (const x of p.items) find(db.products, x.id, 'الصنف').minStock = x.min;
    return {
      message: p.items.length > 1 ? `تم تحديث حد التنبيه لعدد ${p.items.length} من الأصناف` : 'تم تحديث حد التنبيه',
      log: ['تعديل حد التنبيه', 'صنف', p.items[0].id, p.items.map(x => `${x.id}: ${x.min}`).join('، ')],
    };
  },
  /** Goods that arrived, with the purchase order they were asked for in, if there was one. */
  stockIn(db, { poId, ...p }: Omit<Parameters<typeof receiveGoods>[1], 'user'> & { poId?: string }) {
    const b = receiveGoods(db, { ...p, user: db.me.name }),
      po = db.pos.find(x => x.id === poId);
    if (po) po.status = 'received';
    return {
      ref: b.id,
      message: `تم استلام البضاعة وترحيل فاتورة المورد ${b.id}`,
      log: ['استلام بضاعة واردة', 'فاتورة مورد', b.id, `${p.lines.length} أصناف بقيمة ${money(b.amount)} ر.س`],
    };
  },
  stockOpening(db, p: { lines: Parameters<typeof openStock>[1] }, { today }) {
    const value = openStock(db, p.lines, today),
      ids = new Set(p.lines.map(l => l.productId));
    db.pendingStock = db.pendingStock?.filter(x => !ids.has(x.productId));
    return {
      message: 'تم إدخال رصيد أول المدة وقيده',
      log: ['رصيد أول المدة', 'مخزون', 'OPEN', `${p.lines.length} أصناف بقيمة ${money(value)} ر.س`],
    };
  },
};
