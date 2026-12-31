import { FIELD_REPORTS } from './field';
import { GOODS_REPORTS } from './goods';
import type { Group, Report } from './kit';
import { MONEY_REPORTS } from './money';
import { ORDER_REPORTS } from './orders';
import { SALES_REPORTS } from './sales';

export const REPORTS: Report[] = [...SALES_REPORTS, ...ORDER_REPORTS, ...FIELD_REPORTS, ...GOODS_REPORTS, ...MONEY_REPORTS];
export const REPORT_GROUPS: Group[] = ['المبيعات', 'المناديب', 'العملاء', 'المخزون', 'المشتريات', 'المالية', 'الموارد البشرية'];
export { seen } from './kit';
export type { Cell, Kind, Report } from './kit';
