import { useStore } from '../data/store';
import { inPreview, saveFile } from './platform';

type Cell = string | number | undefined | null;

/** Text for a CSV file, with a UTF-8 BOM so that Excel opens Arabic correctly. */
export function toCSV(header: string[], rows: Cell[][]) {
  const esc = (v: Cell) => {
    const raw = v === undefined || v === null || Number.isNaN(v) ? '' : String(v); // a figure he may not see has no text
    const safe = typeof v === 'string' && /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw; // blocks spreadsheet formula injection
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '\uFEFF' + [header, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
}

/** Answers whether the file is on the device now. */
async function save(filename: string, data: string | Blob, type: string) {
  const r = await saveFile(filename, data, type);
  if (r === 'blocked') useStore.getState().toast('التنزيل غير متاح داخل هذه النافذة، ويعمل عند فتح النظام في المتصفح', 'bad');
  return r === 'saved';
}
export const downloadCSV = (name: string, header: string[], rows: Cell[][]) =>
  save(`${name}.csv`, toCSV(header, rows), 'text/csv;charset=utf-8');
export const downloadJSON = (name: string, value: unknown) => save(`${name}.json`, JSON.stringify(value), 'application/json');
export const downloadFile = (file: File) => save(file.name, file, file.type);

export function printPage() {
  if (inPreview) useStore.getState().toast('الطباعة لا تعمل داخل نافذة المعاينة، وتعمل عند فتح النظام في المتصفح');
  else window.print();
}
