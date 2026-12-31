import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Printer, RefreshCw, RotateCcw, ShieldCheck, Wallet } from 'lucide-react';
import { useAct, useDB, useMay } from '../../data/store';
import type { Invoice } from '../../data/types';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  IconButton,
  KV,
  NotThere,
  PageHeader,
  PageLink,
  Segmented,
  cn,
} from '../../components/ui';
import { DeliveryNote } from '../../components/orders/papers';
import { partyOf } from '../../lib/salesOrders';
import { QR } from '../../components/common';
import { PaperHead } from '../../components/print/PaperHead';
import { NARROW, PaperFacts, PaperParty, PaperTable, PaperTotals, WIDE } from '../../components/print/parts';
import { PAY_STATE, batchMap, customerMap, outstanding, payState, productMap, repMap } from '../../lib/selectors';
import { fmtDate, fmtHijri } from '../../lib/dates';
import { money, num, pct } from '../../lib/format';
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
  const [ret, setRet] = useState(false),
    [view, setView] = useState<'invoice' | 'note'>('invoice');
  const c = customerMap(db).get(i.customerId)!,
    pm = productMap(db),
    bm = batchMap(db),
    co = db.company,
    paper = paperOf(i),
    st = payState(db, i),
    out = outstanding(db).get(i.id) ?? 0,
    margin = i.net ? (i.net - i.cost) / i.net : 0,
    order = i.orderId && (
      <PageLink to={`/sales/orders/${i.orderId}`} className="num" look="text-plum-700 hover:underline print:text-ink">
        {i.orderId}
      </PageLink>
    );
  return (
    <div>
      <PageHeader
        crumbs={['المبيعات', 'الفواتير']}
        title={
          <span className="flex flex-wrap items-center gap-2">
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
        <div className="min-w-0">
          {i.channel !== 'pos' && (
            <div className="no-print mb-3">
              <Segmented
                value={view}
                onChange={setView}
                items={[
                  { value: 'invoice', label: 'الفاتورة' },
                  { value: 'note', label: 'سند التسليم' },
                ]}
              />
            </div>
          )}
          {view === 'note' ? (
            <DeliveryNote
              party={partyOf(db, i)}
              lines={i.lines}
              note={db.orders.find(o => o.id === i.orderId)?.note}
              facts={[
                ['رقم الطلب', order],
                ['رقم الفاتورة', <span className="num">{i.id}</span>],
                ['التاريخ', fmtDate(i.date)],
                ['المندوب', i.repId && repMap(db).get(i.repId)?.name],
              ]}
            />
          ) : (
            <Card className="print-sheet !p-4 sm:!p-7">
              <PaperHead title={paper.title} en={paper.en} />
              <div className="grid grid-cols-1 gap-6 py-5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <PaperParty name={c.name} place={[c.district, c.city].filter(Boolean).join('، ')} vatNo={c.vatNo} />
                <PaperFacts
                  rows={[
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
                    ['الطلب', order],
                  ]}
                />
                {paper.official ? (
                  <QR text={zatcaQr(co.name, co.vatNo, `${i.date}T${i.time}:00`, i.total, i.vat)} size={104} />
                ) : (
                  <div className="flex h-[104px] w-[104px] items-center justify-center self-start rounded-xl border border-dashed border-line-2 p-2 text-center text-2xs leading-5 text-ink-3">
                    {INTERNAL}
                  </div>
                )}
              </div>
              <PaperTable
                words={3}
                heads={['#', 'الصنف', 'الدفعة والانتهاء', 'الكمية', 'السعر', 'الخصم', 'الصافي', 'الضريبة', 'الإجمالي']}
                wide={[2, 4, 5, 6, 7]}
              >
                {i.lines.map((l, k) => {
                  const n = l.qty * l.price * (1 - l.discPct / 100),
                    b = bm.get(l.batchId),
                    p = pm.get(l.productId)!,
                    free = freeIn(db, i.lines, l);
                  return (
                    <tr key={k} className="border-b border-line">
                      <td className="px-2 py-2 text-ink-4">{k + 1}</td>
                      <td className="px-2 py-1.5">
                        <div className="font-medium">{p.name}</div>
                        <div className={cn('text-2xs text-ink-2', NARROW)}>
                          <span className="num">{b?.lot}</span> · تنتهي {fmtDate(b?.expiryDate)}
                          <span className="block">
                            السعر {money(l.price)}
                            {!!l.discPct && `، والخصم ${discText(l.discPct)}`}
                          </span>
                        </div>
                        {free > 0 && i.lines.findIndex(x => x.productId === l.productId) === k && (
                          <div className="text-2xs text-gold-700">منها {arCartons(free)} مجاناً ضمن العرض</div>
                        )}
                        <div className="text-2xs text-ink-4" dir="ltr" style={{ textAlign: 'right' }}>
                          {p.nameEn}
                        </div>
                      </td>
                      <td className={cn('px-2 text-xs', WIDE)}>
                        <span className="num">{b?.lot}</span>
                        <div className="text-2xs text-ink-3">ينتهي {fmtDate(b?.expiryDate)}</div>
                      </td>
                      <td className="px-2 text-left tabular-nums">{num(l.qty)}</td>
                      <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(l.price)}</td>
                      <td className={cn('px-2 text-left tabular-nums', WIDE)}>{l.discPct ? discText(l.discPct) : '—'}</td>
                      <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(n)}</td>
                      <td className={cn('px-2 text-left tabular-nums', WIDE)}>{money(n * 0.15)}</td>
                      <td className="px-2 text-left font-medium tabular-nums">{money(n * 1.15)}</td>
                    </tr>
                  );
                })}
              </PaperTable>
              <PaperTotals t={i} />
              {co.invoiceNote && (
                <div className="whitespace-pre-line mt-6 border-t border-line pt-3 text-2xs text-ink-4">{co.invoiceNote}</div>
              )}
            </Card>
          )}
        </div>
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
