import { arDays } from '../lib/ar';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Banknote, Copy, Download, MessageCircle, Printer } from 'lucide-react';
import type { Batch, BatchStatus, Product } from '../data/types';
import { ACC } from '../data/engine';
import { useDB, useMay, useStore } from '../data/store';
import { ProductIcon } from './brand';
import { Badge, Button, Field, LinkButton, Modal, Select, Textarea, type Tone } from './ui';
import { bankAccounts } from '../lib/accounts';
import { barcodeBits } from '../lib/barcode';
import { BUCKET_TONE, accountMap, balances, expiryInfo } from '../lib/selectors';
import { money0 } from '../lib/format';
import { fmtDate, fmtHijri } from '../lib/dates';
import { downloadCSV, printPage } from '../lib/export';
import { copyText } from '../lib/platform';
import { whatsapp } from '../lib/customers';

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
  const save = () => {
    const list = rows(),
      // Figures that this person may not see are not numbers, so their column stays out of the file
      show = header.map((_, i) => !list.some(r => Number.isNaN(r[i])));
    void downloadCSV(
      name,
      header.filter((_, i) => show[i]),
      list.map(r => r.filter((_, i) => show[i])),
    );
  };
  return (
    <Button className="no-print" icon={<Download className="h-4 w-4" />} onClick={save}>
      تصدير Excel
    </Button>
  );
}
export const PrintButton = ({ label = 'طباعة' }: { label?: string }) => (
  <Button className="no-print" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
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

/** The barcode on the pack, or the company's own item number when there is none. */
export function Barcode({ code, height = 48, scale = 1.5 }: { code: string; height?: number; scale?: number }) {
  const bits = barcodeBits(code);
  if (!bits) return null;
  return (
    <div className="inline-flex flex-col items-center" dir="ltr">
      <svg width={bits.length * scale} height={height} shapeRendering="crispEdges" role="img" aria-label={`باركود ${code}`}>
        {[...bits].map((b, i) => b === '1' && <rect key={i} x={i * scale} y={0} width={scale} height={height} fill="#1E1A21" />)}
      </svg>
      <span className="mt-1 text-[10px] tracking-[0.2em] tabular-nums text-ink-2">{code}</span>
    </div>
  );
}

interface Pays {
  /** What it takes to pay. The others see neither the button nor the balances in its list. */
  op: string;
  amount: number;
  label: string;
  onPay: (account: string) => void;
}
/** Pays one amount from a bank account or the cash box, and does not let it go below zero. */
export const PayButton = ({ op, ...x }: Pays) => (useMay()(op) ? <Pay {...x} /> : null);
function Pay({ amount, label, onPay }: Omit<Pays, 'op'>) {
  const db = useDB(),
    am = accountMap(db),
    bal = balances(db),
    codes = [...bankAccounts(db).map(a => a.code), ACC.cash],
    has = (code: string) => (bal.get(code) ?? 0) + 0.005 >= amount;
  const [pick, setPick] = useState(''),
    from = pick || (codes.find(has) ?? codes[0]),
    ok = has(from);
  return (
    <>
      <Select
        className={`!h-8 !w-60 ${ok ? '' : '!border-bad'}`}
        aria-label="الصرف من"
        title={ok ? undefined : 'الرصيد لا يكفي'}
        value={from}
        onChange={e => setPick(e.target.value)}
      >
        {codes.map(a => (
          <option key={a} value={a}>
            {am.get(a)!.name} ({money0(bal.get(a) ?? 0)})
          </option>
        ))}
      </Select>
      <Button variant="primary" icon={<Banknote className="h-4 w-4" />} disabled={!ok} onClick={() => onPay(from)}>
        {ok ? label : 'الرصيد لا يكفي'}
      </Button>
    </>
  );
}

/** Asks why before something is taken back. The reason stays in the records. */
export function ReasonModal({
  title,
  sub,
  reasons,
  yes,
  onYes,
  onClose,
  children,
}: {
  title: string;
  sub: string;
  /** The usual ones, the likeliest first. */
  reasons: string[];
  yes: string;
  onYes: (reason: string) => void;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const [why, setWhy] = useState(reasons[0]),
    [note, setNote] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      sub={sub}
      width={440}
      footer={
        <>
          <Button onClick={onClose}>رجوع</Button>
          <Button
            variant="danger"
            onClick={() => {
              onYes(note.trim() || why);
              onClose();
            }}
          >
            {yes}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        <Field label="السبب">
          <Select value={why} onChange={e => setWhy(e.target.value)}>
            {reasons.map(x => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        </Field>
        <Field label="سبب آخر أو ملاحظة">
          <Textarea rows={2} value={note} onChange={e => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** A few lines to send to someone outside the system: copied, or handed to WhatsApp, in his own chat when his number is known. */
export function SendText({
  title,
  sub,
  text,
  phone = '',
  onClose,
}: {
  title: string;
  sub?: string;
  text: string;
  phone?: string;
  onClose: () => void;
}) {
  const toast = useStore(x => x.toast);
  return (
    <Modal
      open
      onClose={onClose}
      width={460}
      title={title}
      sub={sub}
      footer={
        <>
          <Button
            icon={<Copy className="h-4 w-4" />}
            onClick={async () =>
              (await copyText(text)) ? toast('تم نسخ النص', 'ok') : toast('المتصفح منع النسخ، حدد النص وانسخه', 'bad')
            }
          >
            نسخ
          </Button>
          <LinkButton
            variant="primary"
            icon={<MessageCircle className="h-4 w-4" />}
            href={whatsapp(phone, text) ?? `https://wa.me/?text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            واتساب
          </LinkButton>
        </>
      }
    >
      <pre className="whitespace-pre-wrap rounded-xl bg-canvas p-3 font-sans text-sm leading-6">{text}</pre>
    </Modal>
  );
}
