import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Ban, MessageCircle, Printer } from 'lucide-react';
import { useAct, useDB } from '../../data/store';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  cn,
  Field,
  IconButton,
  KV,
  Modal,
  PageHeader,
  Select,
  Textarea,
  LinkButton,
} from '../../components/ui';
import { LogoMark } from '../../components/brand';
import { accountMap } from '../../lib/selectors';
import { fmtDate, fmtDateShort, fmtHijri } from '../../lib/dates';
import { money } from '../../lib/format';
import { tafqit } from '../../lib/tafqit';
import { JLines, METHOD } from './shared';
import { printPage } from '../../lib/export';

export default function VoucherView() {
  const { id } = useParams(),
    db = useDB(),
    act = useAct(),
    nav = useNavigate();
  const [cancel, setCancel] = useState(false),
    [why, setWhy] = useState('خطأ في المبلغ'),
    [note, setNote] = useState('');
  const v = db.vouchers.find(x => x.id === id);
  if (!v) return <div className="p-10 text-center text-ink-3">السند غير موجود</div>;
  const R = v.kind === 'receipt',
    je = db.journal.find(j => j.id === v.jeId),
    dead = v.status === 'cancelled',
    words = tafqit(v.amount, v.currency);
  const row = (k: string, val: React.ReactNode, en: string) => (
    <div className="flex items-baseline gap-3 border-b border-dotted border-ink-4/60 py-2.5">
      <span className="w-24 shrink-0 text-xs text-ink-3">{k}</span>
      <span className="flex-1 font-semibold">{val}</span>
      <span className="hidden text-2xs text-ink-4 sm:block">{en}</span>
    </div>
  );
  const text = `${db.company.name}\n${R ? 'سند قبض' : 'سند صرف'} رقم ${v.id}\nالتاريخ: ${fmtDate(v.date)}\n${R ? 'استلمنا من' : 'صرفنا إلى'}: ${v.partyName}\nالمبلغ: ${money(v.amount)} ${v.currency === 'USD' ? 'دولار' : 'ريال'}\nوذلك عن: ${v.memo}`;
  return (
    <div>
      <PageHeader
        crumbs={['المالية', 'السندات']}
        title={
          <span className="flex items-center gap-3">
            <IconButton label="رجوع" onClick={() => nav('/finance/vouchers')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{v.id}</span>
            <Badge tone={dead ? 'bad' : 'ok'} dot>
              {dead ? 'ملغي بقيد عكسي' : 'مرحّل'}
            </Badge>
          </span>
        }
        actions={
          <>
            {!dead && (
              <Button variant="danger" icon={<Ban className="h-4 w-4" />} onClick={() => setCancel(true)}>
                إلغاء السند
              </Button>
            )}
            <LinkButton
              icon={<MessageCircle className="h-4 w-4" />}
              href={`https://wa.me/?text=${encodeURIComponent(text)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              واتساب
            </LinkButton>
            <Button onClick={() => nav(`/finance/vouchers/new?kind=${v.kind}`)}>سند جديد</Button>
            <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
              طباعة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="print-sheet relative overflow-hidden rounded-2xl border border-line bg-white p-8 shadow-card">
          <div className="flex items-start justify-between border-b-2 border-plum-800 pb-5">
            <div className="flex items-center gap-3">
              <LogoMark size={54} />
              <div>
                <div className="text-lg font-bold text-plum-800">{db.company.name}</div>
                <div className="text-2xs text-ink-3">
                  {db.company.address}، {db.company.city} · الرقم الضريبي <span className="num">{db.company.vatNo}</span>
                </div>
              </div>
            </div>
            <div className="text-left">
              <div className="text-2xl font-bold">{R ? 'سند قبض' : 'سند صرف'}</div>
              <div className="text-xs text-ink-3">{R ? 'Receipt Voucher' : 'Payment Voucher'}</div>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-sm">
              <div>
                <span className="me-2 text-ink-3">الرقم</span>
                <b className="num">{v.id}</b>
              </div>
              <div>
                <span className="me-2 text-ink-3">التاريخ</span>
                <b>{fmtDate(v.date)}</b> <span className="text-xs text-ink-3">{fmtHijri(v.date)}</span>
              </div>
            </div>
            <div
              className={cn(
                'rounded-2xl border-2 px-6 py-3 text-center',
                R ? 'border-ok/50 bg-ok-bg/50' : 'border-gold-400/60 bg-gold-50',
              )}
            >
              <div className="text-3xl font-bold tabular-nums">{money(v.amount)}</div>
              <div className="text-2xs text-ink-3">
                {v.currency === 'USD' ? `دولار أمريكي (${money(v.amountSar)} ر.س بسعر ${v.rate})` : 'ريال سعودي'}
              </div>
            </div>
          </div>
          <div className="mt-4 text-sm">
            {row(R ? 'استلمنا من' : 'صرفنا إلى', v.partyName, R ? 'Received from' : 'Paid to')}
            {row('مبلغاً وقدره', words, 'The sum of')}
            {row(
              'طريقة الدفع',
              <>
                {METHOD[v.method].label}
                {v.chequeNo && (
                  <>
                    {' '}
                    رقم <span className="num">{v.chequeNo}</span>
                    {v.chequeBank ? ` على ${v.chequeBank}` : ''} يستحق {fmtDate(v.chequeDue)}
                  </>
                )}
                {v.ref && <span className="num mr-2 text-xs font-normal text-ink-3">{v.ref}</span>}
              </>,
              'Method',
            )}
            {row('وذلك عن', v.memo, 'Being')}
          </div>
          {v.allocations.length > 0 && (
            <table className="mt-4 w-full text-xs">
              <thead>
                <tr className="bg-plum-50 text-plum-800">
                  <th className="rounded-s-lg px-3 py-2 text-right font-medium">المستند المسدد</th>
                  <th className="px-3 text-right font-medium">تاريخه</th>
                  <th className="rounded-e-lg px-3 text-left font-medium">المبلغ المسدد</th>
                </tr>
              </thead>
              <tbody>
                {v.allocations.map(a => {
                  const d = db.invoices.find(i => i.id === a.docId) ?? db.bills.find(b => b.id === a.docId);
                  return (
                    <tr key={a.docId} className="border-b border-line">
                      <td className="px-3 py-1.5">
                        <button
                          className="num font-medium hover:underline"
                          onClick={() => nav(a.docId.startsWith('INV') ? `/sales/invoices/${a.docId}` : '/finance/payables')}
                        >
                          {a.docId}
                        </button>
                      </td>
                      <td className="px-3">{fmtDateShort(d?.date)}</td>
                      <td className="px-3 text-left tabular-nums">{money(a.amount)}</td>
                    </tr>
                  );
                })}
                {v.unallocated > 0.005 && (v.partyType === 'customer' || v.partyType === 'supplier') && (
                  <tr>
                    <td className="px-3 py-1.5" colSpan={2}>
                      دفعة مقدمة
                    </td>
                    <td className="px-3 text-left tabular-nums">{money(v.unallocated)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          <div className="mt-12 grid grid-cols-3 gap-8 text-center text-xs text-ink-3">
            {[R ? 'المستلم' : 'المستفيد', 'المحاسب', 'المدير المالي'].map((s, i) => (
              <div key={s}>
                {i === 1 && <div className="-mt-6 mb-1 text-sm font-medium text-ink">{v.createdBy}</div>}
                <div className="border-t border-ink-4 pt-2">{s}</div>
              </div>
            ))}
          </div>
          <div
            className={cn(
              'stamp absolute bottom-10 left-16 -rotate-12 opacity-80 print:bottom-[88px] print:left-24',
              dead ? 'text-bad' : 'text-ok',
            )}
          >
            {dead ? 'ملغي' : R ? 'مقبوض' : 'مدفوع'}
          </div>
        </div>
        <div className="no-print space-y-4">
          {je && (
            <Card>
              <CardHeader
                title="القيد المحاسبي"
                sub={<span className="num">{je.no}</span>}
                actions={
                  <Button size="sm" onClick={() => nav(`/finance/journal?je=${je.id}`)}>
                    فتح
                  </Button>
                }
              />
              <JLines db={db} lines={je.lines} />
            </Card>
          )}
          <Card>
            <CardHeader title="سجل السند" />
            <div className="divide-y divide-line text-sm">
              <KV k="أنشأه" v={v.createdBy} />
              <KV k="الوقت" v={<span className="num text-xs">{v.createdAt.replace('T', ' ')}</span>} />
              <KV k="الحساب" v={accountMap(db).get(v.cashAccount)?.name ?? '—'} />
              {dead && <KV k="سبب الإلغاء" v={v.cancelReason} />}
              {je?.reversedBy && <KV k="القيد العكسي" v={<span className="num">{je.reversedBy}</span>} />}
            </div>
          </Card>
        </div>
      </div>
      {cancel && (
        <Modal
          open
          onClose={() => setCancel(false)}
          title={`إلغاء ${v.id}`}
          sub="يُنشأ قيد عكسي ويبقى السند في السجل"
          width={420}
          footer={
            <>
              <Button onClick={() => setCancel(false)}>رجوع</Button>
              <Button
                variant="danger"
                onClick={() => {
                  act('cancelVoucher', { id: v.id, reason: note || why });
                  setCancel(false);
                }}
              >
                تأكيد الإلغاء
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label="السبب">
              <Select value={why} onChange={e => setWhy(e.target.value)}>
                {['خطأ في المبلغ', 'خطأ في اسم الطرف', 'سند مكرر', 'شيك مرتجع'].map(x => (
                  <option key={x}>{x}</option>
                ))}
              </Select>
            </Field>
            <Field label="ملاحظة">
              <Textarea rows={2} value={note} onChange={e => setNote(e.target.value)} />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}
