import { arDays } from '../lib/ar';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer } from 'lucide-react';
import type { Batch, BatchStatus, Product } from '../data/types';
import { ProductIcon } from './brand';
import { Badge, Button, type Tone } from './ui';
import { BUCKET_TONE, expiryInfo } from '../lib/selectors';
import { fmtDate, fmtHijri } from '../lib/dates';
import { downloadCSV, printPage } from '../lib/export';

export const BATCH_STATUS: Record<BatchStatus, { label: string; tone: Tone }> = {
  available: { label: 'متاحة للبيع', tone: 'ok' },
  quarantine: { label: 'حجر فحص', tone: 'gold' },
  hold: { label: 'موقوفة', tone: 'warn' },
  expired: { label: 'منتهية', tone: 'bad' },
  recalled: { label: 'مستدعاة', tone: 'bad' },
  disposed: { label: 'أُتلفت', tone: 'neutral' },
};
export function ProductCell({ p, sub, size = 32 }: { p: Product; sub?: React.ReactNode; size?: number }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <ProductIcon icon={p.icon} color={p.color} color2={p.color2} size={size} />
      <div className="min-w-0">
        <div className="truncate font-medium">{p.name}</div>
        <div className="truncate text-2xs text-ink-3">{sub ?? <span className="num">{p.id}</span>}</div>
      </div>
    </div>
  );
}
export const daysText = (d: number) => (d < 0 ? `منتهية منذ ${arDays(-d)}` : d === 0 ? 'تنتهي اليوم' : `باقي ${arDays(d)}`);
export function ExpiryCell({ date, days }: { date: string; days: number }) {
  const tone = days <= 30 ? 'bad' : days <= 60 ? 'warn' : days <= 90 ? 'gold' : 'ok';
  return (
    <div className="whitespace-nowrap">
      <div className="flex items-center gap-1.5">
        <span className="font-semibold">{fmtDate(date)}</span>
        <Badge tone={tone}>{daysText(days)}</Badge>
      </div>
      <div className="text-2xs text-ink-4">{fmtHijri(date)}</div>
    </div>
  );
}
export const BatchBadge = ({ b }: { b: Batch }) => {
  const e = expiryInfo(b);
  return <Badge tone={BUCKET_TONE[e.bucket]}>{daysText(e.days)}</Badge>;
};

export function CsvButton({
  name,
  header,
  rows,
}: {
  name: string;
  header: string[];
  rows: () => (string | number | undefined | null)[][];
}) {
  return (
    <Button icon={<Download className="h-4 w-4" />} onClick={() => downloadCSV(name, header, rows())}>
      تصدير Excel
    </Button>
  );
}
export const PrintButton = ({ label = 'طباعة' }: { label?: string }) => (
  <Button icon={<Printer className="h-4 w-4" />} onClick={printPage}>
    {label}
  </Button>
);

export function QR({ text, size = 96 }: { text: string; size?: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let on = true;
    QRCode.toDataURL(text, {
      margin: 0,
      width: size * 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#1E1A21', light: '#FFFFFF' },
    })
      .then(u => on && setSrc(u))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [text, size]);
  return src ? (
    <img src={src} width={size} height={size} alt="رمز QR" />
  ) : (
    <div style={{ width: size, height: size }} className="rounded bg-canvas" />
  );
}

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const PAR = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
/** EAN-13 barcode drawn from its first 12 digits (the check digit is recomputed). */
export function Barcode({ code, height = 48, scale = 1.5 }: { code: string; height?: number; scale?: number }) {
  const d = code.replace(/\D/g, '').padStart(12, '0').slice(0, 12).split('').map(Number);
  const chk = (10 - (d.reduce((s, x, i) => s + x * (i % 2 ? 3 : 1), 0) % 10)) % 10;
  const all = [...d, chk];
  const inv = (s: string) => s.replace(/[01]/g, c => (c === '0' ? '1' : '0'));
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += PAR[all[0]][i - 1] === 'L' ? L[all[i]] : inv(L[all[i]]).split('').reverse().join('');
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += inv(L[all[i]]);
  bits += '101';
  return (
    <div className="inline-flex flex-col items-center" dir="ltr">
      <svg width={bits.length * scale} height={height} shapeRendering="crispEdges">
        {bits
          .split('')
          .map((b, i) => b === '1' && <rect key={i} x={i * scale} y={0} width={scale} height={height} fill="#1E1A21" />)}
      </svg>
      <span className="mt-1 text-[10px] tracking-[0.2em] tabular-nums text-ink-2">{all.join('')}</span>
    </div>
  );
}
