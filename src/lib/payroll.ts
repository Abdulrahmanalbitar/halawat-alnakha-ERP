import type { Employee, PayrollRun } from '../data/types';
import { diffDays, monthEnd, monthStart } from './dates';
import { r2 } from './num';

/** Social insurance is counted on basic pay and housing, up to this much a month. */
export const GOSI_CAP = 45000;
/** Pension share of each side for Saudis who joined the scheme for the first time after 3 July 2024. It stops rising in July 2028. */
const NEW_PENSION: [string, number][] = [
  ['2028-07', 0.11],
  ['2027-07', 0.105],
  ['2026-07', 0.1],
  ['2025-07', 0.095],
];
const UNEMPLOYMENT = 0.0075,
  HAZARDS = 0.02;
/** Shares of the employee and the employer. For non-Saudis the employer pays the occupational hazards branch only. */
export function gosiRates(e: Pick<Employee, 'saudi' | 'gosiNew'>, month: string) {
  if (!e.saudi) return { emp: 0, co: HAZARDS };
  const pension = (e.gosiNew && NEW_PENSION.find(([from]) => month >= from)?.[1]) || 0.09;
  return { emp: pension + UNEMPLOYMENT, co: pension + UNEMPLOYMENT + HAZARDS };
}
/** Days of the month the employee was in service. The pay and the social insurance of the first and the last month go by them. */
export function served(e: Pick<Employee, 'hireDate' | 'endDate'>, month: string) {
  const first = monthStart(month),
    last = monthEnd(month),
    from = e.hireDate > first ? e.hireDate : first,
    to = e.endDate && e.endDate < last ? e.endDate : last;
  return { days: Math.max(0, diffDays(to, from) + 1), of: diffDays(last, first) + 1 };
}
/** Who gets paid for a month: everyone who worked in it, also the one who left during it. */
export const onPayroll = (e: Employee, month: string) => (e.status !== 'terminated' || !!e.endDate) && served(e, month).days > 0;
export type PayLine = PayrollRun['lines'][number];
/** One line of the payroll, worked out from the contract. */
export function payLine(e: Employee, month: string, overtime = 0, deductions = 0): PayLine {
  const { days, of } = served(e, month),
    share = days / of,
    part = (x: number) => r2(x * share),
    [basic, housing, transport, other] = [part(e.basic), part(e.housing), part(e.transport), part(e.other)],
    base = Math.min(GOSI_CAP, e.basic + e.housing) * share,
    rate = gosiRates(e, month),
    gosiEmp = r2(base * rate.emp);
  return {
    employeeId: e.id,
    basic,
    housing,
    transport,
    other,
    overtime,
    deductions,
    gosiEmp,
    gosiCo: r2(base * rate.co),
    net: r2(basic + housing + transport + other + overtime - deductions - gosiEmp),
    days: days < of ? days : undefined,
  };
}
export const gross = (e: Employee) => e.basic + e.housing + e.transport + e.other;
export const DEPTS = ['الإدارة', 'المبيعات', 'المستودع', 'التوزيع', 'المشتريات', 'المالية', 'الموارد البشرية', 'الجودة'];
export const blankEmployee = (hireDate: string): Employee => ({
  id: '',
  name: '',
  title: '',
  dept: 'المبيعات',
  nationality: '',
  saudi: false,
  idNo: '',
  idExpiry: '',
  hireDate,
  contractEnd: '',
  basic: 0,
  housing: 0,
  transport: 0,
  other: 0,
  iban: '',
  phone: '',
  status: 'active',
  leaveBalance: 21,
});
/** A Saudi account number: SA and 22 digits, spaces allowed. */
export const isIban = (s: string) => /^SA\d{22}$/.test(s.replace(/\s/g, '').toUpperCase());
