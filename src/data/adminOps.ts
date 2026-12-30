import type { Attendance, ComplianceDoc, DB, Employee, Vehicle } from './types';
import { nextSeq, producedFrom } from './engine';
import { find, freeId, save, type Run } from './opsKit';
import { staffDocs, vehicleDocs } from '../lib/docs';
import { fmtMonth } from '../lib/dates';
import { onPayroll, payLine } from '../lib/payroll';
import { arBatches, arEmployees } from '../lib/ar';

/** Keeps the list of expiring papers in step with the card of an employee or a vehicle. */
function syncDocs(db: DB, entity: string, wanted: Omit<ComplianceDoc, 'id'>[]) {
  const sort = (d: { title: string }) => d.title.split(' ')[0],
    mine = new Map(db.compliance.filter(d => d.entity === entity).map(d => [sort(d), d]));
  for (const w of wanted) {
    const old = mine.get(sort(w));
    if (!old) db.compliance.push({ ...w, id: freeId(db.compliance, 'DOC', 3) });
    else if (old.expiryDate === w.expiryDate) Object.assign(old, { title: w.title, ref: w.ref });
    else Object.assign(old, { ...w, owner: old.owner });
  }
  const keep = new Set(wanted.map(sort));
  db.compliance = db.compliance.filter(d => d.entity !== entity || keep.has(sort(d)));
}

export const ADMIN_OPS: Record<string, Run> = {
  // ---------- people ----------
  employeeSave(db, p: { employee: Employee }) {
    const isNew = !p.employee.id,
      e = save(db.employees, p.employee, () => freeId(db.employees, 'E', 3));
    syncDocs(db, e.id, e.status === 'terminated' ? [] : staffDocs(e, db.me.name));
    // A payroll that nobody approved yet follows the contract
    for (const run of db.payroll)
      if (run.status === 'draft') {
        const old = run.lines.find(l => l.employeeId === e.id);
        if (!onPayroll(e, run.month)) run.lines = run.lines.filter(l => l !== old);
        else if (old) Object.assign(old, payLine(e, run.month, old.overtime, old.deductions));
        else run.lines.push(payLine(e, run.month));
      }
    return {
      ref: e.id,
      message: isNew ? `تمت إضافة ${e.name}` : 'تم حفظ بيانات الموظف',
      log: [isNew ? 'إضافة موظف' : 'تعديل موظف', 'موظف', e.id, e.name],
    };
  },
  attendanceSave(db, p: { date: string; rows: Omit<Attendance, 'date'>[] }) {
    const ids = new Set(p.rows.map(r => r.employeeId));
    db.attendance = db.attendance.filter(a => a.date !== p.date || !ids.has(a.employeeId));
    db.attendance.push(...p.rows.map(r => ({ ...r, date: p.date })));
    return { message: 'تم حفظ الحضور', log: ['تسجيل حضور', 'حضور', p.date, arEmployees(p.rows.length)] };
  },
  payrollNew(db, p: { month: string }) {
    if (db.payroll.some(r => r.month === p.month)) throw new Error('يوجد مسير لهذا الشهر');
    const staff = db.employees.filter(e => onPayroll(e, p.month));
    if (!staff.length) throw new Error(`لا يوجد موظف على رأس العمل في ${fmtMonth(p.month)}`);
    db.payroll.push({ month: p.month, status: 'draft', lines: staff.map(e => payLine(e, p.month)) });
    db.payroll.sort((a, b) => a.month.localeCompare(b.month));
    return {
      ref: p.month,
      message: `تم تجهيز مسير ${fmtMonth(p.month)}`,
      log: ['تجهيز مسير رواتب', 'رواتب', p.month, arEmployees(staff.length)],
    };
  },
  payrollEdit(db, p: { month: string; employeeId: string; overtime: number; deductions: number }) {
    const run = db.payroll.find(r => r.month === p.month),
      line = run?.lines.find(l => l.employeeId === p.employeeId);
    if (!run || !line) throw new Error('الموظف غير موجود في هذا المسير');
    if (run.status !== 'draft') throw new Error('المسير معتمد ولا يمكن تعديله');
    Object.assign(line, payLine(find(db.employees, p.employeeId, 'الموظف'), p.month, p.overtime, p.deductions));
    return {
      message: 'تم تعديل الراتب',
      log: ['تعديل راتب', 'رواتب', p.month, `${p.employeeId}: إضافي ${p.overtime}، خصم ${p.deductions}`],
    };
  },

  // ---------- vehicles and papers ----------
  vehicleSave(db, p: { vehicle: Vehicle }) {
    const isNew = !p.vehicle.id,
      v = save(db.vehicles, p.vehicle, () => freeId(db.vehicles, 'V', 2));
    // One van for each rep, and one rep for each van
    for (const x of db.vehicles) if (x.id !== v.id && v.assignedTo && x.assignedTo === v.assignedTo) x.assignedTo = undefined;
    for (const r of db.reps) {
      if (r.id === v.assignedTo) r.vehicleId = v.id;
      else if (r.vehicleId === v.id) r.vehicleId = '';
    }
    syncDocs(db, v.id, vehicleDocs(v, db.me.name));
    return {
      ref: v.id,
      message: isNew ? `تمت إضافة ${v.model}` : 'تم حفظ بيانات المركبة',
      log: [isNew ? 'إضافة مركبة' : 'تعديل مركبة', 'مركبة', v.id, `${v.model} ${v.plate}`],
    };
  },
  docSave(db, p: { doc: ComplianceDoc }) {
    const isNew = !p.doc.id,
      d = save(db.compliance, p.doc, () => freeId(db.compliance, 'DOC', 3));
    return {
      ref: d.id,
      message: isNew ? `تمت إضافة ${d.title}` : 'تم حفظ الوثيقة',
      log: [isNew ? 'إضافة وثيقة' : 'تعديل وثيقة', 'وثيقة', d.id, `${d.title} حتى ${d.expiryDate}`],
    };
  },

  // ---------- warehouse ----------
  stockStart(db, p: { zone: string }, { today }) {
    const open = db.stocktakes.find(s => s.status !== 'posted' && (!p.zone || !s.key || s.key === p.zone));
    if (open) throw new Error(`الجرد ${open.id} مفتوح لنفس المكان، أكمله أولاً`);
    const lines = db.batches
      .filter(b => b.qty > 0 && b.location.startsWith(p.zone))
      .sort((a, b) => a.location.localeCompare(b.location))
      .map(b => ({ batchId: b.id, system: b.qty }));
    if (!lines.length) throw new Error('لا توجد بضاعة في هذا المكان');
    const id = freeId(db.stocktakes, `ST-${today.slice(0, 4)}`, 3);
    db.stocktakes.push({
      id,
      date: today,
      zone: p.zone ? `المنطقة ${p.zone}` : 'كل المستودع',
      key: p.zone || undefined,
      status: 'counting',
      lines,
      user: db.me.name,
    });
    return { ref: id, message: `بدأ الجرد ${id}`, log: ['بدء جرد', 'جرد', id, arBatches(lines.length)] };
  },
  stockCancel(db, p: { id: string }) {
    const st = find(db.stocktakes, p.id, 'الجرد');
    if (st.status === 'posted') throw new Error('الجرد مرحّل ولا يمكن إلغاؤه');
    db.stocktakes = db.stocktakes.filter(x => x !== st);
    return { message: 'تم إلغاء الجرد', log: ['إلغاء جرد', 'جرد', st.id, st.zone] };
  },
  /** Corrects the dates of a batch. What was written before stays in the activity log. */
  batchDates(db, p: { id: string; expiryDate: string; productionDate?: string; reason: string }, { today }) {
    const b = find(db.batches, p.id, 'الدفعة'),
      from = b.expiryDate,
      made = p.productionDate || '';
    if (!p.expiryDate) throw new Error('أدخل تاريخ الانتهاء');
    if (made && made >= p.expiryDate) throw new Error('تاريخ الإنتاج يجب أن يسبق تاريخ الانتهاء');
    if (made > today) throw new Error('تاريخ الإنتاج لم يأت بعد');
    if (!p.reason?.trim()) throw new Error('اكتب سبب التصحيح');
    b.expiryDate = p.expiryDate;
    b.productionDate = made || producedFrom(find(db.products, b.productId, 'الصنف'), p.expiryDate);
    b.productionUnknown = !made;
    if (b.status === 'expired' && p.expiryDate > today) b.status = 'available';
    return {
      message: `تم تصحيح تواريخ الدفعة ${b.lot}`,
      log: ['تصحيح تاريخ صلاحية', 'دفعة', b.lot, `${from} ← ${p.expiryDate}، ${p.reason.trim()}`],
    };
  },
  /** Puts a batch on another pallet position. Quantity and value stay the same. */
  batchMove(db, p: { id: string; location: string }, { today }) {
    const b = find(db.batches, p.id, 'الدفعة'),
      from = b.location;
    b.location = p.location;
    db.moves.push({
      id: nextSeq(db, 'MV', today, 'MV', 6),
      date: today,
      kind: 'transfer',
      productId: b.productId,
      batchId: b.id,
      qty: b.qty,
      ref: b.lot,
      from,
      to: p.location,
      user: db.me.name,
    });
    return { message: `تم نقل الدفعة إلى ${p.location}`, log: ['نقل دفعة', 'دفعة', b.lot, `${from} ← ${p.location}`] };
  },
};
