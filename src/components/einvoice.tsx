import { useEffect, useState } from 'react';
import { CircleAlert, Clock, FileCode2, Pencil, Printer, RefreshCw, ShieldCheck } from 'lucide-react';
import type { Customer, Invoice } from '../data/types';
import { SERVER, ask } from '../data/remote';
import { useAct, useDB, useMay } from '../data/store';
import { Badge, Button, Card, CardHeader, KV, Modal, cn } from './ui';
import { QR } from './common';
import { CustomerForm } from '../pages/customers/CustomerForm';
import { fmtDate } from '../lib/dates';
import {
  buyerGaps,
  customerPlace,
  heldBack,
  isNote,
  issuedAt,
  saleOf,
  taxGaps,
  voided,
  type TaxDoc,
} from '../lib/einvoice/paper';
import { printPage } from '../lib/export';
import { num } from '../lib/format';
import { INTERNAL } from '../lib/salesPaper';
import { zatcaQr } from '../lib/zatca';

/** What the server keeps of a tax document: its seal, its place in the chain, and what the authority said. */
interface Sealed {
  uuid?: string;
  icv?: number;
  hash?: string;
  tries?: number;
  code?: string;
  remarks?: { kind: 'error' | 'warning'; code: string; text: string }[];
}
/** The ones that will not change any more, and the question that is on its way: several pieces of one page need its answer. */
const kept = new Map<string, Sealed>(),
  asked = new Map<string, Promise<Sealed>>(),
  LOOK = 10_000;
const sealedAt = (id: string) => {
  const x = asked.get(id) ?? ask<Sealed>(`einvoice?id=${encodeURIComponent(id)}`).finally(() => asked.delete(id));
  asked.set(id, x);
  return x;
};
function useSealed(d: TaxDoc): Sealed | undefined {
  const { status, again = 0 } = d.zatca,
    asks = !!SERVER && status !== 'off' && status !== 'issued',
    key = `${d.id} ${again} ${status}`,
    [got, setGot] = useState<{ key: string; x: Sealed }>();
  useEffect(() => {
    if (!asks || kept.has(key)) return;
    let on = true;
    const look = () =>
      sealedAt(d.id).then(
        x => {
          if (status !== 'pending' && x.code) kept.set(key, x);
          if (on) setGot({ key, x });
        },
        () => {},
      );
    void look();
    // While it waits for its answer, the tries are counted here
    const t = status === 'pending' ? setInterval(look, LOOK) : undefined;
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [asks, key, d.id, status]);
  return asks ? (kept.get(key) ?? (got?.key === key ? got.x : undefined)) : undefined;
}

/**
 * The code of a tax invoice, and why the paper cannot leave the office yet, or what it says when it leaves before the authority could
 * answer. It looks at the clock while the approval is on its way.
 */
export function useCode(d: TaxDoc): { code?: string; held?: string; late?: string } {
  const db = useDB(),
    { name, vatNo } = db.company,
    { status } = d.zatca,
    { kind } = saleOf(db, d),
    sealed = useSealed(d),
    held = !!SERVER && heldBack(kind, d.zatca),
    late =
      SERVER && !held && status === 'pending' && kind === 'standard'
        ? `${isNote(d) ? 'صدر' : 'صدرت'} أثناء انقطاع الاتصال مع زاتكا، وتصلكم النسخة المعتمدة بعد عودته.`
        : undefined,
    [, look] = useState(0);
  useEffect(() => {
    if (!held || status === 'rejected') return;
    const t = setInterval(() => look(n => n + 1), 3000);
    return () => clearInterval(t);
  }, [held, status]);
  if (status === 'off') return {};
  if (held) return { held: status !== 'rejected' ? 'بانتظار اعتماد زاتكا' : isNote(d) ? 'مرفوض من زاتكا' : 'مرفوضة من زاتكا' };
  // A paper that is not sent has the five values that anyone can write. The seal of the others comes from the server
  const code =
    status === 'issued' || db.mode === 'demo' ? zatcaQr(name, vatNo, `${issuedAt(d)}:00`, d.total, d.vat) : sealed?.code;
  if (code) return { code, late };
  // A backup file has the books and not the sealed documents. Those are in the copies of the server
  return { held: sealed && status !== 'pending' ? 'ملفها الإلكتروني ليس على هذا السيرفر' : 'جاري تجهيز رمز الفاتورة' };
}

/** The corner of a sales paper that says what it is worth: the code of a tax invoice, or that it is a copy for the office. */
export function PaperSeal({ d, receipt }: { d: TaxDoc; receipt?: boolean }) {
  const { code, held } = useCode(d),
    // The sealed one says four times as much, so it needs more room before a phone can read it
    side = (code?.length ?? 0) > 200 ? (receipt ? 190 : 150) : receipt ? 120 : 104;
  if (code) return <QR text={code} size={side} />;
  return (
    <div
      style={{ width: side, height: side }}
      className="flex items-center justify-center self-start rounded-xl border border-dashed border-line-2 p-2 text-center text-2xs leading-5 text-ink-3"
    >
      {held ?? INTERNAL}
    </div>
  );
}
/** Prints the paper once it may leave the office. */
export function PrintTax({ d, label = 'طباعة' }: { d: TaxDoc; label?: string }) {
  const { held } = useCode(d);
  return (
    <Button variant="primary" disabled={!!held} title={held} icon={<Printer className="h-4 w-4" />} onClick={printPage}>
      {label}
    </Button>
  );
}
/** Above a paper that has to wait, or that went out before the authority could answer. */
export function PaperState({ d }: { d: TaxDoc }) {
  const db = useDB(),
    { held } = useCode(d),
    { status, error } = d.zatca,
    note = isNote(d),
    // Goods that leave from the warehouse have a paper of their own
    slip = !note && d.channel !== 'pos';
  if (status === 'rejected')
    return (
      <div role="alert" className="no-print mb-3 flex items-start gap-3 rounded-2xl bg-bad-bg p-4 text-sm leading-6 text-bad">
        <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0">
          <b>رفضت زاتكا {note ? 'هذا الإشعار' : 'هذه الفاتورة'}</b>
          {held && (note ? '، فلا يستلمه العميل قبل تصحيحه' : '، فلا يستلمها العميل قبل تصحيحها')}
          <div className="mt-1 whitespace-pre-line break-words text-xs leading-5">{error}</div>
        </div>
      </div>
    );
  if (!SERVER || status !== 'pending') return null;
  return held ? (
    <div
      role="status"
      className="no-print mb-3 flex items-center gap-3 rounded-2xl bg-gold-50 px-4 py-3 text-sm leading-6 text-gold-700"
    >
      <Clock className="h-5 w-5 shrink-0 animate-pulse" />
      <span>
        {note
          ? 'الإشعار في الطريق إلى زاتكا. يُطبع بعد اعتماده، وعادة خلال ثوانٍ.'
          : 'الفاتورة في الطريق إلى زاتكا. تُطبع بعد اعتمادها، وعادة خلال ثوانٍ.'}
        {slip && ' سند التسليم جاهز من الآن.'}
      </span>
    </div>
  ) : saleOf(db, d).kind === 'standard' ? (
    <div className="no-print mb-3 flex items-start gap-3 rounded-2xl bg-gold-50 px-4 py-3 text-sm leading-6 text-gold-700">
      <Clock className="mt-0.5 h-5 w-5 shrink-0" />
      <span>
        لا يوجد رد من زاتكا حتى الآن.{' '}
        {note
          ? 'يمكنك طباعة الإشعار، ويُرسل وحده عند عودة الاتصال.'
          : 'يمكنك طباعة الفاتورة وتسليم البضاعة، وتُرسل وحدها عند عودة الاتصال.'}{' '}
        بعدها سلّم العميل النسخة المعتمدة.
      </span>
    </div>
  ) : null;
}
/** On the paper of a full invoice that went out before the authority could answer. */
export function Unapproved({ d }: { d: TaxDoc }) {
  const { late } = useCode(d);
  return late ? <div className="mt-4 rounded-lg bg-canvas px-3 py-2 text-2xs leading-5 text-ink-2">{late}</div> : null;
}

/** Before a sale, or a return on one of that kind: a business whose card cannot carry the full tax paper yet. */
export function CardGaps({ c, on, className }: { c?: Customer; on?: Invoice['kind']; className?: string }) {
  const gaps = taxGaps(useDB(), c, on),
    may = useMay(),
    [edit, setEdit] = useState(false);
  if (!c || !gaps.length) return null;
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-warn-bg px-3 py-2 text-xs leading-5 text-warn',
        className,
      )}
    >
      <CircleAlert className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 basis-48">
        {on ? `الإشعار الضريبي يحتاج بيانات ناقصة في بطاقة ${c.name}` : `${c.name} يحتاج فاتورة ضريبية كاملة، وينقص بطاقته`}:{' '}
        {gaps.join('، ')}
      </span>
      {may('customerSave') && (
        <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setEdit(true)}>
          أكمل بطاقته
        </button>
      )}
      {edit && <CustomerForm customer={c} onClose={() => setEdit(false)} />}
    </div>
  );
}

/** What became of an invoice, and of a note. */
const STATE: Record<string, [string, string]> = {
  issued: ['ضريبية، بدون ربط', 'ضريبي، بدون ربط'],
  cleared: ['اعتمدتها زاتكا', 'اعتمدته زاتكا'],
  reported: ['أُبلغت لزاتكا', 'أُبلغ لزاتكا'],
  rejected: ['رفضتها زاتكا', 'رفضته زاتكا'],
  pending: ['في الطريق إلى زاتكا', 'في الطريق إلى زاتكا'],
};
/** What the authority knows about this document. */
export function EInvoiceCard({ d }: { d: TaxDoc }) {
  const db = useDB(),
    sealed = useSealed(d),
    { zatca } = d,
    { status, error } = zatca,
    kind = saleOf(db, d).kind,
    demo = db.mode === 'demo',
    note = isNote(d),
    what = note ? 'الإشعار' : 'الفاتورة',
    title = note ? 'الإشعار الإلكتروني' : 'الفاتورة الإلكترونية',
    warnings = sealed?.remarks?.filter(r => r.kind === 'warning') ?? [],
    { uuid, hash, icv } = demo ? zatca : { uuid: '', hash: '', icv: 0, ...sealed };
  if (status === 'off')
    return (
      <Card>
        <CardHeader icon={<ShieldCheck className="h-4 w-4" />} title={title} sub={error ? 'أُلغيت بعد الرفض' : 'نسخة داخلية'} />
        <div className="text-xs leading-6 text-ink-3">
          {error
            ? 'رفضتها زاتكا ثم أُلغيت بمرتجع كامل، فلا تدخل في الإقرار ولم تُسلّم للعميل.'
            : voided(db, d)
              ? 'أُلغيت به فاتورة رفضتها زاتكا قبل أن يستلمها العميل، فلا يحتاج إشعاراً ضريبياً.'
              : note
                ? 'مرتجع للاستخدام الداخلي. الإشعار الرسمي للعميل يصدر من البرنامج الذي صدرت منه فاتورته.'
                : 'هذه الورقة للاستخدام الداخلي ولم تُرسل للهيئة. الفاتورة الرسمية للعميل تصدر من برنامجكم المعتمد إلى أن يبدأ إصدارها من هنا.'}
        </div>
        {error && (
          <div className="mt-2 whitespace-pre-line break-words rounded-xl bg-canvas p-2.5 text-xs leading-5">{error}</div>
        )}
      </Card>
    );
  return (
    <Card>
      <CardHeader
        icon={<ShieldCheck className="h-4 w-4" />}
        title={demo ? 'الربط مع زاتكا' : title}
        sub={demo ? 'محاكاة، بدون ختم تشفيري حقيقي' : STATE[status][note ? 1 : 0]}
      />
      {status === 'issued' ? (
        <div className="text-xs leading-6 text-ink-3">
          {note
            ? 'إشعار رسمي برمز QR. صدر قبل ربط النظام مع زاتكا، فلا يُرسل إليها.'
            : 'فاتورة رسمية برمز QR. صدرت قبل ربط النظام مع زاتكا، فلا تُرسل إليها.'}
        </div>
      ) : (
        <>
          <div className="divide-y divide-line text-xs">
            <KV k="النوع" v={kind === 'standard' ? 'اعتماد Clearance' : 'إبلاغ Reporting'} />
            {zatca.issued && <KV k="وقت الإصدار" v={`${fmtDate(zatca.issued.slice(0, 10))} ${zatca.issued.slice(11)}`} />}
            {!!icv && <KV k="رقمها في التسلسل ICV" v={num(icv)} />}
            {status === 'pending' && !!sealed?.tries && <KV k="محاولات الإرسال" v={num(sealed.tries)} />}
            {(
              [
                ['المعرّف UUID', uuid],
                [`بصمة ${what}`, hash],
                ['بصمة المستند السابق PIH', demo && zatca.pih],
              ] as const
            ).map(
              ([k, v]) =>
                v && (
                  <div key={k} className="py-1.5">
                    <div className="text-ink-3">{k}</div>
                    <div className="num truncate text-2xs" title={v}>
                      {v}
                    </div>
                  </div>
                ),
            )}
          </div>
          {warnings.map((w, i) => (
            <div key={i} className="mt-2 break-words rounded-xl bg-warn-bg p-2.5 text-2xs leading-5 text-warn">
              {w.text}
            </div>
          ))}
          {sealed?.uuid && (
            <a
              href={`/api/einvoice/file?id=${encodeURIComponent(d.id)}`}
              download
              className="mt-3 flex h-8 items-center justify-center gap-1.5 rounded-xl border border-line-2 text-xs font-medium text-ink-2 hover:bg-canvas"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              ملف XML
            </a>
          )}
        </>
      )}
    </Card>
  );
}

/** Opens the correction of a document that was refused. The demo can send one that waits as well. */
export function FixButton({ d, size = 'md' }: { d: TaxDoc; size?: 'sm' | 'md' }) {
  const act = useAct(),
    demo = useDB().mode === 'demo',
    [open, setOpen] = useState(false),
    icon = <RefreshCw className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />;
  if (d.zatca.status === 'pending' && demo)
    return (
      <Button op="zatcaResubmit" size={size} variant="dark" icon={icon} onClick={() => act('zatcaResubmit', { id: d.id })}>
        أرسل الآن
      </Button>
    );
  if (d.zatca.status !== 'rejected') return null;
  return (
    <>
      <Button op={demo ? 'zatcaResubmit' : 'zatcaAgain'} size={size} variant="dark" icon={icon} onClick={() => setOpen(true)}>
        صحّح وأعد الإرسال
      </Button>
      {open && <FixModal d={d} onClose={() => setOpen(false)} />}
    </>
  );
}
/** What to correct, and the way back to the authority under the same number. */
function FixModal({ d, onClose }: { d: TaxDoc; onClose: () => void }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    [edit, setEdit] = useState(false),
    [busy, setBusy] = useState(false),
    c = db.customers.find(x => x.id === d.customerId)!,
    full = saleOf(db, d).kind === 'standard',
    gaps = buyerGaps(c, saleOf(db, d).kind);
  return (
    <Modal
      open
      onClose={onClose}
      title={
        <>
          تصحيح <span className="num">{d.id}</span>
        </>
      }
      sub={isNote(d) ? 'يبقى رقمه كما هو' : 'يبقى رقمها كما هو'}
      width={520}
      footer={
        <>
          <Button onClick={onClose}>إغلاق</Button>
          <Button
            variant="primary"
            disabled={busy || gaps.length > 0}
            icon={<RefreshCw className="h-4 w-4" />}
            onClick={async () => {
              setBusy(true);
              const r = await act(db.mode === 'demo' ? 'zatcaResubmit' : 'zatcaAgain', { id: d.id });
              setBusy(false);
              if (r.ok) onClose();
            }}
          >
            أعد الإرسال
          </Button>
        </>
      }
    >
      <div className="text-xs font-semibold text-ink-3">سبب الرفض</div>
      <div className="mt-1 whitespace-pre-line break-words rounded-xl bg-bad-bg p-3 text-sm leading-6 text-bad">
        {d.zatca.error}
      </div>
      {full && (
        <div className="mt-4 rounded-xl border border-line p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-3">بيانات العميل على الفاتورة</span>
            {may('customerSave') && (
              <Button size="sm" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(true)}>
                عدّل بطاقته
              </Button>
            )}
          </div>
          <div className="mt-1.5 text-sm font-semibold">{c.name}</div>
          <div className="mt-0.5 text-xs leading-5 text-ink-2">{customerPlace(c)}</div>
          <div className="text-xs leading-5 text-ink-2">
            الرقم الضريبي <span className="num">{c.vatNo || 'غير مسجل'}</span>
          </div>
          {gaps.length > 0 && (
            <Badge tone="warn" className={cn('mt-2 !whitespace-normal')}>
              ناقص: {gaps.join('، ')}
            </Badge>
          )}
        </div>
      )}
      <ul className="mt-4 list-disc space-y-1.5 ps-5 text-sm leading-6 text-ink-2">
        {full && <li>إذا كان الخطأ في بيانات العميل فعدّل بطاقته من هنا، ثم أعد الإرسال.</li>}
        {isNote(d) ? (
          <li>إذا تكرر الرفض بعد الإرسال من جديد فالخطأ من النظام: أرسل لنا نص الرفض.</li>
        ) : (
          <li>إذا كان الخطأ في الأصناف أو الأسعار فأرجع كل كراتينها بمرتجع لتُلغى، ثم أصدر فاتورة جديدة صحيحة.</li>
        )}
      </ul>
      {edit && <CustomerForm customer={c} onClose={() => setEdit(false)} />}
    </Modal>
  );
}
