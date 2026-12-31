import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Printer, RefreshCw, RotateCcw, ShieldCheck, Wallet } from 'lucide-react';
import { useAct, useDB, useMay } from '../../data/store';
import type { Invoice } from '../../data/types';
import { Badge, Button, Card, CardHeader, IconButton, KV, NotThere, PageHeader } from '../../components/ui';
import { QR } from '../../components/common';
import { PaperHead } from '../../components/print/PaperHead';
import { PAY_STATE, batchMap, customerMap, outstanding, payState, productMap, repMap } from '../../lib/selectors';
import { fmtDate, fmtHijri } from '../../lib/dates';
import { money, num, pct } from '../../lib/format';
import { tafqit } from '../../lib/tafqit';
import { discText, freeIn } from '../../lib/offers';
import { arCartons } from '../../lib/ar';
import { zatcaQr } from '../../lib/zatca';
import { INTERNAL, PAYMENT, paperOf, zatcaOf } from './shared';
import { CollectionCard, EntryCard } from './DocCards';
import { OpeningInvoice } from './OpeningInvoice';
import { ReturnModal } from './ReturnModal';
import { printPage } from '../../lib/export';

export default function InvoiceDetail() {
  const { id } = useParams(),
    i = useDB().invoices.find(x => x.id === id);
  if (!i)
    return (
      <NotThere title="الفاتورة غير موجودة" sub="تأكد من الرقم أو ابحث عنها في القائمة" list="كل الفواتير" to="/sales/invoices" />
    );
  return i.opening ? <OpeningInvoice i={i} /> : <InvoicePaper i={i} />;
}

function InvoicePaper({ i }: { i: Invoice }) {
  const db = useDB(),
    act = useAct(),
    may = useMay(),
    nav = useNavigate();
  const [ret, setRet] = useState(false);
  const c = customerMap(db).get(i.customerId)!,
    pm = productMap(db),
    bm = batchMap(db),
    co = db.company,
    paper = paperOf(i),
    st = payState(db, i),
    out = outstanding(db).get(i.id) ?? 0,
    margin = i.net ? (i.net - i.cost) / i.net : 0;
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الفواتير']}
        title={
          <span className="flex items-center gap-2">
            <IconButton label="رجوع" onClick={() => nav('/sales/invoices')}>
              <ArrowRight className="h-4 w-4" />
            </IconButton>
            <span className="num">{i.id}</span>
            <Badge tone={PAY_STATE[st].tone}>{PAY_STATE[st].label}</Badge>
            <Badge tone={zatcaOf(i).tone} dot>
              زاتكا: {zatcaOf(i).label}
            </Badge>
          </span>
        }
        actions={
          <>
            {(i.zatca.status === 'rejected' || i.zatca.status === 'pending') && (
              <Button
                op="zatcaResubmit"
                variant="dark"
                icon={<RefreshCw className="h-4 w-4" />}
                onClick={() => act('zatcaResubmit', { id: i.id })}
              >
                إعادة الإرسال لزاتكا
              </Button>
            )}
            <Button op="creditNote" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setRet(true)}>
              مرتجع
            </Button>
            {out > 0.01 && (
              <Button
                op="voucher"
                icon={<Wallet className="h-4 w-4" />}
                onClick={() => nav(`/finance/vouchers/new?kind=receipt&party=${c.id}&doc=${i.id}`)}
              >
                سند قبض
              </Button>
            )}
            <Button variant="primary" icon={<Printer className="h-4 w-4" />} onClick={printPage}>
              طباعة
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <Card className="print-sheet !p-4 sm:!p-7">
          <PaperHead title={paper.title} en={paper.en} />
          <div className="grid grid-cols-1 gap-6 py-5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div>
              <div className="mb-1 text-2xs font-semibold text-ink-3">العميل / Customer</div>
              <div className="font-semibold">{c.name}</div>
              <div className="text-xs text-ink-3">{[c.district, c.city].filter(Boolean).join('، ')}</div>
              {c.vatNo && (
                <div className="text-xs text-ink-3">
                  الرقم الضريبي <span className="num">{c.vatNo}</span>
                </div>
              )}
            </div>
            <div className="space-y-0.5 text-xs">
              {(
                [
                  ['رقم الفاتورة', <span className="num">{i.id}</span>],
                  [
                    'التاريخ',
                    <>
                      {fmtDate(i.date)} <span className="num">{i.time}</span>
                    </>,
                  ],
                  ['هجري', fmtHijri(i.date)],
                  ['الدفع', PAYMENT[i.payment]],
                  ['الاستحقاق', fmtDate(i.dueDate)],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <span className="text-ink-3">{k}</span>
                  <b className="font-medium">{v}</b>
                </div>
              ))}
            </div>
            {paper.official ? (
              <QR text={zatcaQr(co.name, co.vatNo, `${i.date}T${i.time}:00`, i.total, i.vat)} size={104} />
            ) : (
              <div className="flex h-[104px] w-[104px] items-center justify-center self-start rounded-xl border border-dashed border-line-2 p-2 text-center text-2xs leading-5 text-ink-3">
                {INTERNAL}
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm max-sm:min-w-[620px]">
              <thead>
                <tr className="bg-plum-800 text-2xs text-white">
                  {['#', 'الصنف', 'الدفعة والانتهاء', 'الكمية', 'السعر', 'الخصم', 'الصافي', 'الضريبة', 'الإجمالي'].map((h, k) => (
                    <th key={h} className={`px-2 py-2 font-medium ${k > 2 ? 'text-left' : 'text-right'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {i.lines.map((l, k) => {
                  const n = l.qty * l.price * (1 - l.discPct / 100),
                    b = bm.get(l.batchId),
                    p = pm.get(l.productId)!,
                    free = freeIn(db, i.lines, l);
                  return (
                    <tr key={k} className="border-b border-line">
                      <td className="px-2 py-2 text-ink-4">{k + 1}</td>
                      <td className="px-2">
                        <div className="font-medium">{p.name}</div>
                        {free > 0 && i.lines.findIndex(x => x.productId === l.productId) === k && (
                          <div className="text-2xs text-gold-700">منها {arCartons(free)} مجاناً ضمن العرض</div>
                        )}
                        <div className="text-2xs text-ink-4" dir="ltr" style={{ textAlign: 'right' }}>
                          {p.nameEn}
                        </div>
                      </td>
                      <td className="px-2 text-xs">
                        <span className="num">{b?.lot}</span>
                        <div className="text-2xs text-ink-3">ينتهي {fmtDate(b?.expiryDate)}</div>
                      </td>
                      <td className="px-2 text-left tabular-nums">{num(l.qty)}</td>
                      <td className="px-2 text-left tabular-nums">{money(l.price)}</td>
                      <td className="px-2 text-left tabular-nums">{l.discPct ? discText(l.discPct) : '—'}</td>
                      <td className="px-2 text-left tabular-nums">{money(n)}</td>
                      <td className="px-2 text-left tabular-nums">{money(n * 0.15)}</td>
                      <td className="px-2 text-left font-medium tabular-nums">{money(n * 1.15)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-start justify-between gap-x-6 gap-y-3 max-sm:flex-col">
            <div className="max-w-xs text-xs leading-6 text-ink-3">{tafqit(i.total)}</div>
            <div className="w-full text-sm sm:w-72">
              <KV k="المجموع قبل الخصم" v={money(i.subtotal)} />
              {i.discount > 0 && <KV k="الخصم" v={`(${money(i.discount)})`} />}
              <KV k="الخاضع للضريبة" v={money(i.net)} />
              <KV k="ضريبة القيمة المضافة 15%" v={money(i.vat)} />
              <div className="mt-1 flex items-center justify-between rounded-xl bg-plum-800 px-3 py-2.5 text-white">
                <span>الإجمالي شامل الضريبة</span>
                <b className="text-lg tabular-nums">{money(i.total)} ر.س</b>
              </div>
            </div>
          </div>
          {co.invoiceNote && (
            <div className="whitespace-pre-line mt-6 border-t border-line pt-3 text-2xs text-ink-4">{co.invoiceNote}</div>
          )}
        </Card>
        <div className="no-print space-y-4">
          <Card>
            <CardHeader
              icon={<ShieldCheck className="h-4 w-4" />}
              title="الربط مع زاتكا"
              sub={paper.official ? 'محاكاة، بدون ختم تشفيري حقيقي' : 'لم يُفعّل بعد'}
            />
            {paper.official ? (
              <>
                {i.zatca.error && (
                  <div className="mb-2 rounded-xl bg-bad-bg p-2.5 text-xs leading-5 text-bad">{i.zatca.error}</div>
                )}
                <div className="divide-y divide-line text-xs">
                  <KV k="النوع" v={i.kind === 'standard' ? 'اعتماد Clearance' : 'إبلاغ Reporting'} />
                  <KV k="عداد الفواتير ICV" v={num(i.zatca.icv)} />
                  {(
                    [
                      ['المعرّف UUID', i.zatca.uuid],
                      ['بصمة الفاتورة', i.zatca.hash],
                      ['بصمة الفاتورة السابقة PIH', i.zatca.pih],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k} className="py-1.5">
                      <div className="text-ink-3">{k}</div>
                      <div className="num truncate text-2xs">{v}</div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-xs leading-6 text-ink-3">
                هذه الورقة للاستخدام الداخلي، ولم تُرسل للهيئة. أصدر فاتورة العميل الرسمية من نظامك المعتمد إلى أن نفعّل الربط.
              </div>
            )}
          </Card>
          <CollectionCard i={i} />
          <EntryCard jeId={i.jeId} />
          {may('cost') && (
            <Card>
              <CardHeader title="الربحية" />
              <KV k="التكلفة الواصلة" v={money(i.cost)} />
              <KV k="الربح" v={money(i.net - i.cost)} />
              <KV k="الهامش" v={<Badge tone={margin > 0.15 ? 'ok' : 'warn'}>{pct(margin, 1)}</Badge>} />
              {i.repId && <KV k="المندوب" v={repMap(db).get(i.repId)?.name} />}
            </Card>
          )}
        </div>
      </div>
      {ret && <ReturnModal invoice={i} onClose={() => setRet(false)} />}
    </div>
  );
}
